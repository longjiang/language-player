#!/usr/bin/env node
// SPEC-161: prepare an explicitly authorized isolated native build checkout.
// Expo 57's deep merge does not null-out a module's own RN config, so use its
// supported package manifest autolinking exclusions. Never commit the prepared
// (SDK-linked) package manifest. An unprepared/mismatched build fails closed.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = resolve(root, 'apps/mobile/package.json');
const require = createRequire(import.meta.url);
const { resolveNativeAnalytics, FIREBASE_MODULES } = require('../apps/mobile/native-analytics-config');
const args = process.argv.slice(2);
const enabling = args.includes('--enable');
const restoring = args.includes('--restore');
if (enabling === restoring || args.some(arg => !['--enable', '--restore', '--isolated-checkout'].includes(arg))) {
  throw new Error('Usage: --enable --isolated-checkout (explicit native build opt-in), or --restore');
}
if (enabling) {
  if (!args.includes('--isolated-checkout') || process.env.LP_NATIVE_ANALYTICS !== '1') {
    throw new Error('SPEC-161: use a dedicated build checkout and LP_NATIVE_ANALYTICS=1');
  }
  // Validate actual platform configs first. No values/keys are printed.
  resolveNativeAnalytics(process.env, false);
}
const manifest = JSON.parse(readFileSync(file, 'utf8'));
const excl = manifest.expo?.autolinking?.exclude;
if (!Array.isArray(excl)) throw new Error('SPEC-161: missing default autolinking exclusion list');
const next = excl.filter(x => !FIREBASE_MODULES.includes(x));
if (restoring) next.push(...FIREBASE_MODULES);
manifest.expo.autolinking.exclude = next;
writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
console.log(enabling
  ? 'SPEC-161: isolated native build prepared (App + Analytics); restore manifest after build; do not commit.'
  : 'SPEC-161: restored ordinary-build exclusion of Firebase modules.');
