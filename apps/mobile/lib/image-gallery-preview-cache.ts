/** SPEC-090: exact cloud image bytes are a preview, not a gallery download. */
import * as FS from 'expo-file-system/legacy';
import { IMAGE_SYNC_MAX_BYTES } from '@langplayer/shared';
import { createPrivatePreviewCache, isPreviewOwner } from './private-preview-cache';
import { freshGalleryImageUrl } from './shelf-sync';
import { PYTHON_API_URL } from './api-url';
import { sha256Hex } from './sha256';
import { File } from 'expo-file-system';

const HASH=/^[a-f0-9]{64}$/;
const MIME=['image/jpeg','image/png','image/webp'];
function validMagic(bytes: Uint8Array, mime: string) {
  if (mime==='image/jpeg') return bytes.length>=5 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255
    && bytes[bytes.length-2]===255 && bytes[bytes.length-1]===217;
  if (mime==='image/png') return bytes.length>=8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  return mime==='image/webp' && bytes.length>=12 && [82,73,70,70].every((v,i)=>bytes[i]===v)
    && [87,69,66,80].every((v,i)=>bytes[i+8]===v);
}
const cache=createPrivatePreviewCache({
  directory:'gallery-image-previews-v1',suffix:'.img',maxEntries:64,maxBytes:32*1024*1024,
  maxEntryBytes:IMAGE_SYNC_MAX_BYTES,mimeTypes:MIME,validId:id=>HASH.test(id),
  sign:freshGalleryImageUrl,
  validUrl:url=>url.origin===new URL(PYTHON_API_URL).origin
    && /^\/files\/[A-Za-z0-9_-]{8,64}$/.test(url.pathname) && url.searchParams.get('kind')==='image',
  validBytes:async(bytes,mime,sha)=>validMagic(bytes,mime)&&await sha256Hex(bytes)===sha,
});
export const getGalleryPreview=cache.get;
export const discardGalleryPreview=cache.discard;
export const revokeGalleryPreview=cache.revoke;
export const pruneGalleryPreviews=cache.prune;
export const clearGalleryPreviews=cache.clear;

/** Explicit open only: promote a verified preview copy to the normal gallery
 * target. The caller still creates the gallery entry and applies OCR rules. */
export async function copyGalleryPreviewForOpen(owner:string,sha:string,target:string):Promise<boolean> {
  const current=cache.lease(owner,sha);
  const uri=await getGalleryPreview(owner,sha,false);
  if(!uri||!current()||!await isPreviewOwner(owner))return false;
  const partial=target+'.preview.part';
  try {
    const dir=target.slice(0,target.lastIndexOf('/'));
    if(!(await FS.getInfoAsync(dir)).exists)await FS.makeDirectoryAsync(dir,{intermediates:true});
    await FS.deleteAsync(partial,{idempotent:true}).catch(()=>{});
    await FS.copyAsync({from:uri,to:partial});
    if(!current()||!await isPreviewOwner(owner))return false;
    if(await sha256Hex(new Uint8Array(await new File(partial).arrayBuffer()))!==sha){await discardGalleryPreview(owner,sha);return false;}
    if(!current()||!await isPreviewOwner(owner))return false;
    await FS.deleteAsync(target,{idempotent:true}).catch(()=>{});
    await FS.moveAsync({from:partial,to:target});
    if(!current()||!await isPreviewOwner(owner)){await FS.deleteAsync(target,{idempotent:true}).catch(()=>{});return false;}
    return true;
  }catch{return false;}
  finally{await FS.deleteAsync(partial,{idempotent:true}).catch(()=>{});}
}
