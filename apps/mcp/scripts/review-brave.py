"""Disposable SPEC-165 acceptance. Requires the isolated review-write-fixture."""
import json
import subprocess
import re
import select
import time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

WEB = "http://127.0.0.1:3002"
EMAIL = "mcp-fixture@invalid.example"
BRAVE = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
proc = subprocess.Popen(["node","apps/mcp/scripts/local.mjs","review-page", EMAIL],
                        stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
seq = 0
revision = None

def rpc(method, params, notify=False):
    global seq
    seq += 1
    msg = dict(jsonrpc="2.0",method=method,params=params)
    if not notify:
        msg["id"] = seq
    proc.stdin.write(json.dumps(msg)+"\n")
    proc.stdin.flush()
    if notify:
        return
    deadline=time.monotonic()+20
    while True:
        while not select.select([proc.stdout],[],[],0.01)[0]:
            assert time.monotonic()<deadline, "MCP timeout"
            if seq>2:
                page.wait_for_timeout(25)
        line = proc.stdout.readline()
        assert line, "Controller stopped"
        data = json.loads(line)
        if data.get("id")==seq:
            return data["result"]

def tool(name, **args):
    global revision
    r = rpc("tools/call",dict(name=name,arguments=args))
    assert not r.get("isError"), (name,args.get("intent",{}).get("kind"))
    state = r.get("structuredContent",{})
    revision = state.get("revision",revision)
    return state

def act(kind,**args):
    return tool("review_action",revision=revision,intent=dict(kind=kind,**args))

def wait(predicate):
    for _ in range(50):
        state=tool("get_review_card")
        if predicate(state):
            return state
        page.wait_for_timeout(150)
    raise AssertionError((state.get("phase"),state.get("mode"),state.get("questionStatus")))

def test(p):
    global page
    rpc("initialize",dict(protocolVersion="2025-03-26",capabilities={},clientInfo=dict(name="local-fixture",version="1")))
    rpc("notifications/initialized",{},True)
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
    ctx=browser.new_context(service_workers="block")
    ctx.route("**/*",lambda r:r.continue_() if urlsplit(r.request.url).netloc in ("127.0.0.1:3002","127.0.0.1:8798") else r.abort())
    # Replace the remote iframe API at the network boundary. The page still
    # owns activation, cue timing, polling, seek validation and replay.
    ctx.route("https://www.youtube.com/iframe_api",lambda r:r.fulfill(
        content_type="application/javascript",body="""
        window.YT={Player:class {
          constructor(id,opts){
            this.events=opts.events;this.at=0;this.state=-1;
            this.button=document.createElement('button');
            this.button.textContent='Fixture Play';
            this.button.onclick=()=>this.playVideo();
            document.getElementById(id).append(this.button);
            setTimeout(()=>this.events.onReady(),0);
          }
          cueVideoById(o){this.at=o.startSeconds;this.state=5}
          getCurrentTime(){return this.at+(this.state===1?(performance.now()-this.start)/1000:0)}
          getDuration(){return 90}
          getPlayerState(){return this.state}
          seekTo(at){this.at=at;this.start=performance.now()}
          playVideo(){this.seekTo(this.getCurrentTime());this.state=1;this.events.onStateChange({data:1})}
          pauseVideo(){this.seekTo(this.getCurrentTime());this.state=2;this.events.onStateChange({data:2})}
          destroy(){this.button.remove()}
        }};
        window.onYouTubeIframeAPIReady();
        """))
    page=ctx.new_page()
    study_requests=[]
    page.on("request",lambda r:study_requests.append(r.method) if "/study-time/" in r.url else None)
    page.set_default_timeout(12000)
    page.on("pageerror",lambda e:print("UI error",str(e)[:100]))
    page.goto(WEB+"/login?callbackUrl=/en/es/review",timeout=90000)
    page.fill("#email",EMAIL)
    page.fill("#password","synthetic-only")
    page.click('button[type=submit]')
    page.wait_for_url("**/en/es/review",timeout=90000)
    page.get_by_text("Recall mode",exact=True).first.wait_for(timeout=60000)
    print("Signed in")
    page.get_by_role("button",name="Account",exact=True).first.click()
    page.get_by_role("button",name="Settings",exact=True).first.click()
    page.get_by_text("Agents",exact=True).first.click()
    page.locator("#enable-mcp").click()
    code=page.locator("output").filter(has_text=re.compile(r"^\d{8}$")).inner_text()
    state=tool("pair_display",code=code)
    assert state["writable"]
    page.get_by_text("Agent connected",exact=True).wait_for()
    page.keyboard.press("Escape")
    print("Paired",state.get("target"),state.get("learner"))
    wait(lambda s:s.get("learner",{}).get("level")==3)
    for mode in ["mixed","choose","spell","scrabble","recall"]:
        print("Starting",mode)
        act("mode",mode=mode)
        st=act("start")
        st=wait(lambda s:s["phase"] in ("test","revealed"))
        effective=st["effectiveMode"]
        if effective=="choose":
            print("Choices",len(st["choices"]))
            assert "compass" in st["choices"]
            act("answer",text="compass")
        elif effective in ("spell","scrabble"):
            if effective=="scrabble":
                assert sorted(st["scrabble"]["blocks"])==sorted("brújula")
            act("answer",text="brújula")
        st=wait(lambda s:s["phase"]=="revealed")
        st=wait(lambda s:s.get("history"))
        print(mode,effective,st.get("correct"),len(st["history"]),st.get("provenance"))
        assert st["translation"] and st["explanation"]
        if effective!="recall":
            assert st["correct"]
    baseline=len(st["history"])
    assert st["gender"][0]["value"]=="f" and st["levels"][0]["value"]=="B1"
    assert st["source"]=="Synthetic QA booklet" and st["provenance"]["savedAt"]
    token=next(t for t in st["sentence"]["tokens"] if t["text"]=="brújula")
    act("token",index=token["index"])
    popup=wait(lambda s:len((s.get("popup") or {}).get("senses",[]))>=2)["popup"]
    sense=popup["senses"][1]["key"]
    assert act("sense",key=sense)["popup"]["selected"]["key"]==sense
    act("dismiss")
    print("Exact sense passed")
    for tab in ["external","corpus","examples"]:
        act("tab",tab=tab)
        page.wait_for_timeout(500)
        state=tool("get_review_card")
        print(tab,str(state.get({"examples":"videos"}.get(tab,tab)))[:180])
        if tab=="external":
            assert state["external"]["destinations"]
            assert all(x["url"].startswith("https://") for x in state["external"]["destinations"])
        if tab=="corpus":
            for section in ["examples","related","collocations"]:
                act("corpus",section=section)
                wait(lambda s:s["corpus"]["results"]["rows"])
    act("filter",filter="entertainment",sort="date",forms=False)
    data=wait(lambda s:s["videos"]["items"] and not s["videos"]["loading"])["videos"]
    assert data["filter"]=="entertainment" and data["sort"]=="date" and not data["forms"]
    act("video",video=data["items"][0]["video"])
    page.get_by_role("button",name="Fixture Play").click()
    for n in range(2):
        if n:
            act("media",action="replay")
        clip=wait(lambda s:s.get("player",{}).get("activated") and not s["player"]["playing"])["player"]
        print("Cue stop error (ms)",round((clip["time"]-clip["end"])*1000,2))
        assert clip["start"]==2.125 and clip["end"]==3.375
        assert 0<=clip["time"]-clip["end"]<.2
    act("media",action="close")
    act("tab",tab="word")
    act("mode",mode="choose")
    act("start")
    st=wait(lambda s:s.get("choices"))
    act("answer",text="compass",responseTimeMs=2000)
    st=wait(lambda s:s["phase"]=="revealed")
    assert st["ratingRecommendation"]==dict(rating="easy",basis="measured-response-time",responseTimeMs=2000)
    act("rate",rating="easy")
    st=wait(lambda s:s.get("target")=="huella" and not s.get("awaitingNext"))
    assert st["phase"]=="front" and st["canUndo"]
    act("undo")
    st=wait(lambda s:s.get("target")=="brújula" and s["phase"]=="revealed")
    assert st["correct"] and st["ratingRecommendation"]["rating"]=="easy"
    print("Confirmed rating advances; Undo restores prior answered card and recommendation")
    act("mode",mode="recall")
    for _ in range(3):
        act("reveal")
        act("rate",rating="good")
    act("reveal")
    wait(lambda s:s.get("entryId")=="fixture-es-bag")
    act("tab",tab="inflections")
    table=wait(lambda s:(s.get("inflections") or {}).get("rows"))["inflections"]
    assert [row["form"] for row in table["rows"]]==["cantar","canto"]
    assert not study_requests, "Pilot contacted study sync"
    print("Morphology and study exclusion passed")
    tool("disconnect_display")
    result=rpc("tools/call",dict(name="get_review_card",arguments={}))
    assert result.get("isError")
    print("Disconnect passed")
    browser.close()

try:
    with sync_playwright() as playwright:
        test(playwright)
finally:
    proc.stdin.close()
    proc.wait(timeout=10)
