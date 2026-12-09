/**
 * Generate the extension's compact Chinese script map (SPEC-135 EXT-11/EXT-31).
 *
 * The web app lazy-loads OpenCC (5.8 MB) as a separate ESM chunk; the extension
 * bundles IIFE content scripts with no code splitting, so it ships a generated
 * character-level table instead (a few tens of KB). Phrase-level normalization
 * is intentionally not included: this is a display conversion of tokenized text,
 * and the web app's script-level presets (`cn` ↔ `t`) are character-driven.
 *
 * Run: node apps/chrome-extension/scripts/generate-chinese-script-map.mjs
 * Output: apps/chrome-extension/src/chinese-script-map.json (committed)
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');

const { Converter } = require(resolve(root, 'node_modules/opencc-js'));
const cn2t = Converter({ from: 'cn', to: 't' });
const t2cn = Converter({ from: 't', to: 'cn' });

const RANGES = [
  [0x3400, 0x4dbf], // CJK Extension A
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0xf900, 0xfaff], // CJK Compatibility Ideographs
];

const toTraditional = {};
const toSimplified = {};
for (const [start, end] of RANGES) {
  for (let cp = start; cp <= end; cp += 1) {
    const ch = String.fromCodePoint(cp);
    const traditional = cn2t(ch);
    if (traditional !== ch) toTraditional[ch] = traditional;
    const simplified = t2cn(ch);
    if (simplified !== ch) toSimplified[ch] = simplified;
  }
}

const payload = {
  generatedBy: 'generate-chinese-script-map.mjs',
  source: 'opencc-js (cn->t / t->cn)',
  cn2t: toTraditional,
  t2cn: toSimplified,
};
const out = resolve(here, '../src/chinese-script-map.json');
writeFileSync(out, `${JSON.stringify(payload)}\n`, 'utf-8');
console.log(
  `wrote ${out}: cn2t=${Object.keys(toTraditional).length} t2cn=${Object.keys(toSimplified).length}`,
);
