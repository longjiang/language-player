"""Disposable PostgreSQL, signed-in Brave and the actual Study MCP endpoint. Loopback only."""
import json,uuid
from urllib.parse import urlsplit
import requests
from playwright.sync_api import sync_playwright
WEB='http://127.0.0.1:3002';API='http://127.0.0.1:8798';RESOURCE=WEB+'/api/mcp/study';BRAVE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
client=requests.Session();client.trust_env=False
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=BRAVE,headless=True,args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']);ctx=browser.new_context(service_workers='block');ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc in ('127.0.0.1:3002','127.0.0.1:8798') else r.abort())
    page=ctx.new_page();page.set_default_timeout(60000)
    with page.expect_response('**/api/auth/session') as auth_ready:
        page.goto(WEB+'/login?callbackUrl=/en/es/settings/agents')
    assert auth_ready.value.status==200
    page.fill('#email','mcp-fixture@invalid.example');page.fill('#password','synthetic-only');page.click('button[type=submit]');page.wait_for_url('**/en/es/settings/agents');page.get_by_role('button',name='Authorize and copy one-time setup').click();box=page.get_by_role('textbox',name='Authorize and copy one-time setup');box.wait_for();setup=json.loads(box.input_value());page.close();assert len(ctx.pages)==0
    creds=client.post(setup['token_endpoint'],data=setup['exchange'],timeout=25).json();headers={'Authorization':'Bearer '+creds['access_token'],'Accept':'application/json, text/event-stream'}
    def call(name,**args):
        r=client.post(RESOURCE,json=dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name=name,arguments=args)),headers=headers,timeout=35);assert r.status_code==200,(name,r.status_code);return r.json()['result']
    def tool(name,**args):
        result=call(name,**args);assert not result.get('isError'),(name,result.get("isError"));print('PASS',name,flush=True);return result['structuredContent']
    def rotate():
        global creds
        creds=client.post(setup['token_endpoint'],data=dict(grant_type='refresh_token',client_id=setup['exchange']['client_id'],resource=RESOURCE,refresh_token=creds['refresh_token']),timeout=20).json()
        headers['Authorization']='Bearer '+creds['access_token']
    def current():
        return tool('get_tutor_card')
    def decision(turn):
        return {**{k:turn[k] for k in ('revision','cardRevision','questionId','wordId')},
                'answer':'room','correct':True,'rating':'hard','operationId':str(uuid.uuid4())}
    def join(page):
        page.goto(WEB+'/en/es/settings/agents')
        code=tool('create_display_code')['code']
        page.locator('#study-join').fill(code)
        page.get_by_role('button',name='Connect to an agent',exact=True).click()
        page.wait_for_url('**/en/es/review?study=display')
        page.locator('[data-study-display]').get_by_text('Agent connected').wait_for()
    for mode in ('recall','choose','spell','scrabble','mixed'):
        tool('set_review_mode',mode=mode)
        turn=current();assert turn['mode']==mode
        recipe=turn['privateTutor']['recipe'];assert recipe['tasks'] and recipe['version']=='lp-review-1'
        assert not turn['displayAttached'] and turn['learnerLevel']['level']==3 and turn['reviewProgress']['previouslyStudiedOnly']
        rotate()
        assert current()==turn
        assert 'privateTutor' not in tool('get_review_card',position=0)
        if mode in ('spell','scrabble','mixed'):
            assert recipe['tasks'][0]['maskedContext']=='We _____ every day.'
            assert 'target' not in turn and 'context' not in turn
        assert not ctx.pages
    tool('set_review_mode',mode='choose')
    turn=current();assert turn['target']=='study'
    assert call('present_tutor_question',revision=turn['revision'],questionId=turn['questionId'],presentation=dict(task='definition',question='Choose',choices=['s','t','u','v'])).get('isError')
    tool('skip_card',position=0,revision=turn['revision'],confirmed=True)
    front=current();assert front['target']=='cuarto'
    assert 'translation' not in front['privateTutor']['source']['context']
    args=dict(position=0,revision=front['revision'])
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
    assert current()['phase']=='front' and not ctx.pages
    assert tool('restore_skipped',confirmed=True)['outcome']=='restored_to_session'
    first=current();assert first['target']=='study'
    submit={**decision(first),'answer':'to acquire knowledge'}
    result=tool('answer_rate_and_next',**submit)
    assert result['outcome']=='committed' and result['receipt']['state']['rating']=='hard'
    assert result['nextCard']['privateTutor']['source']['target']=='cuarto'
    assert tool('answer_rate_and_next',**submit)['receipt']==result['receipt']
    assert tool('resolve_tutor_rating',**submit)['receipt']==result['receipt']
    assert call('answer_rate_and_next',**{**submit,'answer':'modified'}).get('isError')
    assert not ctx.pages
    page=ctx.new_page();page.set_default_timeout(45000)
    join(page)
    display=page.locator('[data-study-display]')
    display.get_by_text('cuarto',exact=True).wait_for()
    turn=current();assert turn['displayAttached']
    controls=dict(revision=turn['revision'],questionId=turn['questionId'])
    examples=tool('review_video_examples',position=0,revision=turn['revision'],forms=True,sort='title')
    cue=examples['results'][0]
    assert cue['clip']['end']==3.375 and cue['clip']['start']==2.125
    assert tool('review_example_player',**controls,action='select',match=cue['match'],filters=examples['filters'])['status']=='queued'
    page.get_by_text('Fixture room',exact=False).first.wait_for(timeout=15000)
    def player_status(wanted):
        for _ in range(14):
            page.wait_for_timeout(550)
            state=tool('review_example_player',**controls,action='status')['status']
            if state in wanted:return state
        raise AssertionError(state)
    status=player_status({'activation_required','unavailable'})
    print('PASS verified subtitle modal, reported '+status+' before manual activation',flush=True)
    if status=='activation_required':
        tool('review_example_player',**controls,action='play')
        player_status({'activation_required','unavailable'})
        tool('review_example_player',**controls,action='close')
        player_status({'closed'})
    else:
        page.keyboard.press('Escape')
    presentation=dict(task='definition',question='What does cuarto mean here?',choices=['roof','room','road','hall'])
    tool('present_tutor_question',revision=turn['revision'],questionId=turn['questionId'],presentation=presentation)
    display.get_by_role('button',name='2. room').wait_for()
    assert [v.strip() for v in display.get_by_role('button').all_inner_texts()][-4:]==['1. roof','2. room','3. road','4. hall']
    assert 'fourth' not in display.inner_text() and 'Correct' not in display.inner_text()
    page.reload()
    display.get_by_role('button',name='2. room').click()
    display.get_by_text('Your answer: room').wait_for()
    turn=current();assert turn['learnerAnswer']=='room'
    tool('show_tutor_feedback',revision=turn['revision'],questionId=turn['questionId'],answer='room',correct=True)
    display.get_by_text('Correct',exact=True).wait_for()
    display.get_by_role('button',name='Disconnect display').click()
    page.wait_for_url('**/en/es/settings/agents')
    assert not current()['displayAttached']
    join(page)
    display.get_by_text('Your answer: room').wait_for()
    turn=current();submit=decision(turn)
    done=tool('answer_rate_and_next',**submit)
    assert done['nextCard']['phase']=='complete'
    display.get_by_text('All Done for Now!',exact=True).wait_for()
    tool('undo_rating',operationId=str(uuid.uuid4()),ratingOperationId=submit['operationId'])
    restored=current()
    assert restored['submitted']=='room' and restored['correct'] and restored['choices']==presentation['choices']
    display.get_by_text('Your answer: room').wait_for()
    assert tool('resolve_tutor_rating',**submit)['receipt']==done['receipt']
    # Independent legacy clients can explicitly fall back to the normal generator.
    # This local provider is a fixture. The default flow above never requests it.
    page.close()
    assert not ctx.pages
    tool('set_review_mode',mode='choose')
    last=current()
    fallback=tool('start_test',position=0,revision=last['revision'],regenerate=False)
    assert fallback['questionStatus']=='ready' and 'room' in fallback['choices'] and 'correctAnswer' not in fallback
    feedback=tool('answer_test',position=0,revision=fallback['revision'],questionId=fallback['questionId'],answer='room')
    assert feedback['correct'] and feedback['phase']=='revealed'
    browser.close()
    print('PASS private tutor, refresh, all modes, pre-answer exploration, exact receipt, optional display event, answer, detach, rejoin, completion and answered Undo',flush=True)
