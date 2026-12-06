# ADR-0059 — Phonetic transcriptions are typeset with a dedicated IPA face, not the UI text face

**Status:** Accepted (2026-12-06)
**See also:**
- [SPEC-131: Phonetic Transcription Rendering](../specs/131-phonetic-transcription-rendering.md) — the feature this decision makes possible
- [SPEC-080: `lang` Attribute Rules for Correct CJK Glyph Rendering](../specs/080-web-lang-attribute-glyph-rendering.md) — Rule 10, the tagging half of the problem, which this record does not replace
- [ADR-0011: Shared Design Tokens](0011-shared-design-tokens.md) — the typography tokens this adds a family to
- [ARCH-007: Next.js Dictionary Architecture](../arch/007-nextjs-dictionary-architecture.md) — where the reading is produced (`formatPronunciation`)

---

## Context

Every dictionary surface prints a bracketed phonetic reading produced by one
shared helper, `formatPronunciation(entry, l2Code)`. For most languages that
reading is IPA, and IPA is built on **combining marks**: the nasal vowels
`ɑ̃ ɔ̃ œ̃ ɛ̃` are a base letter plus `U+0303 COMBINING TILDE`, with no
precomposed codepoint available for any of them.

A combining mark only lands over its base if the font ships a `GPOS`
mark-to-base anchor for that exact pair. Otherwise the browser draws the mark
at its own advance — visually *after* the vowel. This is not a rendering bug in
the browser; the font simply has nothing to position with.

Two defects came out of this in December 2026:

1. **Inherited UI face.** The popup's phonetic span carried no `lang`, so it
   inherited the L1 UI family. Under a zh-Hans UI that is PingFang SC, whose
   `U+0303` is a *spacing* glyph (advance 500, no anchor), so `fʁwas.mɑ̃`
   rendered with the tilde after the vowel. Fixed by tagging the span
   (SPEC-080 Rule 10) — that fix is required and stays.
2. **The text face is not an IPA face.** Tagging routes the span to
   `--lp-font-latin` = Inter. Inter has anchors for `ɑ` and `ɛ` but **none for
   `ɔ` or `œ`**, so `kɔ.lɔ̃b` (colombe) and `bʁœ̃` (brun) still misplace the
   tilde after the fix, and it ships no glyph at all for `ꜜ` `U+A71C`
   (Japanese pitch downstep), `̚` `U+031A` (unreleased) or `̩` `U+0329`
   (syllabic), which Thai and Japanese readings need.

Measured with fontTools over the `GPOS` MarkToBase tables (reproduce with
`scripts/subset-ipa-font.py`'s sibling check or any `fontTools` reader):

| Face | `ɔ̃` | `œ̃` | `ɑ̃` | `ꜜ` | `̚` | `̩` | tone letters ˥–˩ |
|---|---|---|---|---|---|---|---|
| Inter 400 (current `--lp-font-latin`) | no anchor | no anchor | anchored | missing | missing | missing | present, drawn as bare stems |
| PingFang SC (zh-Hans UI face) | no anchor | no anchor | no anchor | missing | missing | missing | missing |
| Arial | anchored | anchored | anchored | missing | present | present | present |
| **Andika (SIL)** | anchored | anchored | anchored | present | present | present | present |

System-font options are not a solution either: Arial is not present on
Android or Linux, Arial Unicode MS has no `GPOS` mark attachment at all, and
the macOS IPA faces (Charis SIL, Gentium) are serif and not installed by
default. Rendering must be **deterministic across the three clients**, which
means shipping the face rather than hoping for one.

## Decision

**Vendor a subset of Andika as the phonetic face, and apply it to phonetic
readings only.**

1. **Andika 6.101 (SIL International, OFL 1.1)**, Regular weight only. It is
   sans-serif, designed for literacy work, and anchors every base/mark pair
   and tone letter the product's transcriptions use.
2. **Subset and renamed.** The build keeps Latin-1/Extended, IPA Extensions,
   Spacing Modifier Letters, Combining Diacritical Marks, Phonetic Extensions,
   Latin Extended Additional (Vietnamese), Modifier Tone Letters and general
   punctuation. The subset is renamed to **"LP Phonetic"**: Andika's OFL
   declaration reserves the names "Andika" and "SIL", and OFL §3 forbids a
   Reserved Font Name in a modified version. Copyright and license notices are
   retained (OFL §5), in `OFL_LPPhonetic.txt` beside each asset.
3. **Generated, never hand-edited.** `scripts/subset-ipa-font.py` emits all
   three assets, pins `head.created/modified` so output is byte-reproducible,
   and `--check` proves the committed bytes came from the script.
4. **Scoped to phonetics.** A new `--lp-font-ipa` token is applied by a
   `font-ipa` class on phonetic spans only. Ordinary L2 text keeps Inter;
   Andika is a literacy face with wider letterforms and is not a UI face.
5. **One asset per client**, because each bundler needs the file inside its own
   app directory (the same constraint that already applies to Inter):
   `apps/web/src/app/fonts/` (next/font/local), `apps/mobile/assets/fonts/`
   (expo-font), `apps/chrome-extension/fonts/` (plain CSS).
6. **Readings stay as the data has them.** No normalization, substitution, or
   precomposition is attempted: `ɔ̃` and `œ̃` have no precomposed codepoint, so
   that path does not exist.

## Consequences

**Positive**
- Every French nasal, Thai tone letter, Vietnamese affricate and Japanese
  downstep renders from one face on every platform, at every UI language.
- The face is 79.7 KB (woff2, web + extension) and 290.6 KB (TTF, mobile) —
  two assets, no per-language font logic.
- The subset script is deterministic and checkable, so an Andika upgrade is a
  one-command, reviewable change.

**Negative**
- A second typeface to maintain, with a license to carry in three places.
- Phonetic text looks slightly different from surrounding Inter (wider, more
  open letterforms). Accepted: reading a transcription matters more than
  matching the UI face.
- A font request on first paint of any dictionary surface. Mitigated by
  `next/font/local` preloading and `font-display: swap`.

## Alternatives considered

| Option | Why rejected |
|---|---|
| Keep Inter, fix the data | `ɔ̃`/`œ̃`/`ɑ̃` have no precomposed codepoints; substituting `õ`/`œ` would change the transcription |
| Rely on system IPA faces (Arial, Charis SIL, Gentium) | Not present on Android/Linux, serif where present, and Arial lacks `ꜜ`; output would differ per OS |
| Charis SIL | Serif; already mismatched with the default sans UI (kept as a fallback name) |
| Noto Sans | Plausible, but its mark-anchor coverage could not be verified locally and it is a larger file |
| Render transcriptions as SVG/HTML with manual mark placement | Loses selectable/copyable text, balloons every card, and re-implements shaping |
| A per-language font stack for phonetics | More moving parts for no gain: IPA is one script regardless of L2 |
