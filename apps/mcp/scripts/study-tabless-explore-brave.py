"""Synthetic UI setup and all contextual read/AI tools with all tabs closed; provider fixtures only."""
import json
from urllib.parse import urlsplit
import requests
from playwright.sync_api import sync_playwright
WEB='http://127.0.0.1:3002';API='http://127.0.0.1:8798';RESOURCE=WEB+'/api/mcp/study';BRAVE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
client=requests.Session();client.trust_env=False
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']);ctx=browser.new_context(service_workers='block');ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc in ('127.0.0.1:3002','127.0.0.1:8798') else r.abort())
    page=ctx.new_page();page.set_default_timeout(60000);page.goto(WEB+'/login?callbackUrl=/en/es/settings/agents');page.fill('#email','mcp-fixture@invalid.example');page.fill('#password','synthetic-only');page.click('button[type=submit]');page.wait_for_url('**/en/es/settings/agents');page.get_by_role('button',name='Authorize and copy one-time setup').click();box=page.get_by_role('textbox',name='Authorize and copy one-time setup');box.wait_for();setup=json.loads(box.input_value());page.close();assert len(ctx.pages)==0
    creds=client.post(setup['token_endpoint'],data=setup['exchange'],timeout=25).json();headers={'Authorization':'Bearer '+creds['access_token'],'Accept':'application/json, text/event-stream'}
    def call(name,**args):
        r=client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name=name,arguments=args)),headers=headers,timeout=35);assert r.status_code==200,(name,r.status_code);return r.json()['result']
    def tool(name,**args):
        result=call(name,**args);assert not result.get('isError'),(name,result);print('PASS',name,flush=True);return result['structuredContent']
    tool('set_review_mode',mode='recall');front=tool('get_review_card',position=0);assert front['target']=='study';tool('skip_card',position=0,revision=front['revision'],confirmed=True)
    front=tool('get_review_card',position=0);assert front['target']=='cuarto';args=dict(position=0,revision=front['revision']);assert call('review_dictionary',**args).get('isError')
    tool('reveal_card',**args)
    data=tool('review_dictionary',**args);assert data['lemma']=='cuarto' and data['context']['text']=='Hizo murales que cubrieron todo el cuarto.' and data['entry']['definitions'][0]=='room'
    assert 'history' in tool('review_history',**args)
    tokens=tool('review_context_tokens',**args)['tokens'];index=next(t['index'] for t in tokens if t['text']=='cuarto')
    entries=tool('inspect_context_token',**args,index=index)['entries'];assert entries and entries[0]['lemma']=='cuarto'
    assert tool('inspect_context_token',**args,index=index,entryId=entries[0]['entryId'])['selected']['lemma']=='cuarto'
    assert any(f['form']=='cuartos' for f in tool('review_inflections',**args)['inflections'])
    clips=tool('review_video_examples',**args,forms=False)['results'];assert clips[0]['clip']['start']==2.125 and clips[0]['clip']['end']==3.375
    assert tool('review_corpus',**args,kind='examples')['corpus']['items'][0]['text']=='Mi cuarto.'
    assert tool('review_references',**args)['links']
    assert call('review_translate',**args,confirmed=False).get('isError')
    assert call('review_explain',**args,confirmed=False).get('isError')
    assert 'room' in tool('review_translate',**args,confirmed=True)['translation']
    assert 'room' in tool('review_explain',**args,confirmed=True)['explanation']
    state=tool('get_review_card',position=0);assert state['phase']=='revealed' and state['wordId']==front['wordId']
    assert len(ctx.pages)==0;browser.close();print('PASS contextual dictionary, history, candidates, inflections, video, corpus, references, confirmed translation and explanation; no rating or browser required',flush=True)
