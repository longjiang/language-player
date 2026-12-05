/**
 * FSI course length by language — the input to the Learning Path hour model
 * (SPEC-129).
 *
 * Ported from Classic's `static/data/languages/hours.csv.txt` and the FSI
 * category lengths in Red & North (2016): Category I 24–30 weeks, II 36, III
 * 44, IV 88 (Arabic, Japanese, Chinese, Korean). The CSV's `hours` column is
 * `weeks × 35 / 2` — the C1 stage (see `learning-path.ts` for the derivation).
 *
 * Only languages the app supports as an L2 are listed; anything else falls back
 * to FSI Category III (44 weeks), the 2026-12-05 decision recorded in SPEC-129.
 */

/** FSI weeks to ILR S/R-3 (≈ CEFR C1), keyed by the app's L2 code. */
export const FSI_WEEKS_BY_L2: Readonly<Record<string, number>> = {
  af: 24,
  am: 44,
  ar: 88,
  az: 44,
  bg: 44,
  bn: 44,
  bo: 44,
  cs: 44,
  da: 24,
  de: 36,
  el: 44,
  en: 70,
  eo: 24,
  es: 24,
  et: 44,
  fa: 44,
  fi: 44,
  fr: 30,
  fy: 24,
  hak: 88,
  he: 44,
  hi: 44,
  hu: 44,
  hy: 44,
  id: 36,
  is: 44,
  it: 24,
  ja: 88,
  ka: 44,
  kk: 44,
  km: 44,
  ko: 88,
  ku: 44,
  ky: 44,
  lo: 44,
  lt: 44,
  lv: 44,
  mk: 44,
  mn: 44,
  ms: 36,
  my: 44,
  nan: 88,
  nb: 24,
  ne: 44,
  nl: 24,
  no: 24,
  pl: 44,
  prs: 44,
  pt: 24,
  ro: 24,
  ru: 44,
  sco: 24,
  sh: 44,
  si: 44,
  sk: 44,
  sl: 44,
  so: 44,
  sq: 44,
  sv: 24,
  sw: 36,
  ta: 44,
  te: 44,
  tg: 44,
  th: 44,
  tl: 44,
  tr: 44,
  uk: 44,
  ur: 44,
  uz: 44,
  vi: 44,
  yi: 36,
  yue: 88,
  zh: 88,
};

/** FSI Category III — the fallback for languages with no FSI row. */
export const DEFAULT_FSI_WEEKS = 44;

/** Hours per FSI week: 4 class + 3 independent hours a day, 5 days a week. */
export const FSI_HOURS_PER_WEEK = 35;
