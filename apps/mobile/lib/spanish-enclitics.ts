/**
 * Lightweight offline Spanish enclitic analysis (SPEC-141 Stage 5 amendment).
 *
 * This is a faithful port of the server's verified `spanish_morphology.py`
 * (Stage 2) so the device can decompose attached-pronoun forms without a
 * second table: host attestation comes from the existing offline lemma table
 * (e.g. `unid -> unir`, `haced -> hacer`, `suscribiendo -> suscribir`), and
 * every accepted decomposition must regenerate the original surface exactly.
 *
 * Scope is the same as the server: infinitives, regular gerunds, irregular
 * gerunds in the table below, selected affirmative commands (tú, vos,
 * vosotros, usted/ustedes, the `vamos + nos` contraction) and the reviewed
 * `CONCEDELES` spelling. Other finite forms stay untouched (fail-open).
 *
 * Pure module: no React Native, SQLite or network imports. The caller supplies
 * a synchronous `lookup(surface)` backed by the downloaded lemma table.
 */

export type HostForm =
  | 'infinitive'
  | 'vos'
  | 'gerund'
  | 'vosotros'
  | 'nosotros'
  | 'usted'
  | 'ustedes'
  | 'tú';

export interface SpanishHost {
  lemma: string;
  spelling: string;
  form: HostForm;
  /** Offset from the end of the host to the stressed vowel. */
  stress: number;
  alwaysMark: boolean;
}

export interface SpanishAnalysis {
  host: SpanishHost;
  chain: readonly string[];
}

type Lookup = (surface: string) => readonly string[] | undefined;

const PLAIN: Record<string, string> = {
  á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u',
};
const ACCENT: Record<string, string> = {
  a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú',
};
const DIRECT = ['lo', 'la', 'los', 'las'] as const;
const SINGLE = [...DIRECT, 'le', 'les', 'me', 'te', 'se', 'nos', 'os'];

/** Legal one- and two-pronoun orders, including the dialectal `se me` forms. */
const CHAINS = new Set<string>();
for (const pronoun of SINGLE) CHAINS.add(pronoun);
for (const first of ['me', 'te', 'se', 'nos', 'os']) {
  for (const second of DIRECT) CHAINS.add(`${first} ${second}`);
}
for (const second of ['me', 'te', 'nos', 'os', 'le', 'les']) {
  CHAINS.add(`se ${second}`);
}

const SUFFIXES: Array<{ suffix: string; chain: readonly string[] }> = Array.from(CHAINS)
  .map((chain) => {
    const parts = chain.split(' ');
    return { suffix: parts.join(''), chain: parts };
  })
  .sort((a, b) =>
    b.suffix.length - a.suffix.length || (a.suffix < b.suffix ? -1 : a.suffix > b.suffix ? 1 : 0));

// Affirmative tú commands override regular forms, even when a regular-looking
// alternative exists as an indicative (e.g. dice, viene). Vos is separate.
const TU: Record<string, string> = {
  decir: 'di', hacer: 'haz', ir: 've', poner: 'pon', salir: 'sal',
  ser: 'sé', tener: 'ten', venir: 'ven',
};
const VOS: Record<string, string> = {
  decir: 'decí', hacer: 'hacé', poner: 'poné', salir: 'salí',
  tener: 'tené', venir: 'vení', andar: 'andá', dar: 'da', ver: 've',
};
const GERUND: Record<string, string> = {
  ir: 'yendo', decir: 'diciendo', venir: 'viniendo', poder: 'pudiendo',
  dormir: 'durmiendo', morir: 'muriendo', pedir: 'pidiendo',
  leer: 'leyendo', traer: 'trayendo', oír: 'oyendo', ver: 'viendo',
};

/** NFC + lowercase key. Casefold differences outside Spanish (ß, İ) cannot match. */
export function spanishKey(text: string): string {
  return text.normalize('NFC').toLowerCase();
}

function translatePlain(text: string): string {
  let out = '';
  for (const char of text) out += PLAIN[char] ?? char;
  return out;
}

export function generateSpanishEnclitic(host: SpanishHost, chain: readonly string[]): string | null {
  if (!CHAINS.has(chain.join(' ')) || chain.length === 0) return null;
  let stem = translatePlain(host.spelling);
  const stress = stem.length + host.stress;
  const first = chain[0];
  if (host.form === 'nosotros' && (first === 'nos' || first === 'se')) {
    stem = stem.slice(0, -1);
  }
  if (host.form === 'vosotros' && first === 'os' && host.lemma !== 'ir') {
    stem = stem.slice(0, -1);
  }
  if (
    ((host.form === 'tú' || host.form === 'vos') && first === 'os') ||
    (host.form === 'vosotros' && first === 'te') ||
    (host.form === 'nosotros' && first === 'me')
  ) {
    return null;
  }
  const hiatus = host.form === 'vosotros' && first === 'os' && stem.endsWith('i');
  if (host.alwaysMark || hiatus || chain.length === 2) {
    if (stress < 0 || stress >= stem.length) return null;
    const vowel = ACCENT[stem[stress]];
    if (!vowel) return null;
    stem = stem.slice(0, stress) + vowel + stem.slice(stress + 1);
  }
  return stem + chain.join('');
}

function* splits(word: string): Generator<{ stem: string; chain: readonly string[] }> {
  for (const { suffix, chain } of SUFFIXES) {
    if (word.endsWith(suffix) && word.length > suffix.length) {
      const stem = translatePlain(word.slice(0, -suffix.length));
      yield { stem, chain };
      const first = chain[0];
      if ((first === 'nos' || first === 'se') && stem.endsWith('mo')) {
        yield { stem: stem + 's', chain };
      }
      if (first === 'os' && (stem.endsWith('a') || stem.endsWith('e') || stem.endsWith('i'))) {
        yield { stem: stem + 'd', chain };
      }
    }
  }
}

