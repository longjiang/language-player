"""Offline SPEC-165. Only loopback, disposable accounts and temporary grants."""
import base64
import hashlib
import secrets
from urllib.parse import parse_qs, urlsplit

import requests
from playwright.sync_api import sync_playwright

WEB='http://127.0.0.1:3002'
API='http://127.0.0.1:8798'
RESOURCE=WEB+'/api/mcp/study'
CALLBACK='http://127.0.0.1:3838/callback'
BRAVE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
client=requests.Session()
client.trust_env=False
def post(url,**kwargs):
    return client.post(url,timeout=60,allow_redirects=False,**kwargs)

challenge=post(RESOURCE,json={})
assert challenge.status_code==401
assert RESOURCE+'/metadata' in challenge.headers['WWW-Authenticate']
meta=client.get(RESOURCE+'/metadata',allow_redirects=False,timeout=60).json()
assert meta['resource']==RESOURCE and meta['authorization_servers']==[API]
server=client.get(API+'/.well-known/oauth-authorization-server',allow_redirects=False,timeout=10).json()
assert server['issuer']==API and server['authorization_endpoint']==API+'/mcp/study/authorize'
verifier=secrets.token_urlsafe(48)
proof=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
params=dict(response_type='code',client_id='study-test',redirect_uri=CALLBACK,scope='review.read shelf.read',
            code_challenge_method='S256',code_challenge=proof,resource=RESOURCE,state=secrets.token_urlsafe(24))
start=client.get(server['authorization_endpoint'],params=params,allow_redirects=False,timeout=10)
assert start.status_code==303 and start.headers['Location'].startswith(WEB+'/api/mcp/connect#study=')
print('PASS discovery, challenge and exact client registration',flush=True)

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=BRAVE,headless=True,args=[
        '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
    ctx=browser.new_context(service_workers='block')
    callback=[]
    def route(req):
        url=req.request.url
        if url.startswith(CALLBACK+'?'):
            callback.append(parse_qs(urlsplit(url).query))
            return req.fulfill(status=200,body='Approved')
        if urlsplit(url).netloc in ('127.0.0.1:3002','127.0.0.1:8798'):
            return req.continue_()
        return req.abort()
    ctx.route('**/*',route)
    ctx.add_cookies([{'name':'l1','value':'en','url':WEB},{'name':'l2','value':'es','url':WEB}])
    page=ctx.new_page()
    page.set_default_timeout(60000)
    page.goto(WEB+'/login?callbackUrl=/en/es/settings/agents')
    page.fill('#email','mcp-fixture@invalid.example')
    page.fill('#password','synthetic-only')
    page.click('button[type=submit]')
    page.wait_for_url('**/en/es/settings/agents')
    page.get_by_text('Agent only ·',exact=False).first.wait_for()
    page.goto(start.headers['Location'])
    page.get_by_text('Due review words',exact=False).first.wait_for()
    page.get_by_text('Book titles',exact=False).first.wait_for()
    assert not callback
    page.get_by_role('button',name='Allow read access').click()
    page.wait_for_url('**/callback?*')
    page.close()
    assert len(ctx.pages)==0
    assert len(callback)==1 and callback[0]['state']==[params['state']] and callback[0]['iss']==[API]
    issued=post(API+'/mcp/study/token',data=dict(code=callback[0]['code'][0],code_verifier=verifier,
        client_id='study-test',redirect_uri=CALLBACK,resource=RESOURCE,grant_type='authorization_code'))
    assert issued.status_code==200
    headers={'Authorization':'Bearer '+issued.json()['access_token'],'Accept':'application/json, text/event-stream'}
    def call(method,args):
        return post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method=method,params=args),headers=headers)
    def tool(name,**args):
        return call('tools/call',dict(name=name,arguments=args)).json()['result']['structuredContent']
    assert tool('study_status')['mode']=='agent-only'
    card=tool('recall_card',position=0)
    assert card['target']=='study' and 'definitions' not in card
    assert tool('reveal_card',position=0,revision=card['revision'])['definitions']==['learn']
    assert len(tool('reading_shelf')['books'])==1
    print('PASS consent, close every tab, exchange, recall, reveal and scoped shelf',flush=True)
    page=ctx.new_page()
    page.goto(WEB+'/en/es/settings/agents')
    page.get_by_role('button',name='Revoke access').first.click()
    page.get_by_role('button',name='Revoke access').first.wait_for(state='hidden')
    assert call('tools/list',{}).status_code==401
    print('PASS Settings revoke blocks detached credential',flush=True)
    browser.close()
