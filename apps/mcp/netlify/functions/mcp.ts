import {timingSafeEqual} from 'node:crypto';
import {getStore} from '@netlify/blobs';
import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {createReviewServer,type State,type Store} from '../../src/review';
export const config={path:'/mcp'};
function authorized(request:Request):boolean{
 const secret=process.env.MCP_PILOT_TOKEN;
 const header=request.headers.get('authorization')??'';
 if(!secret||secret.length<32||!header.startsWith('Bearer '))return false;
 const a=Buffer.from(header.slice(7)),b=Buffer.from(secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}
export default async(req:Request):Promise<Response>=>{
 if(!authorized(req))return new Response('Unauthorized',{status:401,headers:{'WWW-Authenticate':'Bearer realm="synthetic-pilot"','Cache-Control':'no-store'}});
 if(req.method!=='POST')return new Response('POST required',{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});
 if((req.headers.get('content-length')??'0')==='0'&&req.body===null)return new Response('Missing body',{status:400});
 if(Number(req.headers.get('content-length')??0)>24576)return new Response('Too large',{status:413});
 const body=await req.text();if(Buffer.byteLength(body)>24576)return new Response('Too large',{status:413});
 let parsed:unknown;try{parsed=JSON.parse(body);}catch{return new Response('Invalid JSON',{status:400});}
 const blob=getStore({name:'synthetic-review-v2',consistency:'strong'});
 const store:Store={
  async load(lane){const item=await blob.getWithMetadata(lane,{type:'json'});if(!item)return null;if(!item.etag)throw new Error('Missing storage version');return {data:item.data as State,etag:item.etag};},
  async save(lane,state,etag){const out=await blob.setJSON(lane,state,etag?{onlyIfMatch:etag}:{onlyIfNew:true});return out.modified;},
  async reserveRating(lane,sessionId,cardId,rating){const key=lane+'/'+sessionId+'/'+cardId;await blob.setJSON(key,{rating},{onlyIfNew:true});const value=await blob.get(key,{type:'json',consistency:'strong'});if(!value?.rating)throw new Error('Rating reservation unavailable');return value.rating;}
 };
 const server=createReviewServer(store); const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 try{await server.connect(transport);const response=await transport.handleRequest(new Request(req.url,{method:'POST',headers:req.headers,body}),{parsedBody:parsed});const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store');return new Response(response.body,{status:response.status,headers});}
 catch{return new Response('Synthetic pilot error',{status:500,headers:{'Cache-Control':'no-store'}});}
 finally{await server.close();}
};
