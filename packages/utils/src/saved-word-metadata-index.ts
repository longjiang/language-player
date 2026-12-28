import { baseCode } from './language';
import { SAVED_WORD_METADATA_BATCH, formatLevel, type SavedWordFilterMetadata } from '@langplayer/shared';
import type { SavedWordFilterCandidate } from './saved-word-filter-metadata';

export type SavedWordMetadataMap = Record<string, SavedWordFilterMetadata | null>;
export interface SavedWordMetadataScope { owner: string; l2: string; version: string }
export interface SavedWordMetadataStore {
  read(scope: SavedWordMetadataScope): Promise<Record<string,SavedWordFilterMetadata>>;
  write(scope: SavedWordMetadataScope, values: Record<string,SavedWordFilterMetadata>, rosterIds: readonly string[]): Promise<void>;
  clear(): Promise<void>;
}
export interface SavedWordMetadataVersion {
  key: string; durable: boolean; batchSize: number; remoteVersion?: string;
  offlineVersion?: string; fallback?: boolean;
}
export class SavedWordMetadataVersionChanged extends Error { constructor() {super('Metadata version changed');} }

/** Validate and compact the data before it becomes a durable local projection. */
export function compactSavedWordMetadata(raw: unknown): SavedWordFilterMetadata | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as SavedWordFilterMetadata;
  if (value.posAvailable !== undefined && typeof value.posAvailable !== 'boolean' ||
      value.levelAvailable !== undefined && typeof value.levelAvailable !== 'boolean' ||
      value.part_of_speech != null && (typeof value.part_of_speech !== 'string' || value.part_of_speech.length > 128) ||
      value.levels != null && (!Array.isArray(value.levels) || value.levels.length > 32)) return null;
  const levels = value.levels?.flatMap(l => {
    if (!l || typeof l.scale !== 'string' || l.scale.length > 64 || !['string','number'].includes(typeof l.value)) return [];
    const numeric = formatLevel(l).numeric;
    return numeric !== undefined && numeric >= 1 && numeric <= 7
      ? [{scale:l.scale,value:l.value,numeric,basis:l.basis,source:l.source}] : [];
  });
  return {
    posAvailable: value.posAvailable !== false, levelAvailable: value.levelAvailable !== false,
    part_of_speech: value.posAvailable === false ? null : value.part_of_speech ?? null,
    levels: value.levelAvailable === false ? null : levels ?? null,
  };
}
const versionCache = new Map<string,{version:string|null,until:number}>();
export async function fetchSavedWordMetadataVersion(l2:string, apiUrl:string, signal:AbortSignal, fetchImpl:typeof fetch=fetch, force=false):Promise<string|null> {
  const key=apiUrl+':'+baseCode(l2);
  const cached=versionCache.get(key);
  if (!force && cached && cached.until>Date.now()) return cached.version;
  const response=await fetchImpl(`${apiUrl.replace(/\/$/,'')}/dictionary/saved-word-metadata-version?l2=${encodeURIComponent(baseCode(l2))}`,{signal});
  if ([404,405].includes(response.status)) {versionCache.set(key,{version:null,until:Date.now()+60_000});return null;}
  if (!response.ok) throw new Error('Saved-word metadata version unavailable');
  const data=await response.json();
  if (typeof data?.version!=='string' || !data.version || data.version.length>512) throw new Error('Invalid metadata version');
  if (!signal.aborted) versionCache.set(key,{version:data.version,until:Date.now()+60_000});
  return data.version;
}
export async function fetchExactSavedWordMetadata(candidates:readonly SavedWordFilterCandidate[],l2:string,apiUrl:string,version:string,signal:AbortSignal,fetchImpl:typeof fetch=fetch):Promise<SavedWordMetadataMap> {
  if(candidates.length>SAVED_WORD_METADATA_BATCH) throw new Error('Metadata batch too large');
  if(!candidates.length)return {};
  const response=await fetchImpl(`${apiUrl.replace(/\/$/,'')}/dictionary/saved-word-metadata`,{
    method:'POST',headers:{'Content-Type':'application/json'},signal,
    body:JSON.stringify({l2:baseCode(l2),version,candidates:candidates.map(c=>({id:c.id,forms:[...new Set(c.forms.map(f=>f.trim()).filter(Boolean))].slice(0,2)}))}),
  });
  if(!response.ok)throw new Error('Saved-word metadata batch '+response.status);
  const body=await response.json();
  if(body?.version!==version){versionCache.delete(apiUrl+':'+baseCode(l2));throw new SavedWordMetadataVersionChanged();}
  const values:SavedWordMetadataMap=Object.create(null);
  if(!body.results||typeof body.results!=='object'||Array.isArray(body.results))throw new Error('Invalid metadata response');
  for(const c of candidates){
    if(!Object.prototype.hasOwnProperty.call(body.results,c.id))throw new Error('Incomplete metadata batch');
    const raw=body.results[c.id];
    if(raw===null)values[c.id]=null;
    else {const compact=compactSavedWordMetadata(raw);if(!compact)throw new Error('Invalid metadata item');values[c.id]=compact;}
  }
  return values;
}
