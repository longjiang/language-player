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
    'review_dictionary',
    'review_history',
    'review_context_tokens',
    'inspect_context_token',
    'review_inflections',
    'review_video_examples',
    'review_corpus',
    'review_translate',
    'review_explain',
    'review_references',
    'review_example_player',
    'create_display_code',
    'present_tutor_question',
    'regenerate_tutor_question',
    'show_tutor_feedback',
    'get_tutor_card',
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


it('binds contextual tools to an exact revealed card and uses normal unauthenticated provider routes without forwarding the study credential',async()=>{
  const url='https://study.example/api/mcp/study',revision='f'.repeat(64),token='T'.repeat(43);
  const seed={wordId:'w123',target:'cuarto',lemma:'cuarto',l1:'en',l2:'es',definitionLanguage:'en',entry:{id:'w123',head:'cuarto',definitions:['room','fourth']},forms:['cuarto','cuartos'],context:{text:'Hizo murales que cubrieron todo el cuarto.'},occurrences:[{savedAt:1,form:'cuarto'}]};
  let revealed=false;
  const provider=vi.fn(async(endpoint:string,init:RequestInit)=>{
    if(endpoint.endsWith('/mcp/study/read')){
      const b=JSON.parse(String(init.body));
      if(b.kind==='status')return Response.json({mode:'agent-only',scopes:['review.read'],writable:false});
      expect(b.revision).toBe(revision);
      if(b.kind==='explore_seed'||b.kind==='video_seed')return revealed?Response.json({...seed,videoPolicy:{isPro:true,expand:false}}):Response.json({error:'reveal_required'},{status:409});
      if(b.kind==='review_history')return Response.json({history:[{at:1,rating:'good',voidedAt:null}],next:null});
      if(b.kind==='translate_current'){expect(b.confirmed).toBe(true);return revealed?Response.json({translation:'She made murals that covered the whole room.',wordId:seed.wordId}):Response.json({error:'reveal_required'},{status:409});}
    }
    expect(new Headers(init.headers).get('X-LP-Study-Capability')).toBeNull();
    expect(new Headers(init.headers).get('Authorization')).toBeNull();
    if(endpoint.endsWith('/chatgpt/stream')){expect(JSON.parse(String(init.body)).prompt).toContain(seed.context.text.slice(0,-1));return new Response('data: {"t":"Room in context."}\n\ndata: [DONE]\n\n',{status:200});}
    if(endpoint.includes('/inflect-pattern?')){expect(new URL(endpoint).searchParams.get('text')).toBe('cuarto');return Response.json([{form:'cuartos'}]);}
    if(endpoint.includes('/subs-search?')){expect(new URL(endpoint).searchParams.get('terms')).toBe('cuarto');return Response.json([{youtube_id:'fixture0001',title:'Fixture room',subs_l2:'starttime,line,duration\n2.125,El cuarto,1.25\n3.375,Fin,2'}]);}
    if(endpoint.includes('/sketch-engine/examples?')){expect(new URL(endpoint).searchParams.get('word')).toBe('cuarto');return Response.json({corpname:'fixture',examples:[{l2:'El cuarto de la casa.',l1:'The room of the house.',ref:'fixture'}]});}
    if(endpoint.endsWith('/lemmatize-normalized'))return Response.json({tokens:[{text:seed.context.text,lemmas:[{lemma:'cuarto'}]}]});
    throw Error('unexpected provider');
  });
  vi.stubGlobal('fetch',provider);
  const call=async(name:string,args:Record<string,unknown>={})=>(await(await handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name,arguments:{position:0,revision,...args}},id:1})}),'https://api.example',url)).json()).result;
  expect((await call('review_inflections')).isError).toBe(true);expect(provider.mock.calls.every(([endpoint])=>endpoint.endsWith('/mcp/study/read'))).toBe(true);
  revealed=true;
  expect((await call('review_dictionary')).structuredContent).toMatchObject({lemma:'cuarto',context:seed.context,entry:seed.entry});
  expect((await call('review_inflections')).structuredContent).toMatchObject({inflections:[{form:'cuartos'}]});
  expect((await call('review_corpus',{kind:'examples'})).structuredContent).toMatchObject({lemma:'cuarto',corpus:{source:'fixture',items:[{text:'El cuarto de la casa.'}]}});
  expect((await call('review_context_tokens')).structuredContent.tokens).toHaveLength(1);
  expect((await call('review_video_examples',{forms:false})).structuredContent).toMatchObject({senseStatus:'form_matches_require_context_check',results:[{title:'Fixture room',line:'El cuarto',clip:{start:2.125,end:3.375}}]});
  expect((await call('review_history')).structuredContent.history).toHaveLength(1);
  expect((await call('review_references')).structuredContent.links.length).toBeGreaterThan(0);
  expect((await call('review_explain',{confirmed:false})).isError).toBe(true);
  expect((await call('review_translate',{confirmed:false})).isError).toBe(true);
  expect(provider.mock.calls.filter(([endpoint])=>endpoint.endsWith('/chatgpt/stream'))).toHaveLength(0);
  expect((await call('review_explain',{confirmed:true})).structuredContent).toMatchObject({explanation:'Room in context.',partial:false});
  expect((await call('review_translate',{confirmed:true})).structuredContent.translation).toContain('whole room');
});

