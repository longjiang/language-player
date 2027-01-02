"""Mounted public MCP transport smoke. Run only against loopback disposable fixture."""
import json, os, requests
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

LANG='zh' if os.environ.get('LP_MCP_FIXTURE_LANGUAGE')=='zh' else 'es'
REVIEW='/en/'+LANG+'/review'
WEB="http://127.0.0.1:3002"
BRAVE="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
    ctx=browser.new_context(service_workers="block",permissions=["clipboard-read","clipboard-write"])
    ctx.route("**/*",lambda r:r.continue_() if urlsplit(r.request.url).netloc in ("127.0.0.1:3002","127.0.0.1:8798") else r.abort())
    ctx.add_cookies([{"name":"l1","value":"en","url":WEB},{"name":"l2","value":LANG,"url":WEB}])
    page=ctx.new_page()
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)[:200]))
    page.on("response",lambda r:print("API",r.status,urlsplit(r.url).path,flush=True) if urlsplit(r.url).netloc=="127.0.0.1:8798" else None)
    page.set_default_timeout(20000)
    page.goto(WEB+"/login?callbackUrl="+REVIEW,timeout=120000)
    page.fill("#email","mcp-fixture@invalid.example")
    page.fill("#password","synthetic-only")
    page.click('button[type=submit]')
    page.wait_for_url("**"+REVIEW,timeout=120000)
    page.wait_for_timeout(5000)
    if not page.url.endswith(REVIEW): page.goto(WEB+REVIEW,timeout=90000)
    page.wait_for_timeout(5000)
    print("Review route",page.url,"errors",errors,flush=True)
    print("Rendered",page.locator("body").inner_text()[:900],flush=True)
    page.get_by_role("button",name="Account",exact=True).first.click()
    page.get_by_role("button",name="Settings",exact=True).first.click()
    try: page.get_by_text("Agents",exact=True).first.click()
    except Exception:
        print("Observed page",page.url,page.locator("body").inner_text()[:1500],errors,flush=True); raise
    page.get_by_text("Keep Review open.", exact=False).wait_for()
    page.get_by_text("Never paste it in chat.", exact=False).wait_for()
    page.get_by_role("button", name="Copy", exact=True).click()
    prompt=page.evaluate("navigator.clipboard.readText()")
    assert prompt.startswith("Connect to Language Player") and "Ask before rating" in prompt
    assert "Bearer" not in prompt and "http" not in prompt
    page.locator("#enable-mcp").click()
    page.get_by_text("Copy MCP setup",exact=True).click()
    page.get_by_text("Copied",exact=True).wait_for()
    setup=json.loads(page.evaluate("navigator.clipboard.readText()"))
    assert setup["url"]==WEB+"/api/mcp/review"
    assert setup["headers"]["Authorization"].startswith("Bearer ")
    assert setup["headers"]["Authorization"][7:] not in page.locator("body").inner_text()
    print("PASS private setup and separate credential-free learner prompt", flush=True)
    headers={**setup["headers"],"Accept":"application/json, text/event-stream","Content-Type":"application/json"}
    seq=0
    def rpc(method,params,notify=False):
        global seq
        seq+=1
        payload={"jsonrpc":"2.0","method":method,"params":params}
        if not notify:payload["id"]=seq
        with ThreadPoolExecutor(max_workers=1) as pool:
            future=pool.submit(requests.post,setup["url"],headers=headers,json=payload,timeout=25)
            while not future.done():page.wait_for_timeout(30)
            r=future.result()
        assert r.status_code in (200,202),(method,r.status_code,r.text[:150])
        if notify:return
        result=r.json()
        assert "error" not in result,(method,result.get("error"))
        return result["result"]
    init=rpc("initialize",{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"fixture-browser","version":"1"}})
    assert "instructions" in init
    rpc("notifications/initialized",{},True)
    assert len(rpc("tools/list",{})["tools"])==4
    revision=None
    def tool(name,**args):
        global revision
        result=rpc("tools/call",{"name":name,"arguments":args})
        assert not result.get("isError"),(name,args.get("intent",{}).get("kind"))
        state=result["structuredContent"]
        revision=state.get("revision",revision)
        return state
    def act(kind,**kwargs):return tool("review_action",revision=revision,intent={"kind":kind,**kwargs})
    def wait(pred):
        for _ in range(15):
            s=tool("get_review_card")
            if pred(s):return s
        raise AssertionError("Expected review state not reached")
    state=tool("pair_display")
    assert state["writable"],state.get("phase")
    page.get_by_text("Agent connected",exact=True).wait_for()
    page.keyboard.press("Escape")
    print("PASS public connection using real MCP HTTP transport",flush=True)
    if LANG=='es':
        for mode in ('recall','spell','scrabble','mixed'):
            st=act('mode',mode=mode)
            effective=st['effectiveMode']
            assert st['phase']=='front' and 'choices' not in st
            if effective=='recall':
                assert st['nextAction']=='waitForRecall'
                act('reveal')
            else:
                assert st['nextAction']=='start'
                act('start')
                st=wait(lambda s:s['nextAction']=='waitForAnswer')
                if effective=='choose':
                    assert 'compass' in st['choices']
                    act('answer',text='compass')
                else:
                    assert 'target' not in st and 'reading' not in st
                    if effective=='scrabble':
                        assert sorted(st['scrabble']['blocks'])==sorted('brújula')
                    act('answer',text='brújula')
            st=wait(lambda s:s['phase']=='revealed')
            if effective!='recall': assert st['correct']
            print('PASS guided public workflow',mode,effective,flush=True)
    front=act("mode",mode="choose")
    assert front["phase"]=="front" and front["nextAction"]=="start" and "choices" not in front
    assert tool("get_review_card")["revision"]==front["revision"]
    act(front["nextAction"])
    s=wait(lambda s:s.get("choices") or s.get("questionStatus")=="error")
    assert s["revision"]!=front["revision"] and s["nextAction"]=="waitForAnswer"
    assert not {"correctAnswer","correct","definitions","ratingRecommendation"} & s.keys()
    assert [b[2:].strip() for b in page.locator('button').all_inner_texts()
            if len(b)>2 and b[:2] in ('a.','b.','c.','d.')] == s["choices"]
    previous=s["revision"]
    act("regenerate")
    s=wait(lambda s:s.get("questionStatus")=="ready")
    assert s["revision"]!=previous
    print("PASS front, start, rendered choice order, no answer leak and fresh revision",flush=True)
    print("Question",LANG,s.get('questionStatus'),s.get('voice',{}).get('task'),len(s.get('choices',[])),flush=True)
    if LANG=='zh':
        assert s['voice']['task']=='pronunciation' and s['voice']['requiresVisibleScript']
        assert 'reading' not in s and set(s['choices'])=={'mā','má','mǎ','mà'}
        reading={'妈':'mā','麻':'má','马':'mǎ','骂':'mà'}[s['target']]
        act("choice",number=s["choices"].index(reading)+1,confirmed=True)
        s=wait(lambda s:s.get('voice',{}).get('task')=='definition')
        print("PASS Chinese tone choices and distinct meaning turn",flush=True)
    first=s["target"]
    expected={"妈":"mother","麻":"hemp","马":"horse","骂":"scold","brújula":"compass","huella":"footprint","mapa":"map","cantar":"sing"}[first]
    assert expected in s["choices"]
    assert s["voice"]["task"]=="definition" and not s["voice"]["pronunciationAssessment"]
    assert not s["voice"]["canRequestSpeech"]
    act("choice",number=s["choices"].index(expected)+1,confirmed=True,responseTimeMs=2000)
    s=wait(lambda s:s.get("phase")=="revealed")
    rating='good' if LANG=='zh' else 'easy'
    assert s["correct"] and s["ratingRecommendation"]["rating"]==rating
    if LANG=='zh':
        assert s['reading']==reading and s['ratingRecommendation']['basis']=='correctness-only'
    assert s["voice"]["canRequestSpeech"]
    assert act("speak",part="target")["voice"]["playback"] in ("requested","speaking","completed","unavailable","interrupted")
    assert act("speak",part="stop")["voice"]["playback"]=="idle"
    print("PASS confirmed numbered answer and bounded system speech lifecycle",flush=True)
    act("rate",rating=rating)
    s=wait(lambda s:s.get("target")!=first)
    assert s["canUndo"]
    act("undo")
    s=wait(lambda s:s.get("target")==first and s.get("phase")=="revealed")
    assert s["correct"] and s["ratingRecommendation"]["rating"]==rating
    print("PASS suggested rating, automatic advance, answer-preserving Undo",flush=True)
    tool("disconnect_display")
    r=requests.post(setup["url"],headers=headers,json={"jsonrpc":"2.0","id":900,"method":"tools/list","params":{}},timeout=8)
    assert r.status_code==401
    assert not errors,errors
    print("PASS revoked credential unusable; no browser runtime errors",flush=True)
    browser.close()
