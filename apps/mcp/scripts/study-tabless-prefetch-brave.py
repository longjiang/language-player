"""Loopback synthetic UI setup, automatic background prefetch and exact next-card receipt."""
import json,time,uuid
from urllib.parse import urlsplit
import requests
from playwright.sync_api import sync_playwright
WEB='http://127.0.0.1:3002';API='http://127.0.0.1:8798';RESOURCE=WEB+'/api/mcp/study'
BRAVE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
client=requests.Session();client.trust_env=False
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']);ctx=browser.new_context(service_workers='block');ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc in ('127.0.0.1:3002','127.0.0.1:8798') else r.abort())
    page=ctx.new_page();page.set_default_timeout(60000);page.goto(WEB+'/login?callbackUrl=/en/es/settings/agents');page.fill('#email','mcp-fixture@invalid.example');page.fill('#password','synthetic-only');page.click('button[type=submit]');page.wait_for_url('**/en/es/settings/agents');page.get_by_role('button',name='Authorize and copy one-time setup').click();box=page.get_by_role('textbox',name='Authorize and copy one-time setup');box.wait_for();setup=json.loads(box.input_value());page.close();assert len(ctx.pages)==0
    creds=client.post(setup['token_endpoint'],data=setup['exchange'],timeout=25).json();headers={'Authorization':'Bearer '+creds['access_token'],'Accept':'application/json, text/event-stream'}
    def tool(name,**args):
        t=time.monotonic();r=client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name=name,arguments=args)),headers=headers,timeout=35);assert r.status_code==200,(name,r.status_code);payload=r.json()['result']['structuredContent'];print(name,round(time.monotonic()-t,3),payload.get('phase') or payload.get('outcome') or '',flush=True);return payload
    tool('set_review_mode',mode='choose');front=tool('get_review_card',position=0);assert front['target']=='study'
    question=tool('start_test',position=0,revision=front['revision'],regenerate=False);assert question['phase']=='test' and 'learn' in question['choices']
    # Simulate learner thinking: no additional request to begin the prefetch.
    time.sleep(2)
    back=tool('answer_test',position=0,revision=front['revision'],questionId=question['questionId'],answer='learn');assert back['correct']
    args=dict(operationId=str(uuid.uuid4()),wordId=front['wordId'],cardRevision=back['cardRevision'],revealProof=back['revealProof'],rating='good')
    result=tool('rate_and_next',**args);next_card=result['nextCard'];assert result['outcome']=='committed' and result['nextOutcome']=='current' and next_card['phase']=='test' and next_card['prefetchHit'] and 'room' in next_card['choices'] and 'correctAnswer' not in next_card
    replay=tool('rate_and_next',**args);assert replay['receipt']==result['receipt'] and 'nextCard' not in replay
    current=tool('get_review_card',position=0);assert current['choices']==next_card['choices'] and current['questionId']==next_card['questionId']
    back=tool('answer_test',position=0,revision=current['revision'],questionId=current['questionId'],answer='room');assert back['correct']
    done=tool('rate_and_next',operationId=str(uuid.uuid4()),wordId=current['wordId'],cardRevision=back['cardRevision'],revealProof=back['revealProof'],rating='good');assert done['outcome']=='committed' and done['nextCard']['phase']=='complete'
    assert len(ctx.pages)==0;browser.close();print('PASS background prefetch before learner answers, ready next question with committed rating, exact replay and completion',flush=True)