function* probes(stem: string): Generator<string> {
  yield stem;
  if (stem.endsWith('ar') || stem.endsWith('er') || stem.endsWith('ir')) {
    yield stem.slice(0, -1) + 'd';
    if (stem.endsWith('ir')) yield stem.slice(0, -2) + 'íd';
  }
  if (stem.endsWith('a') || stem.endsWith('e') || stem.endsWith('i')) yield stem + 'd';
  if (stem === 'se') yield 'sé';
  if (stem === 'de') yield 'dé';
}

/** Surfaces the caller must look up (the word itself plus host probes). */
export function spanishDiscoveryKeys(words: readonly string[]): string[] {
  const keys = new Set<string>(words);
  for (const word of Array.from(keys)) {
    for (const { stem } of splits(spanishKey(word))) {
      for (const probe of probes(stem)) keys.add(probe);
    }
  }
  return Array.from(keys);
}

function* hosts(stem: string, lookup: Lookup): Generator<SpanishHost> {
  for (const probe of probes(stem)) {
    const lemmas = lookup(probe);
    if (!lemmas) continue;
    for (const raw of lemmas) {
      const lemma = raw.toLowerCase();
      if (!(lemma.endsWith('ar') || lemma.endsWith('er') || lemma.endsWith('ir') || lemma.endsWith('ír'))) {
        continue;
      }
      const root = lemma.slice(0, -2);
      const ar = lemma.endsWith('ar');
      if (probe === lemma.slice(0, -1) + 'd' && stem === translatePlain(lemma)) {
        yield { lemma, spelling: lemma, form: 'infinitive', stress: -2, alwaysMark: lemma.endsWith('ír') };
      }
      if (probe === stem + 'd' && lemma.slice(0, -1) === stem) {
        const vos = VOS[lemma] ?? root + (ar ? 'á' : lemma.endsWith('er') ? 'é' : 'í');
        if (translatePlain(vos) === stem && lemma !== 'ser' && lemma !== 'ir') {
          yield { lemma, spelling: vos, form: 'vos', stress: -1, alwaysMark: false };
        }
      }
      if (translatePlain(probe) !== stem) continue;
      const gerund = GERUND[lemma] ?? root + (ar ? 'ando' : 'iendo');
      if (stem === gerund) {
        yield { lemma, spelling: stem, form: 'gerund', stress: -4, alwaysMark: true };
      }
      if (stem === lemma.slice(0, -1) + 'd') {
        yield { lemma, spelling: stem, form: 'vosotros', stress: -2, alwaysMark: false };
      }
      if (lemma === 'ir' && (stem === 'vamos' || stem === 'vayamos')) {
        yield { lemma, spelling: stem, form: 'nosotros', stress: -4, alwaysMark: true };
      }
      if (lemma === 'decir' && (stem === 'diga' || stem === 'digan')) {
        yield {
          lemma, spelling: stem, form: stem === 'diga' ? 'usted' : 'ustedes',
          stress: 1 - stem.length, alwaysMark: true,
        };
      }
      if (probe === 'dé' && lemma === 'dar') {
        yield { lemma, spelling: probe, form: 'usted', stress: -1, alwaysMark: false };
      }
      if (probe === (TU[lemma] ?? root + (ar ? 'a' : 'e'))) {
        if (lemma in TU || stem === 'da' || stem === 've') {
          let vowel = -1;
          for (let index = 0; index < stem.length; index++) {
            if (stem[index] in ACCENT) vowel = index;
          }
          if (vowel >= 0) {
            yield { lemma, spelling: probe, form: 'tú', stress: vowel - stem.length, alwaysMark: false };
          }
        } else {
          // Restrict productive commands to unambiguous simple nuclei.
          const vowels: number[] = [];
          for (let index = 0; index < root.length; index++) {
            if (root[index] in ACCENT) vowels.push(index);
          }
          if (vowels.length > 0 && !(root[root.length - 1] in ACCENT)) {
            const index = vowels[vowels.length - 1];
            if (index === 0 || !(root[index - 1] in ACCENT)) {
              yield { lemma, spelling: probe, form: 'tú', stress: index - stem.length, alwaysMark: true };
            }
          }
        }
      }
    }
  }
}

export function decomposeSpanishEnclitic(surface: string, lookup: Lookup): SpanishAnalysis[] {
  let word = spanishKey(surface);
  if (word === 'concedeles') word = 'concédeles'; // reviewed SPEC-139 spelling
  const seen = new Set<string>();
  const analyses: SpanishAnalysis[] = [];
  for (const { stem, chain } of splits(word)) {
    for (const host of hosts(stem, lookup)) {
      if (generateSpanishEnclitic(host, chain) !== word) continue;
      const id = `${host.lemma}|${host.spelling}|${host.form}|${chain.join(' ')}`;
      if (seen.has(id)) continue;
      seen.add(id);
      analyses.push({ host, chain });
    }
  }
  return analyses;
}

/**
 * Base verb lemmas for an attached-pronoun token, in discovery order.
 * Empty when the surface has no attested decomposition (the caller keeps the
 * existing table miss / surface behaviour).
 *
 * The TSV lemma column does not contain pronominal heads (`unirse`), and the
 * device does not load a second head index, so no pronominal head is invented:
 * support for it is unknown offline and the base verb is returned instead.
 */
export function resolveSpanishEnclitic(surface: string, lookup: Lookup): string[] {
  const lemmas: string[] = [];
  for (const analysis of decomposeSpanishEnclitic(surface, lookup)) {
    if (!lemmas.includes(analysis.host.lemma)) lemmas.push(analysis.host.lemma);
  }
  return lemmas;
}
