# SPEC-131 — Phonetic Transcription Rendering

## Metadata

- **Spec ID**: SPEC-131
- **Feature**: Phonetic readings (IPA, pinyin, jyutping, romaji, kana) render with a typeface that can position their combining marks, tone letters and modifier symbols — on web, the Chrome extension and mobile
- **Status**: complete (2026-12-06) — web and extension verified in a browser; mobile implemented and typechecked, not yet run on a device
- **Created**: 2026-12-06
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Governing decisions**: [ADR-0059](../adr/0059-phonetic-transcription-typeface.md) (vendor an IPA typeface), [SPEC-080](080-web-lang-attribute-glyph-rendering.md) Rule 10 (phonetic spans are L2 content and carry `lang` + `dir`), [ARCH-007](../arch/007-nextjs-dictionary-architecture.md) § Pronunciation Display (how the reading is produced)
- **Files**: see [§ Files](#files)

## Overview

Every dictionary surface prints a bracketed phonetic reading from one shared
helper — `formatPronunciation(entry, l2Code)` in
`packages/utils/src/pronunciation.ts` — so web, mobile and the extension agree
on *what* the reading says. This spec is about *how it is typeset*.

A reading is IPA for most languages, and IPA is built on combining marks: the
French nasals are a base letter plus `U+0303 COMBINING TILDE`, with **no
precomposed codepoint** for `ɑ̃`, `ɔ̃` or `œ̃`. A mark lands over its base only
if the font has a `GPOS` mark-to-base anchor for that pair. Without one the
browser draws the mark at its own advance, i.e. after the vowel — the defect
this spec closes. The same face must also carry the symbols that are not
marks at all: tone letters `˥ ˦ ˧ ˨ ˩`, the Japanese downstep `ꜜ` (U+A71C),
unreleased `̚` (U+031A), syllabic `̩` (U+0329).

## What the data actually contains

Readings come from the dictionary and are never rewritten in the client.
Measured against the live API (2026-12-06):

| L2 | Reading | Notable codepoints |
|---|---|---|
| fr | `kɔ.lɔ̃b` (colombe) | `U+0254` + `U+0303` |
| fr | `fʁwas.mɑ̃, fʁwɑs.mɑ̃` (froissement) | `U+0251` + `U+0303` |
| th | `sa˨˩.wat̚˨˩.diː˧` (สวัสดี, `phonetic_detail.ipa`) | `U+02E8`, `U+031A` |
| vi | `sin˧˧ t͡ɕaːw˨˩` (xin chào) | `U+02E7`, `U+0361` |
| ja | `[のこりꜜ, nokorí]③` | kana + `U+A71C` |
| zh | `[nǐ hǎo]` | precomposed pinyin tone marks |

Consequences that constrain the design:

- **No normalization can help.** `ɔ̃` and `œ̃` have no precomposed form, and
  substituting `õ`/`œ` would change the transcription.
- **The reading is a different script from the L2 orthography.** French IPA is
  Latin but not French text; Japanese readings mix kana with Latin romaji.

## Rules

### R1 — The reading is L2 content (tagging)

Every element that renders a reading carries `lang={glyphLang}` and
`dir="ltr"`. This is SPEC-080 Rule 10, already shipped; it is a precondition
here, not a substitute. Untagged, the span inherits the **L1 UI family** and
misplaces marks under any CJK interface.

### R2 — Phonetic text is typeset with the phonetic face

Phonetic text never inherits a body/UI family. It uses the `--lp-font-ipa`
token (ADR-0059: the `LP Phonetic` subset), selected with a `font-ipa` class.
Ordinary L2 text keeps Inter; the phonetic face is not a UI face.

### R3 — The stack choice is script-aware, decided by one pure helper

A reading is only typeset with the IPA face when it is actually Latin/IPA.
Kana readings keep their Japanese stack, because a Latin literacy face has no
kana and mixing two faces inside one word is worse than either.

- `isLatinPhonetic(text)` in `packages/utils/src/phonetic-script.ts` returns
  `false` when the string contains a strong character outside Latin/IPA
  (kana, Han, Hangul, Arabic, Hebrew, Cyrillic, Greek, Thai, Devanagari …).
- Latin/IPA reading → `font-ipa` → `--lp-font-ipa`.
- Non-Latin reading → `font-ipa-tail` → the L2 script stack with
  `--lp-font-ipa` **appended**, so symbols the script face lacks still resolve
  (Hiragino Sans has no `ꜜ`).

The helper is the only place this decision is made; no component re-derives it.

**On mobile there is no font stack to build.** React Native takes one
`fontFamily`, so `font-ipa` sets the phonetic face on the reading and lets the
platform fall back per glyph — the same two-tier intent reached the other way
round: kana still comes from a CJK face, and `ꜜ` now comes from the phonetic
one instead of from whatever the system picked. Measured on macOS, the system
font has no anchor at all for `ɑ̃`, `ɔ̃`, `œ̃`, `ɛ̃` and no `ꜜ`/`˨`, so mobile
had the defect too — it was never only a web problem.

### R4 — Never rewrite the data

No precomposition, substitution, insertion of dotted circles or mark reordering.
Transcriptions are quoted data; only the font changes.

### R5 — One face per client, generated and reproducible

- Web: `apps/web/src/app/fonts/LPPhonetic-Regular.woff2` via `next/font/local`
  (variable `--font-ipa-face`, `display: swap`).
- Extension: `apps/chrome-extension/fonts/LPPhonetic-Regular.woff2` via
  `@font-face` in the extension CSS.
- Mobile: `apps/mobile/assets/fonts/LPPhonetic-Regular.ttf` via `expo-font`,
  registered next to the Inter faces.
- All three are emitted by `python3.10 scripts/subset-ipa-font.py`;
  `--check` proves the committed bytes came from the script. License:
  `OFL_LPPhonetic.txt` beside each asset (OFL §3 rename, §5 notices).

### R6 — The acceptance matrix is the definition of done

A reading is correct when every pair below is drawn with the mark *centred
over* its base, and no glyph falls back to another family.

| Case | String | Pairs under test |
|---|---|---|
| French ɔ̃ | `kɔ.lɔ̃b` | `U+0254` + `U+0303` |
| French œ̃ | `bʁœ̃` | `U+0153` + `U+0303` |
| French ɑ̃ | `fʁwas.mɑ̃` | `U+0251` + `U+0303` |
| French ɛ̃ | `ɛ̃` | `U+025B` + `U+0303` |
| Thai tones | `sa˨˩.wat̚˨˩.diː˧` | `U+02E8/02E9`, `U+031A` |
| Vietnamese | `sin˧˧ t͡ɕaːw˨˩` | `U+02E7`, `U+0361` |
| Japanese pitch | `nokoríꜜ` | `U+A71C` |
| Stress / length | `ˈɪŋ.ɡlɪʃ`, `diː` | `U+02C8`, `U+02D0` |
| Kana (unchanged path) | `[のこりꜜ, nokorí]③` | kana from the JA face, `ꜜ` from the IPA face |

## Surfaces

| Surface | Where the reading is rendered | Status |
|---|---|---|
| Web — popup entry card | `components/dictionary-entry-card.tsx` (compact) | done |
| Web — entry detail | `components/dictionary-entry-card.tsx` (full) | done |
| Web — popup header | `components/dictionary-popup.tsx` | done |
| Web — inline definition | `components/dictionary/inline-definition.tsx` | done |
| Web — word list | `components/word-list/word-list-card.tsx` | done |
| Extension — dictionary card | `src/components/DictionaryCard.tsx` (`.lpv-dict-card-pron`, `.lpv-dict-pron-small`) | done |
| Mobile — card | `components/dictionary/DictionaryEntryCard.tsx` (`font-ipa`) | done |
| Mobile — popup header | `components/dictionary/DictionaryPopup.tsx` (`font-ipa`) | done |
| Mobile — word list | `components/word-list/WordListCard.tsx` (`font-ipa`) | done |
| Generic mobile lists | `components/dictionary/WordList.tsx`, level-test row | **out of scope** — no L2 code in the component (see § Non-goals) |

## Verification

1. **Font assertions** — `python3.10 scripts/subset-ipa-font.py --verify`
   prints the emitted subset's anchor table for the matrix above.
2. **Deterministic assets** — `--check` must report `MATCHES` for all three.
3. **Unit tests** — `isLatinPhonetic` cases (French/Thai/Vietnamese/romaji true;
   kana, Han, Hangul, Arabic, Cyrillic, Devanagari false), and a component test
   that the phonetic span carries both the `font-ipa` class and `lang`/`dir`.
4. **Rendered-font check** — in a browser, select a reading and confirm
   DevTools → Rendered Fonts reports `LP Phonetic` and nothing else for the
   Latin-script cases (equivalently CDP `CSS.getPlatformFontsForNode`).
5. **Visual check** — the matrix above at 14 px, no mark after its vowel.

## Non-goals

- **Rewriting transcriptions** to a house style (R4).
- **Ruby readings** (`buildRuby`) and everything they feed — the phonetic row
  only. Ruby uses the tokenized-text stacks and is covered by SPEC-080/SPEC-088.
- **Generic mobile lists** (`WordList`, level-test) — they receive no L2 code,
  so tagging them needs prop plumbing first; recorded here rather than done.
- **A serif phonetic face.** The `serif` typeFace setting does not change the
  phonetic row; Andika is used for both.

## Files

| Path | Role |
|---|---|
| `scripts/subset-ipa-font.py` | Generates all three assets; `--check`, `--verify` |
| `apps/web/src/app/fonts/LPPhonetic-Regular.woff2` + `OFL_LPPhonetic.txt` | Web asset + license |
| `apps/chrome-extension/fonts/LPPhonetic-Regular.woff2` + `OFL_LPPhonetic.txt` | Extension asset + license |
| `apps/mobile/assets/fonts/LPPhonetic-Regular.ttf` + `OFL_LPPhonetic.txt` | Mobile asset + license |
| `packages/utils/src/phonetic-script.ts` | `isLatinPhonetic` (R3) |
| `apps/web/src/app/layout.tsx` | `next/font/local` registration (`--font-ipa-face`) |
| `apps/web/src/app/globals.css` | `--lp-font-ipa`, `.font-ipa`, `.font-ipa-tail` |
| `apps/web/src/components/dictionary-entry-card.tsx` and the four other web surfaces | Apply the class |
