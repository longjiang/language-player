#!/usr/bin/env python3
"""Live, opt-in Playwright E2E: real localhost UI and Flask/model calls.
Run from repo root with Playwright installed: python3 scripts/level-test-browser-smoke.py.
Default is 35 isolated guest contexts x 24 questions; makes real model calls.
No user login/profile changes, no mocks, and default network is localhost only.
"""
import argparse
import asyncio
import json
import re
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent

def supported_picker_languages():
    word_list = (ROOT / "packages/shared/src/word-list.ts").read_text()
    data = (ROOT / "packages/shared/src/language-data.ts").read_text()
    band = re.search(r"WORD_LIST_BAND_L2S\s*=\s*\[(.*?)\]", word_list, re.S).group(1)
    experimental = re.search(r"EXPERIMENTAL_L2S:[^=]+?=\s*\[(.*?)\]", data, re.S).group(1)
    excluded = set(re.findall(r"'([\w-]+)'", experimental))
    return ["no" if code == "nb" else code for code in [*re.findall(r"'([\w-]+)'", band), "zh"] if code not in excluded]

def locale(l1):
    return json.loads((ROOT / f"packages/shared/locales/{l1}.json").read_text())

async def run_language(browser, language, args, write_result):
    l1 = "es" if language == "en" else "en"
    strings = locale(l1)
    text = strings["level_test"]
    result = {"language": language, "l1": l1, "ok": False, "answers": [], "recoveries": [], "network": [], "console": [], "elapsed_s": 0}
    start = time.monotonic()
    context = await browser.new_context(viewport={"width": 1024, "height": 900}, locale=l1)
    async def only_local_test_requests(route):
        if urlparse(route.request.url).netloc in ("127.0.0.1:5001", "localhost:5001"):
            await route.continue_()
        else:
            await route.abort()
    await context.route(re.compile(r"/(?:dictionary/level-test/items|chatgpt)(?:\?|$)"), only_local_test_requests)
    page = await context.new_page()
    current = 0
    def response(r):
        if "/dictionary/level-test/items" in r.url or "/chatgpt" in r.url:
            req = r.request
            kind = "dictionary"
            if "/chatgpt" in r.url:
                try:
                    prompt = (req.post_data_json or {}).get("prompt", "")
                    kind = "screen" if prompt.startswith("Identify transparent") else "verify" if prompt.startswith("Independently") else "writer"
                except Exception:
                    kind = "model"
            result["network"].append({"question": current, "kind": kind, "status": r.status, "url": urlparse(r.url).netloc, "at_s": round(time.monotonic()-start, 2)})
    def failed(r):
        if "/dictionary/level-test/items" in r.url or "/chatgpt" in r.url:
            result["network"].append({"question":current,"kind":"request-failed","url":urlparse(r.url).netloc,"error":r.failure})
    page.on("response", response)
    page.on("requestfailed", failed)
    page.on("console", lambda m: result["console"].append({"question":current,"text":m.text}) if "level-test" in m.text else None)
    page.on("pageerror", lambda e: result["console"].append({"question":current,"text":str(e),"pageerror":True}))
    retry = page.get_by_role("button", name=strings["action"]["retry"], exact=True)
    radio = page.get_by_role("radio")
    progress = lambda n: text["progress"].replace("{current}", str(n)).replace("{total}", "24")
    async def wait_question(n):
        # On genuine application errors, record the first failure and try the
        # actual Retry control twice. A recovered run stays distinguishable.
        for attempt in range(3):
            await radio.first.or_(retry).first.wait_for(state="visible",timeout=args.timeout_ms)
            if await radio.first.is_visible():
                await page.get_by_text(progress(n),exact=True).wait_for(state="visible",timeout=5000)
                assert await radio.count()==4, "expected exactly four visible radio choices"
                return
            body=await page.locator("body").inner_text()
            result["recoveries"].append({"question":n,"attempt":attempt+1,"body":body[-900:],"last_console":result["console"][-5:]})
            if attempt==2: raise RuntimeError(f"Question {n} failed after two UI retries: {body[-600:]}")
            await retry.click()
    async def check_answers():
        toggle=page.get_by_role("button",name=text["show_answers"],exact=True)
        await toggle.wait_for(state="visible",timeout=args.timeout_ms)
        aid=await toggle.get_attribute("aria-controls")
        await toggle.click()
        review=page.locator(f'[id="{aid}"] li')
        await review.nth(23).wait_for(state="visible",timeout=10000)
        assert await review.count()==24, "result must show exactly 24 answer rows"
        rows=await review.locator("p.font-medium").all_text_contents()
        assert rows==[a["head"] for a in result["answers"]], "review words differ from answered test"
    try:
        await page.goto(f"{args.origin}/{l1}/{language}/level-test",wait_until="domcontentloaded",timeout=args.timeout_ms)
        session=await context.request.get(f"{args.origin}/api/auth/session",timeout=15000)
        assert session.ok and not (await session.json() or {}).get("user"), "isolated guest session required"
        consent=page.get_by_role("button",name=re.compile(r"Reject non-essential|Rechazar",re.I))
        async def dismiss_consent(wait_ms=5000):
            try:
                await consent.first.wait_for(state="visible",timeout=wait_ms)
            except Exception:
                return
            await consent.first.click()
            await consent.first.wait_for(state="hidden",timeout=10000)
        begin=page.get_by_role("button",name=text["start"],exact=True)
        await begin.wait_for(state="visible",timeout=args.timeout_ms)
        await dismiss_consent()
        await begin.click()
        for n in range(1,25):
            current=n
            await wait_question(n)
            head=await page.get_by_role("radiogroup").get_attribute("aria-label")
            assert head and head not in [a["head"] for a in result["answers"]], "repeated/empty question"
            choices=await radio.locator("span:last-child").all_inner_texts()
            assert len(set(choices))==4 and all(c.strip() for c in choices), "repeated/empty options"
            # Deterministic rotating choice index; not knowledge of the answer.
            index=(n-1)%4
            result["answers"].append({"number":n,"head":head,"choices":choices,"selected":index,"at_s":round(time.monotonic()-start,2)})
            await radio.nth(index).click()
            if n % 6 == 0:
                print(f"{language}: clicked {n}/24 at {time.monotonic()-start:.1f}s",flush=True)
        current=24
        heading=page.get_by_role("heading",name=re.compile("^"+re.escape(text["result_title"].split("{level}")[0])))
        await heading.wait_for(state="visible",timeout=args.timeout_ms)
        result["result_title"]=await heading.inner_text()
        await page.get_by_text(text["measured_on"].replace("{count}","24"),exact=True).wait_for(state="visible",timeout=10000)
        await check_answers()
        result["review_verified"]=True
        await dismiss_consent(1000)
        past=page.get_by_role("button",name=text["past_scores"],exact=True)
        await past.click()
        past_heading=page.get_by_role("heading",name=text["past_scores"],exact=True)
        await past_heading.wait_for(state="visible",timeout=10000)
        list_button=past_heading.locator("../..").locator("ul li button").first
        await list_button.wait_for(state="visible",timeout=10000)
        await list_button.click()
        await heading.wait_for(state="visible",timeout=10000)
        assert await heading.inner_text()==result["result_title"], "past score differs from completed score"
        await check_answers()
        result["history_verified"]=True
        # Verify the test really used local Flask (and not production).
        assert result["network"] and all(x.get("url") in ("127.0.0.1:5001","localhost:5001") for x in result["network"]), "non-local test transport"
        result["ok"]=True
    except Exception as exc:
        result["error"]=str(exc)
        result["failed_question"]=current
        try:
            result["body"]= (await page.locator("body").inner_text())[-2200:]
            await page.screenshot(path=str(args.output.parent/f"{args.output.stem}-failure-{language}.png"),full_page=True)
            await context.storage_state(path=str(args.output.parent/f"{args.output.stem}-guest-{language}.json"))
        except Exception:
            pass
    finally:
        result["elapsed_s"]=round(time.monotonic()-start,2)
        await write_result(result)
        await context.close()
    return result

