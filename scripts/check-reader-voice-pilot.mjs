#!/usr/bin/env node
// Local cross-check: run with the independent Flask checkout present.
// This compares public metadata, never reads credentials or user data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const read = path => readFileSync(fileURLToPath(new URL('../' + path, import.meta.url)), 'utf8');
const catalog = JSON.parse(read('zerotohero-python-server/reader_voice_catalog.json'));
const selector = [...read('packages/shared/src/language-data.ts')
  .split('export const CONTENT_L2S: readonly string[] = [')[1].split('];')[0]
  .matchAll(/'([^']+)'/g)].map(m=>m[1]);
const preview = JSON.parse(read('packages/shared/src/reader-voice-pilot.ts')
  .split('export const GIGGY_READER_PREVIEWS = ')[1].split(' as const;')[0]);
const spec = read('docs/specs/150-continuous-reading-speech.md');
const live = Object.entries(catalog).filter(([,v])=>v.default);
const empty = Object.entries(catalog).filter(([,v])=>!v.default).map(([c])=>c).sort();
assert.equal(selector.length,110);
assert.equal(Object.keys(catalog).length,94);
assert.equal(live.length,90);
assert.deepEqual(empty,['ca','eu','gl','lv']);
assert.deepEqual(Object.keys(preview).sort(),live.map(([c])=>c).sort());
for (const [c,v] of Object.entries(catalog)) {
  assert(selector.includes(c),c+' is outside the current selector');
  if (!v.default) continue;
  assert(v.provider_codes.length > 0,c+' lacks verified provider code');
  assert.equal(v.default.energy,'medium',c+' is not medium energy');
  assert.equal(preview[c],v.preview,c+' preview differs from backend');
  assert(v.preview.length > 0 && [...v.preview].length <=500,c+' invalid preview');
  const row=spec.split('\n').find(line=>line.startsWith('| `'+c+'` |'));
  assert(row?.includes(v.default.id),c+' default differs from spec');
  assert(row?.includes('Local pilot default')||row?.includes('Owner-auditioned, active pilot'),c+' missing enablement note');
}
console.log('94 mapped selector codes, 90 matching default UUIDs/previews, four system-only languages.');
