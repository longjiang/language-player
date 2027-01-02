// Synthetic HTTP acceptance only. No upstream URLs or real account login.
// Run separately from review-web.mjs and use a fresh browser profile.
import { createServer } from 'node:http';
import { randomUUID, randomBytes, createHash, createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
const origin = 'http://127.0.0.1:3002', addr = '127.0.0.1:8798';
const email = 'mcp-fixture@invalid.example';
const hosted = process.argv.includes('--public');
const id = hosted ? process.env.LP_MCP_FIXTURE_ID : randomUUID();
if (hosted && (!id || !process.env.LP_MCP_FIXTURE_SECRET)) throw Error('Disposable relay signer required');
const now = Date.now(), before = now-86400000;
const base = {v:2,state:2,due:now-10000,stability:2,difficulty:5,elapsed_days:1,scheduled_days:2,
  learning_steps:0,reps:2,lapses:0,last_review:before,lastReview:before,createdAt:before-86400000,
  ease:2.5,interval:2,repetitions:2,nextReview:now-10000};
const zh = process.env.LP_MCP_FIXTURE_LANGUAGE === 'zh';
const language = zh ? 'zh' : 'es';
const items = zh ? [
  ['fixture-zh-mother','妈','mother','这是我妈。','mā'],
  ['fixture-zh-hemp','麻','hemp','这里种麻。','má'],
  ['fixture-zh-horse','马','horse','那是马。','mǎ'],
  ['fixture-zh-scold','骂','scold','不要骂人。','mà'],
] : [['fixture-es-compass','brújula','compass','Usamos una brújula.'],['fixture-es-footprint','huella','footprint','Encontramos una huella.'],
  ['fixture-es-map','mapa','map','Miro el mapa.'],['fixture-es-bag','cantar','sing','Me gusta cantar.']];
const translations=zh ? ['This is my mom.','Hemp grows here.','That is a horse.','Do not scold anyone.'] : ['We use a compass.','We found a footprint.','I look at the map.','I like to sing.'];
const explanations=['Usamos is first-person plural.','Encontramos can express a completed action here.','Miro is first-person singular.','Cantar is an infinitive.'];
const cards = Object.fromEntries(items.map(([key])=>[key,{...base}]));
const stamps = Object.fromEntries(items.map(([key])=>[key,0]));
const hash = x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const revision=key=>hash([cards[key],stamps[key]]);
const receipts=new Map();
const words = items.map(([key,head,definition,text,pronunciation])=>({id:key,forms:[head],date:before,
  context:{form:head,text,translation:translations[items.findIndex(item=>item[0]===key)],textTitle:'Synthetic QA booklet'},
  entrySnapshot:{l1:'en',entry:{id:key,head,pronunciation,kind:'dictionary',dictionary:{id:'fixture',name:'Synthetic',version:'1'},
    match_type:'exact',definitions:[definition],levels:[]}}}));
const dictionary=words.map(({entrySnapshot:{entry}})=>({...entry,
  part_of_speech:entry.head==='cantar'?'verb':'noun',
  levels:[{scale:'CEFR',value:'B1',numeric:4}],levelBasis:'curriculum',
  classifier:entry.head==='brújula'?[{kind:'gender',value:'f'}]:[],
}));
dictionary.push({...dictionary[0],id:'fixture-alt',definitions:['guide']});
const lookup=text=>dictionary.filter(e=>e.head===text);
const tokens=text=>text.split(/(\s+|[.])/).filter(Boolean).map(text=>({text,lemmas:/\p{L}/u.test(text)?[{lemma:text.toLowerCase()}]:[]}));
const tokenBody = ['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:id,email,aud:'authenticated',exp:Math.floor(now/1000)+3600})).toString('base64url')].join('.');
const token = tokenBody+'.'+(hosted?createHmac('sha256',process.env.LP_MCP_FIXTURE_SECRET).update(tokenBody).digest('base64url'):randomBytes(32).toString('base64url'));
const fixture = createServer(async(req,res)=>{
  const respond=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
  if(req.headers.host!==addr || (req.headers.origin&&req.headers.origin!==origin))return respond(403,{error:'fixture host'});
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, Accept, X-LP-Review-Session, X-LP-Surface');
  res.setHeader('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS');
  res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS')return respond(204,{});
  const path=new URL(req.url,'http://'+addr).pathname;
  let body; if(req.method==='POST'){
    try{const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)return respond(413,{});chunks.push(chunk);}body=JSON.parse(Buffer.concat(chunks).toString());}
    catch{return respond(400,{});}
  }
  if(hosted && path.startsWith('/mcp/review/')){
    const headers={'Content-Type':'application/json'};
    if(req.headers.authorization) headers.Authorization=req.headers.authorization;
    if(req.headers['x-lp-mcp-capability']) headers['X-LP-MCP-Capability']=req.headers['x-lp-mcp-capability'];
    const downstream=await fetch('http://127.0.0.1:8799'+path,{method:req.method,headers,...(req.method==='POST'?{body:JSON.stringify(body)}:{})});
    return respond(downstream.status,await downstream.json());
  }
  if(path==='/auth/login'&&req.method==='POST'&&!req.headers.origin){
    if(body.email!==email||body.password!=='synthetic-only')return respond(403,{error:'fixture login only'});
    return respond(200,{user:{id,email,firstName:'Synthetic'},token});
  }
  if(path==='/dictionary/lookup-batch')return respond(200,{results:Object.fromEntries(body.words.map(({text})=>[text,lookup(text)]))});
  if(path==='/dictionary/lookup')return respond(200,{results:lookup(body.text??body.word)});
  if(path==='/lemmatize-normalized')return respond(200,{tokens:tokens(body.text??'')});
  if(path==='/lemmatize-normalized/batch')return respond(200,{results:body.texts.map(tokens)});
  if(path==='/inflect-pattern')return respond(200,[{table:'head',field:'infinitive',form:'cantar'},{table:'Indicativo',field:'yo',form:'canto'}]);
  if(path==='/sketch-engine/corpora')return respond(200,{corpora:[]});
  if(path.startsWith('/sketch-engine/'))return respond(200,{word:'brújula',corpname:'fixture',from:'cache',
    examples:[{l2:'Mi brújula.',l1:'My compass.',ref:'QA'}],related:[{word:'norte',score:1,freq:5}],
    gramrels:[{name:'modifier',description:'QA',words:[{word:'nueva',cm:'brújula nueva',score:2,count:5}]}]});
  if(path==='/subs-search')return respond(200,[{id:1,youtube_id:'fixture0001',title:'Synthetic compass',category:10,duration:90,
    subs_l2:'starttime,line,duration\n2.125,Mi brújula,1.25\n3.375,Fin,2'}]);
  if(req.headers.authorization!=='Bearer '+token)return respond(401,{error:'fixture token required'});
  if(req.method==='GET'){
    if(path.startsWith('/srs/review-detail/'+language+'/')){
      const key=decodeURIComponent(path.split('/').at(-1)),index=items.findIndex(item=>item[0]===key);
      if(index<0)return respond(404,{});
      const history=[{at:base.createdAt,kind:'rate',rating:'good'},{at:before,kind:'rate',rating:'hard'}];
      for(const receipt of receipts.values())if(receipt.wordId===key)history.push({
        at:receipt.at,kind:receipt.kind,rating:receipt.kind==='rate'?receipt.state.rating:null,
        ratingId:receipt.ratingId,voidedRatingId:receipt.voidedRatingId,
      });
      return respond(200,{history,translation:translations[index],explanation:zh?undefined:explanations[index]});
    }
    if(path==='/saved-words')return respond(200,{words:{[language]:words}});
    if(path==='/srs')return respond(200,{cards:{[language]:cards}});
    if(path==='/progress')return respond(200,{progress:{[language]:{level:3,time:0}}});
    if(path==='/user-subscription')return respond(200,{subscription:null});
    if(path==='/user-settings')return respond(200,{settings_v2:null,settings_classic:null});
    if(path.startsWith('/srs/review-card/'+language+'/')){
      const key=decodeURIComponent(path.split('/').at(-1));return cards[key]?respond(200,{state:cards[key],revision:revision(key)}):respond(409,{error:'missing'});
    }
    if(path.startsWith('/srs/review-operations/')){
      const r=receipts.get(path.split('/').at(-1));return r?respond(200,r):respond(409,{error:'unknown'});
    }
  }
  if(req.method==='POST'&&path==='/srs/review-operations'){
    const op=body,key=op.wordId,old=receipts.get(op.operationId),digest=hash(op);
    if(old)return old.requestDigest===digest?respond(200,old):respond(409,{error:'reused'});
    if(op.l2!==language||!cards[key]||op.expectedRevision!==revision(key))return respond(409,{error:'stale'});
    const previousState=cards[key];let ratingId=null,voidedRatingId=null,state;
    if(op.kind==='rate'&&['again','hard','good','easy'].includes(op.rating)&&op.state?.reps===previousState.reps+1){
      ratingId='mcp:'+op.operationId;state={...op.state,rating:op.rating,ratingId};
    }else if(op.kind==='undo'){
      const rated=receipts.get(op.ratingOperationId);
      if(!rated||rated.wordId!==key||rated.revision!==op.expectedRevision)return respond(409,{error:'stale undo'});
      voidedRatingId=rated.ratingId;state=rated.previousState;
    }else return respond(400,{error:'invalid'});
    cards[key]=state;stamps[key]++;
    const receipt={at:Date.now(),operationId:op.operationId,requestDigest:digest,kind:op.kind,l2:language,wordId:key,
      revision:revision(key),state,previousState,ratingId,voidedRatingId};
    receipts.set(op.operationId,receipt);return respond(200,receipt);
  }
  return respond(404,{error:'not in fixture'});
});
fixture.listen(8798,'127.0.0.1',()=>{
  if(process.argv.includes('--api-only')){process.stdout.write('fixture ready');return;}
  const child=spawn(process.execPath,[resolve('node_modules/next/dist/bin/next'),'dev','--webpack','--hostname','127.0.0.1','--port','3002'],
    {cwd:'apps/web',stdio:'inherit',env:{...process.env,AUTH_URL:origin,AUTH_SECRET:randomBytes(32).toString('base64url'),
      NEXT_PUBLIC_API_URL:'http://'+addr,NEXT_PUBLIC_MCP_REVIEW:hosted?'0':'1',NEXT_PUBLIC_MCP_REVIEW_WRITE_FIXTURE:hosted?'0':'1',NEXT_PUBLIC_MCP_REVIEW_PUBLIC:hosted?'1':'0',LP_MCP_REVIEW_PUBLIC:hosted?'1':'0',NEXT_TELEMETRY_DISABLED:'1',BUILD_CHECK:'1',NEXT_PUBLIC_LOG_LEVEL:'0'}});
  child.on('exit',()=>fixture.close());
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
});