async def main(args):
    langs=args.languages.split(",") if args.languages else supported_picker_languages()
    args.output.parent.mkdir(parents=True,exist_ok=True)
    lock=asyncio.Lock()
    async def write_result(result):
        async with lock:
            with args.output.open("a",encoding="utf-8") as target:
                target.write(json.dumps(result,ensure_ascii=False)+"\n")
            print(f'{result["language"]}: {"PASS" if result["ok"] else "FAIL"} {len(result["answers"])}/24, {result["elapsed_s"]}s, recoveries={len(result["recoveries"])}'+(f', {result.get("error")}' if not result["ok"] else ""),flush=True)
    print(f"Starting {len(langs)} full guest UI runs: {','.join(langs)}",flush=True)
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        semaphore=asyncio.Semaphore(args.concurrency)
        async def limited(lang):
            async with semaphore:
                return await run_language(browser,lang,args,write_result)
        results=await asyncio.gather(*(limited(lang) for lang in langs))
        await browser.close()
    print(f"Completed {sum(r['ok'] for r in results)}/{len(results)} tests, {sum(len(r['answers']) for r in results)} answers; logs: {args.output}",flush=True)
    return 0 if all(r["ok"] for r in results) else 1

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin",default="http://localhost:3000")
    parser.add_argument("--languages",help="comma-separated picker codes; default all non-experimental")
    parser.add_argument("--concurrency",type=int,default=4)
    parser.add_argument("--timeout-ms",type=int,default=90000)
    parser.add_argument("--output",type=Path,default=Path("/tmp/lp-level-test-browser-results.jsonl"))
    args=parser.parse_args()
    assert urlparse(args.origin).hostname in ("localhost","127.0.0.1"), "local browser only"
    assert 1<=args.concurrency<=8
    if args.output.exists():
        raise SystemExit(f"Output already exists; choose a new --output: {args.output}")
    raise SystemExit(asyncio.run(main(args)))
