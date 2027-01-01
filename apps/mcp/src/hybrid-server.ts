import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {WebSocketServer,WebSocket} from 'ws';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {z} from 'zod/v4';
import {createReviewServer,getDisplaySnapshot,type State,type Store} from './review';
const port=Number(process.env.HYBRID_PORT||8789), origin='http://127.0.0.1:'+port;
const secret=process.env.HYBRID_TOKEN, pair=process.env.HYBRID_PAIR;
if(!secret||secret.length<32||!pair||pair.length<32)throw Error('Local MCP and display secrets required');
const same=(a:string,b:string)=>{const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb)};
const states=new Map<string,{data:State;etag:string}>(),reservations=new Map<string,any>();
let seq=0, active:WebSocket|null=null, media:{type:'show'|'play'|'pause'|'replay';clip:'park'; eventId:number}|null=null;
const snapshot=()=>{const s=states.get('demo');return {type:'snapshot',sequence:seq,review:s?getDisplaySnapshot(s.data):{status:'idle'},media};};
const push=()=>{seq++;if(active?.readyState===WebSocket.OPEN)active.send(JSON.stringify(snapshot()))};
const store:Store={
 async load(lane){const s=states.get(lane);return s?structuredClone(s):null},
 async save(lane,data,etag){const old=states.get(lane);if((old?.etag??null)!==etag)return false;states.set(lane,{data:structuredClone(data),etag:randomBytes(16).toString('hex')});if(lane==='demo')push();return true},
 async reserveRating(lane,session,card,rating){const key=[lane,session,card].join('/');if(!reservations.has(key))reservations.set(key,rating);return reservations.get(key)}
};
const page=readFileSync(process.env.HYBRID_HTML||'apps/mcp/public/hybrid.html');
const server=createServer(async(req,res)=>{
 const send=(status:number,body:string)=>{res.writeHead(status,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end(body)};
 if(req.headers.host!=='127.0.0.1:'+port)return send(403,'Invalid Host');
 if(req.method==='GET'&&req.url==='/display'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src ws://127.0.0.1:"+port+"; frame-src https://www.youtube.com; frame-ancestors 'none'; base-uri 'none'"});return res.end(page)}
 if(req.method!=='POST'||req.url!=='/mcp')return send(404,'Not found');
 if(!same(req.headers.authorization||'','Bearer '+secret))return send(401,'Unauthorized');
 try{
  let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>24576)return send(413,'Too large')}
  const parsed=JSON.parse(body);
  const mcp=createReviewServer(store);
  mcp.registerTool('display_video_example',{description:'Show or control the fixed teaching example in the paired synthetic display only. Never controls other tabs.',inputSchema:{action:z.enum(['show','play','pause','replay'])},annotations:{readOnlyHint:false,destructiveHint:false}},async({action})=>{
   if(active?.readyState!==WebSocket.OPEN)return {isError:true,content:[{type:'text',text:'No paired display'}]};
   if(action!=='show'&&!media)return {isError:true,content:[{type:'text',text:'Show the example first'}]};
   media={type:action,clip:'park',eventId:seq+1};push();return {content:[{type:'text',text:'Display event sent; playback requires browser acceptance.'}],structuredContent:{sent:true,sequence:seq}};
  });
  const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  await mcp.connect(transport);try{await transport.handleRequest(req,res,parsed)}finally{await mcp.close()}
 }catch{if(!res.headersSent)send(400,'Invalid request');else res.end()}
});
const ws=new WebSocketServer({noServer:true,maxPayload:1024});
server.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/events'||req.headers.origin!==origin||req.headers.host!=='127.0.0.1:'+port){socket.destroy();return}
 ws.handleUpgrade(req,socket,head,client=>ws.emit('connection',client))
});
ws.on('connection',(client)=>{
 const timeout=setTimeout(()=>client.close(1008,'Pairing required'),5000);let paired=false;
 client.on('message',raw=>{
  if(paired){client.close(1008,'Display is receive-only');return}
  let message;try{message=JSON.parse(raw.toString())}catch{client.close(1008);return}
  if(message.type!=='pair'||typeof message.code!=='string'||!same(message.code,pair)){client.close(1008,'Invalid pairing');return}
  clearTimeout(timeout);paired=true;if(active&&active!==client)active.close(1000,'Replaced by newly paired display');active=client;client.send(JSON.stringify(snapshot()));
 });
 client.on('close',()=>{clearTimeout(timeout);if(active===client)active=null});
 client.on('error',()=>{});
});
server.listen(port,'127.0.0.1',()=>console.log('Hybrid pilot listening on '+origin+'/display'));