it.each(['lost-reply','unavailable','superseded'] as const)('instructs a fresh tutor and recovers %s without another write',async scenario=>{
  const url='https://study.example/api/mcp/study';
  const {fsrs}=await import('@langplayer/utils');
  const now=Date.now();
  const card={wordId:'term',cardRevision:'c'.repeat(64),revision:'f'.repeat(64),questionId:'ef3d8791-c1ec-49a4-b071-290bb83f0840'};
  const input={...card,operationId:'aa83d7f0-5871-4328-ae8d-698986a35331',answer:'a place to stay',correct:true,rating:'hard'};
  const receipt={outcome:'committed',receipt:{operationId:input.operationId}};
  const requests:string[]=[];
  const after=vi.fn();
  let saved=false;
  vi.stubGlobal('fetch',async(endpoint:string,init:RequestInit)=>{
    expect(endpoint).toBe('https://api.example/mcp/study/read');
    const body=JSON.parse(String(init.body));requests.push(body.kind);
    if(body.kind==='status')return Response.json({mode:'agent-only',scopes:['review.read','review.write'],writable:true});
    if(body.kind==='tutor_card')return Response.json({...card,phase:'front',effectiveMode:'choose',privateSource:{
      wordId:'term',l1:'en',l2:'es',target:'cuarto',forms:['cuarto'],entry:{head:'cuarto',definitions:['room']},definitionLanguage:'en',context:{text:'El cuarto.'}}});
    if(body.kind==='prepare_tutor')return Response.json(saved?{...receipt,replay:true}:{outcome:'ready',state:fsrs.rate(fsrs.newCard(now-86400000),'good',now-86400000),serverTime:now});
    if(body.kind==='commit_tutor'){
      expect(body).toMatchObject(input);saved=true;
      if(scenario==='lost-reply')throw Error('lost');
      return Response.json(receipt);
    }
    if(body.kind==='resolve_tutor'){expect(body).toMatchObject(input);return Response.json(receipt);}
    if(body.kind==='next_tutor')return Response.json({}, {status:scenario==='superseded'?409:503});
    throw Error('unexpected request');
  });
  async function rpc(method:string,params:unknown){
    const response=await handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'X'.repeat(43),'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method,params,id:1})}),'https://api.example',url,after);
    return (await response.json()).result;
  }
  const init=await rpc('initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'test',version:'1'},capabilities:{}});
  expect(init.instructions).toContain('get_tutor_card');
  expect(init.instructions).toContain('resolve_tutor_rating');
  const turn=await rpc('tools/call',{name:'get_tutor_card',arguments:{}});
  expect(turn.structuredContent.privateTutor.recipe.tasks[0].task).toBe('definition');
  const submit=()=>rpc('tools/call',{name:'answer_rate_and_next',arguments:input});
  const first=(await submit()).structuredContent;
  if(scenario==='lost-reply'){
    expect(first).toMatchObject({outcome:'pending',nextAction:'resolve_tutor_rating'});
    const adopted=await rpc('tools/call',{name:'resolve_tutor_rating',arguments:input});
    expect(adopted.structuredContent).toMatchObject(receipt);
  }else expect(first).toMatchObject({...receipt,nextOutcome:scenario});
  expect((await submit()).structuredContent).toMatchObject({...receipt,nextAction:'get_tutor_card'});
  expect(requests.filter(v=>v==='commit_tutor')).toHaveLength(1);
  expect(requests.filter(v=>v==='next_tutor')).toHaveLength(scenario==='lost-reply'?0:1);
  expect(after).not.toHaveBeenCalled();
});

it('ties agent time discovery and rating signals to explicit scoped setup',async()=>{
  const url='https://study.example/api/mcp/study';
  let allowed=false;
  const seen:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',async(_url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(body.kind==='status')return Response.json({mode:'agent-only',scopes:['review.read','review.write',...(allowed?['study.time']:[])],writable:true});
    seen.push(body);
    return Response.json({outcome:'available'});
  });
  async function rpc(method:string,params:unknown){
    const res=await handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'X'.repeat(43),'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method,params,id:1})}),'https://api.example',url);
    return (await res.json()).result;
  }
  const discover=async()=>Object.fromEntries((await rpc('tools/list',{})).tools.map((tool:{name:string})=>[tool.name,tool]));
  const limited=await discover();
  expect(limited.study_activity).toBeUndefined();
  expect(limited.get_study_time).toBeUndefined();
  expect(limited.answer_rate_and_next.inputSchema.properties.activityRevision).toBeUndefined();
  allowed=true;
  const full=await discover();
  expect(full.study_activity.description).toContain('No heartbeats');
  expect(full.get_study_time.description).toContain('legacy');
  expect(full.answer_rate_and_next.inputSchema.properties.activityRevision).toBeTruthy();
  expect(full.resolve_tutor_rating.inputSchema.properties.activityRevision).toBeTruthy();
  const init=await rpc('initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'test',version:'1'},capabilities:{}});
  expect(init.instructions).toContain('Never report polls');
  expect(init.instructions).toContain('activityRevision');
  const args={operationId:'96b308ca-2d85-4a0b-9445-fd9568525db8',revision:'initial',event:'start',confirmed:true,activity:'review'};
  await rpc('tools/call',{name:'study_activity',arguments:args});
  await rpc('tools/call',{name:'get_study_time',arguments:{}});
  expect(seen).toEqual([{kind:'activity',...args},{kind:'time_summary'}]);
});
