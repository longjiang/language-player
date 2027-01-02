"""Loopback fixture acceptance for all detached modes. Mock LLM uses normal manager transport."""
import json,time,uuid,statistics,math
from urllib.parse import urlsplit
import requests
from playwright.sync_api import sync_playwright
WEB='http://127.0.0.1:3002';API='http://127.0.0.1:8798';RESOURCE=WEB+'/api/mcp/study';BRAVE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
client=requests.Session();client.trust_env=False
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']);ctx=browser.new_context(service_workers='block');ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc in ('127.0.0.1:3002','127.0.0.1:8798') else r.abort())
    page=ctx.new_page();page.set_default_timeout(60000);page.goto(WEB+'/login?callbackUrl=/en/es/settings/agents');page.fill('#email','mcp-fixture@invalid.example');page.fill('#password','synthetic-only');page.click('button[type=submit]');page.wait_for_url('**/en/es/settings/agents');page.get_by_role('button',name='Authorize and copy one-time setup').click();box=page.get_by_role('textbox',name='Authorize and copy one-time setup');box.wait_for();setup=json.loads(box.input_value());page.close();assert len(ctx.pages)==0
    creds=client.post(setup['token_endpoint'],data=setup['exchange'],timeout=25).json();headers={'Authorization':'Bearer '+creds['access_token'],'Accept':'application/json, text/event-stream'};elapsed={}
    def tool(name,**args):
        start=time.monotonic();r=client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name=name,arguments=args)),headers=headers,timeout=40);elapsed.setdefault(name,[]).append(time.monotonic()-start);assert r.status_code==200,(name,r.status_code);j=r.json();assert 'result' in j,(name,j.get('error'));return j['result']['structuredContent']
    def rotate():
        global creds
        creds=client.post(setup['token_endpoint'],data=dict(grant_type='refresh_token',client_id=setup['exchange']['client_id'],resource=RESOURCE,refresh_token=creds['refresh_token']),timeout=20).json();headers['Authorization']='Bearer '+creds['access_token']
    def save(front,reveal):
        args=dict(operationId=str(uuid.uuid4()),wordId=front['wordId'],cardRevision=reveal['cardRevision'],revealProof=reveal['revealProof'],rating='good');r=tool('rate_card',**args);assert r['outcome']=='committed',(r.get('outcome'),front.get('wordId'));assert tool('resolve_rating',**args)==r
    for mode,target,answer in [('recall','study',None),('choose','cuarto','room'),('spell','cantar','cantar'),('scrabble','mapa','mapa'),('mixed','avenida','avenida'),('choose','solía',None)]:
        assert tool('set_review_mode',mode=mode)['mode']==mode
        front=tool('get_review_card',position=0);assert front['mode']==mode
        if mode=='recall':
            assert front['target']==target;back=tool('reveal_card',position=0,revision=front['revision']);assert back['phase']=='revealed'
        else:
            if mode in ('spell','scrabble','mixed'):assert 'target' not in front and 'context' not in front
            else:assert front['target']==target
            question=tool('start_test',position=0,revision=front['revision'],regenerate=False)
            if target=='solía':
                assert question['phase']=='error',question;back=tool('reveal_card',position=0,revision=front['revision']);assert back['phase']=='revealed' and 'ratingRecommendation' not in back;assert tool('get_review_card',position=0)['phase']=='revealed'
            else:
                assert question['phase']=='test',question;assert 'correctAnswer' not in question
                if target=='cuarto':
                    assert 'room' in question['choices'] and 'fourth' not in question['choices'];rotate();same=tool('get_review_card',position=0);assert same['choices']==question['choices'] and same['questionId']==question['questionId'];answer=str(question['choices'].index('room')+1)
                    assert tool('answer_test',position=0,revision=front['revision'],questionId=question['questionId'],answer='unmatched meaning')['outcome']=='clarify_answer'
                elif mode in ('spell','scrabble','mixed'):
                    assert target not in question['maskedContext']
                    if mode!='spell':assert sorted(t['char'] for t in question['tiles'])==sorted(target)
                back=tool('answer_test',position=0,revision=front['revision'],questionId=question['questionId'],answer=answer);assert back['phase']=='revealed' and back['correct'] and back['ratingRecommendation']['rating']=='good',back
        save(front,back);assert len(ctx.pages)==0;print('PASS',mode,target,flush=True)
    assert tool('get_review_card',position=0)['phase']=='complete'
    print('HTTP seconds',json.dumps({name:{'n':len(ts),'p50':round(statistics.median(ts),3),'p95':round(sorted(ts)[max(0,math.ceil(len(ts)*.95)-1)],3)} for name,ts in elapsed.items()}),flush=True)
    browser.close()
