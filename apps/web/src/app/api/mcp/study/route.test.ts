import { afterEach, expect, it, vi } from 'vitest';
import { handleStudy } from '../../../../../../mcp/src/study-server';

afterEach(() => vi.unstubAllGlobals());

it('challenges for the detached resource and discovers only granted tools without a live page', async () => {
  const url = 'https://study.example/api/mcp/study';
  const token = 'T'.repeat(43);
  let active = true;
  const upstream = vi.fn(async (endpoint: string, init: RequestInit) => {
    expect(endpoint).toBe('https://api.example/mcp/study/read');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-lp-study-capability')).toBe(token);
    if (!active) return Response.json({}, { status: 401 });
    const body = JSON.parse(String(init.body));
    if (body.kind === 'status')
      return Response.json({ mode: 'agent-only', scopes: ['review.read'], writable: false });
    expect(body).toEqual({ kind: 'card', position: 0 });
    return Response.json({ phase: 'front', position: 0 });
  });
  vi.stubGlobal('fetch', upstream);
  const call = (method: string, params: unknown, credential = token) =>
    handleStudy(
      new Request(url, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + credential,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
      }),
      'https://api.example',
      url,
    );
  const challenge = await call('tools/list', {}, 'short');
  expect(challenge.status).toBe(401);
  expect(challenge.headers.get('WWW-Authenticate')).toContain(url + '/metadata');
  expect(upstream).not.toHaveBeenCalled();
  const list = await (await call('tools/list', {})).json();
  expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
    'study_status',
    'recall_card',
    'get_review_card',
    'set_review_mode',
    'start_test',
    'answer_test',
    'skip_card',
    'restore_skipped',
    'mark_correct',
    'reveal_card',
  ]);
  const card = await (
    await call('tools/call', { name: 'recall_card', arguments: { position: 0 } })
  ).json();
  expect(card.result.structuredContent).toEqual({ phase: 'front', position: 0 });
  active = false;
  expect((await call('tools/list', {})).status).toBe(401);
});

it('rates a revealed card through the shared FSRS scheduler and resolves the original operation', async () => {
  const { fsrs } = await import('@langplayer/utils');
  const url='https://study.example/api/mcp/study';
  const now=Date.now();
  const initial=fsrs.rate(fsrs.newCard(now-86400000),'good',now-86400000);
  const args={operationId:'3bf95644-2535-4ab7-833d-ae1bc97d0732',wordId:'fixture',cardRevision:'c'.repeat(64),revealProof:'d'.repeat(64),rating:'good'};
  let receipt:undefined|Record<string,unknown>;
  const upstream=vi.fn(async (_endpoint:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(body.kind==='status')return Response.json({mode:'agent-only',scopes:['review.read','review.write'],writable:true});
    if(body.kind==='prepare_rate')return Response.json(receipt??{outcome:'ready',state:initial,serverTime:now,l2:'es'});
    if(body.kind==='commit_rate'){
      expect(body).toMatchObject(args);
      expect(body.state.reps).toBe(initial.reps+1);
      expect(body.state.lastReview).toBe(now);
      receipt={outcome:'committed',receipt:{operationId:args.operationId}};
      return Response.json(receipt);
    }
    if(body.kind==='resolve_rate')return Response.json(receipt);
    throw Error('unexpected call');
  });
  vi.stubGlobal('fetch',upstream);
  const call=(method:string,params:unknown)=>handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'T'.repeat(43),'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method,params,id:1})}),'https://api.example',url);
  const list=await(await call('tools/list',{})).json();
  expect(list.result.tools.map((t:{name:string})=>t.name)).toContain('rate_card');
  for (const name of ['rate_card','rate_card','resolve_rating']) {
    const result=await(await call('tools/call',{name,arguments:args})).json();
    expect(result.result.structuredContent).toEqual(receipt);
  }
  expect(upstream.mock.calls.filter(([,init])=>JSON.parse(String(init.body)).kind==='commit_rate')).toHaveLength(1);
});

it.each(['ready','next-failed','superseded'] as const)('keeps a committed rating distinct from %s continuation and never re-rates on replay',async scenario=>{
  const {fsrs}=await import('@langplayer/utils');
  const url='https://study.example/api/mcp/study',now=Date.now();
  const initial=fsrs.rate(fsrs.newCard(now-86400000),'good',now-86400000);
  const args={operationId:'3bf95644-2535-4ab7-833d-ae1bc97d0732',wordId:'rated-fixture',cardRevision:'c'.repeat(64),revealProof:'d'.repeat(64),rating:'good'};
  const receipt={outcome:'committed',receipt:{operationId:args.operationId}};
  let committed=false;
  const card={phase:'front',position:0,revision:'f'.repeat(64),effectiveMode:'choose',wordId:'next-fixture'};
  const ready={...card,phase:'test',questionStatus:'ready',choices:['room','tree','ball','boat']};
  const upstream=vi.fn(async(_endpoint:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(body.kind==='status')return Response.json({mode:'agent-only',scopes:['review.read','review.write'],writable:true});
    if(body.kind==='prepare_rate')return Response.json(committed?receipt:{outcome:'ready',state:initial,serverTime:now});
    if(body.kind==='commit_rate'){committed=true;return Response.json(receipt);}
    if(body.kind==='next_after_rating'){
      expect(body).toEqual({kind:'next_after_rating',position:0,operationId:args.operationId});
      if(scenario==='superseded')return Response.json({}, {status:409});
      return Response.json(card);
    }
    if(body.kind==='test_prepare'){
      expect(body).toEqual({kind:'test_prepare',position:0,revision:card.revision,regenerate:false,afterRatingOperationId:args.operationId});
      return scenario==='ready'?Response.json(ready):Response.json({}, {status:503});
    }
    throw Error('unexpected request');
  });
  vi.stubGlobal('fetch',upstream);
  const call=()=>handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'T'.repeat(43),'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name:'rate_and_next',arguments:args},id:1})}),'https://api.example',url);
  const first=(await(await call()).json()).result.structuredContent;
  expect(first).toMatchObject(receipt);
  expect(first.nextOutcome).toBe(scenario==='ready'?'current':scenario==='next-failed'?'unavailable':'superseded');
  if(scenario==='ready') expect(first.nextCard).toEqual(ready);
  const second=(await(await call()).json()).result.structuredContent;
  expect(second).toMatchObject({...receipt,nextOutcome:'superseded',nextAction:'get_review_card'});
  for(const kind of ['commit_rate','next_after_rating'])expect(upstream.mock.calls.filter(([,init])=>JSON.parse(String(init.body)).kind===kind)).toHaveLength(1);
});


it('distinguishes disallowed origins and transient status failures without widening access',async()=>{
  const url='https://study.example/api/mcp/study';
  const fetch=vi.fn(async()=>Response.json({}, {status:503}));vi.stubGlobal('fetch',fetch);
  const call=(origin?:string)=>handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'T'.repeat(43),'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(origin?{Origin:origin}:{})},body:JSON.stringify({jsonrpc:'2.0',method:'tools/list',params:{},id:1})}),'https://api.example',url);
  const blocked=await call('https://other.example');expect(blocked.status).toBe(403);expect(await blocked.json()).toMatchObject({error:'origin_not_allowed'});expect(fetch).not.toHaveBeenCalled();
  const busy=await call();expect(busy.status).toBe(503);expect(busy.headers.get('Retry-After')).toBe('2');expect(await busy.json()).toMatchObject({error:'study_unavailable'});
});
