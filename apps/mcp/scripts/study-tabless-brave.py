"""Loopback synthetic browser acceptance, never a real learner account."""
import json,time,uuid,statistics
from urllib.parse import urlsplit
import requests
from playwright.sync_api import sync_playwright, expect
WEB='http://127.0.0.1:3002'; API='http://127.0.0.1:8798'; RESOURCE=WEB+'/api/mcp/study'
BRAVE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
client=requests.Session(); client.trust_env=False
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
    ctx=browser.new_context(service_workers='block');ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc in ('127.0.0.1:3002','127.0.0.1:8798') else r.abort())
    page=ctx.new_page();page.set_default_timeout(60000)
    page.goto(WEB+'/login?callbackUrl=/en/es/settings/agents');page.fill('#email','mcp-fixture@invalid.example');page.fill('#password','synthetic-only');page.click('button[type=submit]');page.wait_for_url('**/en/es/settings/agents')
    page.get_by_role('button',name='Authorize and copy one-time setup').click()
    box=page.get_by_role('textbox',name='Authorize and copy one-time setup');box.wait_for();setup=json.loads(box.input_value());assert setup['url']==RESOURCE
    page.close();assert len(ctx.pages)==0
    issued=client.post(setup['token_endpoint'],data=setup['exchange'],timeout=30).json();assert issued['refresh_token'] and issued['access_token']
    assert client.post(setup['token_endpoint'],data=setup['exchange'],timeout=10).status_code==400
    elapsed={}; headers={'Authorization':'Bearer '+issued['access_token'],'Accept':'application/json, text/event-stream'}
    def tool(name,**args):
        t=time.monotonic();r=client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name=name,arguments=args)),headers=headers,timeout=30);elapsed.setdefault(name,[]).append(time.monotonic()-t)
        assert r.status_code==200,(name,r.status_code);body=r.json();return body['result']['structuredContent']
    assert tool('study_status')['writable']
    if 'reviewMode' in tool('study_status'): tool('set_review_mode',mode='recall')
    card=tool('recall_card',position=0);assert card['target']=='study' and card['context']=='We study every day.' and 'definitions' not in card
    reveal=tool('reveal_card',position=0,revision=card['revision']);assert reveal['definitions']==['learn']
    # Rotate the access credential with zero open tabs, retaining the original revealed proof.
    old=headers['Authorization'];renew=client.post(setup['token_endpoint'],data=dict(grant_type='refresh_token',client_id=setup['exchange']['client_id'],resource=RESOURCE,refresh_token=issued['refresh_token']),timeout=20).json();assert renew['access_token']!=issued['access_token'];headers['Authorization']='Bearer '+renew['access_token']
    assert client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/list',params={}),headers={**headers,'Authorization':old},timeout=20).status_code==401
    def decision(card,reveal):return dict(operationId=str(uuid.uuid4()),wordId=card['wordId'],cardRevision=reveal['cardRevision'],revealProof=reveal['revealProof'],rating='good')
    for i in range(3):
        if i:
            card=tool('recall_card',position=0);reveal=tool('reveal_card',position=0,revision=card['revision'])
            if i==1:
                closed=decision(card,reveal);assert tool('resolve_rating',**closed)['outcome']=='never_applied';assert tool('rate_card',**closed)['outcome']=='never_applied'
        args=decision(card,reveal);result=tool('rate_card',**args);assert result['outcome']=='committed';assert tool('rate_card',**args)==result;assert tool('resolve_rating',**args)==result
        if i==0:
            undo=dict(operationId=str(uuid.uuid4()),ratingOperationId=args['operationId'])
            undone=tool('undo_rating',**undo);assert undone['outcome']=='committed'
            assert tool('resolve_undo',**undo)['receipt']==undone['receipt']
            back=tool('get_review_card',position=0);assert back['phase']=='revealed' and back['wordId']==card['wordId']
            skip=tool('skip_card',position=0,revision=back['revision'],confirmed=True);assert skip['outcome']=='skipped_unrated'
            assert tool('get_review_card',position=0)['wordId']!=card['wordId']
            assert tool('restore_skipped',confirmed=True)['outcome']=='restored_to_session'
            front=tool('get_review_card',position=0);reveal=tool('reveal_card',position=0,revision=front['revision']);assert tool('rate_card',**decision(front,reveal))['outcome']=='committed'
        assert len(ctx.pages)==0
    assert tool('recall_card',position=0)['phase']=='complete'
    print('PASS one-time UI setup, all tabs closed, refresh preserves reveal, three ratings, exact replay, terminal closure, Undo and unrated skip/restore, advance and complete',flush=True)
    print('HTTP seconds',json.dumps({name:{'n':len(ts),'p50':round(statistics.median(ts),3),'p95':round(sorted(ts)[max(0,__import__('math').ceil(len(ts)*.95)-1)],3)} for name,ts in elapsed.items()}),flush=True)
    page=ctx.new_page();page.goto(WEB+'/en/es/settings/agents');revokes=page.get_by_role('button',name='Revoke access');revokes.first.wait_for();count=revokes.count();revokes.first.click();expect(revokes).to_have_count(count-1)
    assert client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/list',params={}),headers=headers,timeout=20).status_code==401
    assert client.post(setup['token_endpoint'],data=dict(grant_type='refresh_token',client_id=setup['exchange']['client_id'],resource=RESOURCE,refresh_token=renew['refresh_token']),timeout=20).status_code==400
    browser.close();print('PASS revoke invalidates access and refresh credentials',flush=True)
