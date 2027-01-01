// Node 22 development entry for mixed CommonJS/ESM workspace TypeScript.
import {build} from 'esbuild';
import {randomUUID} from 'node:crypto';
import {unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const file=process.argv.splice(2,1)[0];
if(!/^[a-z-]+(\.test)?$/.test(file))throw Error('Expected local entry name');
const outfile=resolve('apps/mcp/node_modules/'+randomUUID()+'.mjs');
await build({entryPoints:['apps/mcp/src/'+file+'.ts'],outfile,platform:'node',bundle:true,format:'esm',alias:{'@langplayer/shared':resolve('packages/shared/src/index.ts')},external:['@modelcontextprotocol/sdk/*','ws','zod/*'],banner:{js:'import {createRequire} from "node:module";const require=createRequire(import.meta.url);'}});
try{await import(pathToFileURL(outfile).href)}finally{await unlink(outfile)}
