# SPEC-080 — Web: `lang` Attribute Rules for Correct CJK Glyph Rendering

## Metadata

- **Spec ID**: SPEC-080
- **Feature**: Correct CJK glyph rendering via `lang` attributes
- **Status**: complete
- **Created**: (today)
- **ROADMAP Phase**: Web polish
- **See also**: [SPEC-104 — Rare Han glyph subsets + chip fallback](./104-rare-han-glyph-subsets.md)
- **Amended**: 2026-12-06 — Rule 10 added (phonetic transcriptions are L2
  content; combining marks are not guaranteed by a UI face). Triggered by a
  French nasal-vowel defect: `fʁwas.mɑ̃` rendered with the tilde *after* the
  vowel in the popup dictionary under a zh-Hans interface.

## Overview

Many scripts reuse a shared set of codepoints but must be **typeset with
different regional glyph variants**. The canonical case is Han (CJK)
ideographs: a single codepoint like 骨, 直, or 免 renders differently in
**Japanese** (`ja`), **Simplified Chinese** (`zh-Hans`), and **Traditional
Chinese** (`zh-Hant`). The browser decides which variant to draw from the
`lang` attribute on the element, so an element whose content is Japanese but
whose nearest tagged ancestor is Simplified Chinese renders Chinese glyphs in
a Japanese word — a subtle, hard-to-notice defect for a language learning
product whose whole job is showing authentic text.

> **Amendment 2026-10-27 (SPEC-108 Phase 2):** `<html lang>`, `data-ui-lang` and
> `dir` are no longer server-rendered from the locale. The root layout has no
> access to the `[l1]` segment without a request-time API, which would make every
> route uncacheable, so an inline pre-paint script sets all three from the URL
> before the body parses. The rules below are unchanged — elements and text still
> carry the correct `lang` — but the server HTML now advertises `lang="en"` for
> every locale.

In `apps/web` the `<html lang>` is set to the **L1** (UI locale), but L2
(content) text — subtitles, transcripts, dictionary entries, reader/epub
pages, examples, collocations, inflections, saved words — lives in the same
DOM as L1 UI strings. There is no single page-wide content lang we can set,
so each L2 container must be tagged explicitly. `lang=` is already applied to
some L2 containers (reader, parts of the dictionary) but inconsistently, and
some uses pass ambiguous Han codes (`zh`, `yue`, `lzh`, `nan`) that do not
select a glyph variant.

This spec defines the rules for tagging DOM elements so CJK (and any future
shared-script) text renders with the correct glyphs.

## User Stories

- As a **Japanese learner**, I want Japanese text to render with Japanese kanji
  glyphs (not simplified-Chinese shapes) even when the app UI is in English or
  Chinese, so the words I'm studying look right.
- As a **Chinese learner** using the simplified/traditional setting, I want
  dictionary headwords to render in the glyph style matching my choice.

## Rules

### Rule 1 — Tag the container, not every leaf

The `lang` attribute **inherits** to descendants. Set it once on the
outermost element whose text is entirely one language, and let children
inherit. Do **not** add `lang` to every token `<span>` or word node — it is
redundant and noisy. Only add a `lang` to a child when that child's text is in
a language different from its nearest tagged ancestor (see Rule 4).

### Rule 2 — Two domains, two codes

There are exactly two language domains on any page:

- **UI / interface strings → L1.** Already handled by `<html lang={l1.code}>`
  (set in `language-provider.tsx` and `locale-provider.tsx`) and by the
  next-intl `locale`. No per-element work is needed for UI text.
- **L2 content → `lang={l2.code}`.** Any container that renders L2 text must
  set `lang` to the content language. This is the gap this spec closes.

Every element whose text is in a language different from its nearest tagged
ancestor must override that ancestor's `lang` with its own.

### Rule 3 — Resolve a glyph-safe BCP47 tag from the language **and** the user's script preference

The `lang` value must be specific enough for the browser to pick a glyph
variant. Use the exact `l2.code` when it is unambiguous (`ja`, `zh-Hans`,
`zh-Hant`, `ko`). For Han codes **without** a script subtag (`zh`, `yue`,
`lzh`, `zh-*`), the tag is **not** fixed — it must respect the user's
simplified-vs-traditional setting (a per-language toggle in
`settings-provider`, read via `useScriptPreference(l2Code).useTraditional`).
So the resolution is settings-driven, not a pure function:

| Source code | Emitted `lang` | Why |
|---|---|---|
| `zh-Hans` | `zh-Hans` | already specific |
| `zh-Hant` | `zh-Hant` | already specific |
| `ja` | `ja` | already specific (never re-mapped by the Han toggle) |
| `ko` | `ko` | Hangul/한자 not ambiguous with CJK glyphs |
| `zh`, `yue`, `lzh`, `zh-*` | `zh-Hant` if `useTraditional`, else `zh-Hans` | **depends on the user's script preference** |

> Note: a few Han dialects (`nan`, `hak`, `wuu`, `hsn`, `cjy`, `lzh`, …) are
> conventionally written in traditional characters, but the app's own script
> toggle for Chinese (`zh`, `yue`, `lzh`, `zh-*`) is what governs display, so
> follow the preference for those, too. `ja` is exempt — it is its own glyph
> domain and must never be turned into `zh-Hant`/`zh-Hans`.

**This is why the helper cannot be a plain pure function** — it needs the
user's preference. Concretely, a helper like `glyphLangTag(code,
useTraditional)` in `lib/language-data.ts` (pure, preference passed in) is
fed from the existing `useScriptPreference(l2Code)` hook at the call site.
Never inline the mapping, and never hardcode a `zh`→script guess that ignores
the setting.

There is a second, related nuance to keep in mind when applying Rule 3:
dictionary **headwords and their alternate forms** are script-swapped by
`useScriptPreference().apply()` so the *preferred* form is the primary head.
Tag the head with the preference-resolved tag. **Authored content** (subtitle
lines, reader text, examples) is already written in a specific script, so tag
it to match the script it is actually in — the preference toggle does not
rewrite that text, it only affects which script the app *displays* for
dictionary forms.

### Rule 4 — Keep L1/L2 attribution separate on paired elements

Where L2 text and its L1 translation render together (subtitle line + its
translation, dictionary example + gloss), each element carries its **own**
`lang` (`l2.code` / `glyphLangTag(l2.code)` for the content, `l1.code` for the
translation). Do not let one container's `lang` leak to the other, and do not
rely on a single wrapper's `lang` when the two pieces differ.

### Rule 5 — Inherently-scripted elements stay hardcoded

**Why `lang="ja"` stays in pitch-accent:** `PitchAccent` (`components/pitch-accent.tsx`)
renders a kana string split into moras with ↑/↓ pitch arrows. The string is
always Japanese orthography — kana + accent marks — regardless of which L2 is
being learned. Its script domain is fixed and unambiguous, so the literal tag
is correct and should not be re-derived from `l2.code` (doing so would be
wrong if the L2 is, say, simplified Chinese). A hardcoded `lang` is only
acceptable when the content is intrinsically that script and not subject to
the user's preference.

**Why bare `lang="zh"` becomes `zh-Hans`:** several `lang="zh"` spans in the
dictionary render **simplified Chinese** content that is fixed at authoring
time (e.g. character-decomposition `cl.simplified`). Tagging them `zh` is
underspecified for glyph selection, and the content is not preference-swapped
here, so they should be `zh-Hans`. The general rule: a hardcoded bare Han code
is almost always a bug — either make it script-tagged (Rule 3) or explain why
the script is fixed.

### Rule 6 — Fonts must actually carry the variants

**Why this rule is required:** `lang` does not change glyphs by itself. It
tells the browser *which variant to draw from a font family*. If the family
ships a single unified CJK face (e.g. one "Noto Sans CJK" file), it has one
set of glyphs — almost always simplified-Chinese-styled — so `lang="ja"` on
Japanese text has no effect and the text renders with Chinese glyph shapes.
That silently defeats the entire point of this work.

There are two correct arrangements:

1. **Per-script faces** — the font stack includes distinct CJK families with
   JP / SC / TC variants (Noto Sans **JP** / **SC** / **TC**). The browser
   maps `lang` → variant automatically. This is the cleanest option.
2. **One unified CJK face + explicit override** — when a single face must be
   used, set `font-lang` (WebKit/Blink) / `fontLanguageOverride` (Firefox) on
   the `lang`-tagged container to force that face's variant for the tagged
   language. Without the override, one face = one variant = no glyph
   differentiation.

The concrete work: audit `tailwind.config.ts` font families, confirm which CJK
faces are present and which script their glyphs default to, then either add
the per-script faces or apply `font-language-override` on lang-tagged
containers. Verify visually with codepoints that differ across ja / zh-Hans /
zh-Hant (骨, 直, 免, 画, 与, 关) in each L2 context.

### Rule 7 — Keep it lean: one pure helper, reuse what exists

Because `lang` inherits, we tag only a handful of *containers*, not leaves —
so there are few call sites and no need for a bespoke `<ContentLang>` wrapper
or a new `useContentLang` hook. The minimal surface is:

- `glyphLangTag(code, useTraditional)` — a **pure** mapper in
  `lib/language-data.ts` (Rule 3 table; takes the preference as a param so it
  stays testable).
- Feed it from the existing `useScriptPreference(l2Code).useTraditional`
  hook at the call site — no new state, no new context.

Don't add a `<ContentLang>` wrapper or dedicated hook until a repeated
pattern actually shows up. Prefer tagging each container inline with
`lang={glyphLangTag(l2.code, useTraditional)}` and its matching `dir` (Rule
8).

### Rule 8 — `lang` and `dir` are coupled: set both from the same resolved language

`dir` is **not** orthogonal to `lang`. `lang` and `dir` are two attributes of
the *same resolved language*, and BCP47 `lang` implies a script and therefore
a direction. If an L2 container sits inside an L1 page whose direction differs
(e.g. an RTL L2 like `ar` inside an LTR `en` UI), setting `lang` without `dir`
leaves the text direction wrong.

So the rule: whenever a container sets `lang` to a resolved language, it must
also set `dir` derived from that same language's script — using the single
`isRTL(code)` source (`lib/language-data.ts`) — never from a separate ad-hoc
check. The reader already does this (`dir={l2.direction === 'rtl' ? 'rtl' :
'ltr'}`); apply the same pairing everywhere `lang` is set on an L2 container.
Do not drive `dir` off the L1 when the container's content is L2.

For wrapped block-level tokenized paragraphs, set direction on the actual block formatting context, not only an inline span nested in an opposite-direction block. A RTL paragraph aligns to its own start (right), and its sibling LTR translation aligns to its own start (left). Keep phonetic readings LTR, token sequence logical, and karaoke progress applied in logical token order. Explicit centered subtitle bands stay centered.

### Rule 9 — Non-CJK L2 text gets its own font stack, never the L1 UI family

Rule 6 covers Han and Hangul containers. The same leak happens for every
other L2 script: `apps/web` sets the sans family from the **L1** through
`--lp-ui-font-family` (`html[data-ui-lang]`), so a French span inside a
`zh-Hans` UI inherited `"PingFang SC", …` and rendered Latin letters in a
Chinese face.

Rule:

- Every L2-tagged element sets its own font family, including elements with
  no `font-*` class (they would otherwise inherit the UI family from `body`).
- Latin, Cyrillic, Greek and Vietnamese use `--lp-font-latin` (Inter, then
  Noto Sans). Arabic/Persian/Urdu, Hebrew, Thai and Devanagari (Hindi, Marathi,
  Nepali) use one dedicated face each. Each stack ends in a generic family.
- No non-CJK stack may contain a Han face, so the stack can never decide a
  Han glyph.
- The `serif` typeFace setting (SPEC-088 exception) uses `--lp-font-latin-serif`
  for Latin. Scripts without a serif face reuse their sans stack.
- CJK tags keep their Rule 6 stacks. The rules for them have higher specificity.
- Mobile keeps the system font with the language tag (SPEC-088): iOS
  Core Text and Android `textLocale` pick the per-script fallback. Mobile
  adds no explicit family for these scripts.

Implemented in `apps/web/src/app/globals.css` (`body [lang]` rules). Verify
with a French L2 inside a `zh-Hans` L1: the span's computed `font-family`
must start with `Inter`, not `PingFang SC`.

### Rule 10 — Phonetic transcriptions are L2 content, and combining marks are not free

Rule 9 is about the *shape* of Latin letters. Phonetic transcriptions have a
second, sharper failure mode: **combining marks**. Many transcriptions encode
a diacritic as a separate codepoint whose placement comes from the font's
`GPOS` mark-to-base table. A face that never intended to typeset those
sequences may still *contain* the codepoint — as an ordinary spacing glyph
with a real advance width — so the browser happily draws it as the next
character.

Concrete case (French, 2026-12-06, the defect that added this rule). The
Wiktionary reading of *froissement* is `fʁwas.mɑ̃`: `U+0251 LATIN SMALL LETTER
ALPHA` + `U+0303 COMBINING TILDE`. Unicode has **no precomposed `ɑ̃`**, so the
tilde only lands over the vowel if the font positions it as a mark:

| Face | `U+0303` | `ɑ` MarkToBase anchor | Rendered |
|---|---|---|---|
| Inter (`--lp-font-latin`) | zero-width mark (`tildecomb`) | `(615, 1118)` | `ɑ̃` — tilde over the vowel |
| PingFang SC (zh-Hans UI face) | **spacing glyph, advance 500** | none | `ɑ` then a floating tilde |

The popup's phonetic span carried no `lang`, so it inherited the L1 UI family
(PingFang SC under a Chinese interface) and rendered the tilde *after* the
vowel. The full-size entry card already tagged the same span, which is why
only the popup showed the defect.

Rule:

- **Every element that renders a phonetic reading** — the `formatPronunciation`
  output, `phonetic_detail.*` values, and raw `token.pronunciation` — carries
  `lang={glyphLang}` **and** `dir="ltr"`.
- **`dir` is always `ltr`.** A phonetic reading is IPA, pinyin, jyutping, romaji
  or kana; none is RTL, so the reading must not inherit an RTL direction from
  an Arabic/Hebrew page (Rule 8's coupling still holds — the value is simply
  constant for this content type).
- **Add the tag; the face is chosen separately.** Tagging is what stops the
  span inheriting the L1 UI family, and it keeps Rule 7's "one pure helper"
  surface intact. Which face the reading is then typeset with — including the
  fact that Inter is not an IPA font — is
  [SPEC-131](./131-phonetic-transcription-rendering.md)'s `--lp-font-ipa`
  token, not an extra concern of this rule.
- **Mobile mirrors it.** The native cards, popup header and word-list fallback
  tag the same readings with `lang={glyphLang}`; see
  [SPEC-088](./088-cjk-glyph-rendering.md) § 4. RN has no `dir` attribute — a
  transcription is LTR by default. (`WordList` and the level-test row still
  render an untagged reading because those components carry no L2 code.)
- **Codepoint coverage is not mark support.** When auditing a stack (Rule 6),
  confirm the mark's advance is `0` and a MarkToBase anchor exists for the
  base/mark pair — `cmap` membership alone proves nothing.
- **A face can pass this rule and still fail the reading.** Tagging routes the
  span correctly, but Inter has no anchor for `ɔ`/`œ` and no glyph for `ꜜ`,
  `̚`, `̩`, so French `kɔ.lɔ̃b` and Thai `wat̚` still broke after tagging alone.
  The phonetic face and the script-aware stack choice are
  [SPEC-131](./131-phonetic-transcription-rendering.md) (ADR-0059). Rule 10's
  "L2 whose stack is not Latin but whose reading is IPA" gap is closed there by
  deciding from the *text*, not the L2.

Verification: the phonetic spans in `dictionary-entry-card.tsx` (compact and
full), `dictionary-popup.tsx`, `dictionary/inline-definition.tsx` and
`word-list/word-list-card.tsx` carry the tag, and
`dictionary-entry-card.test.tsx` fails if either attribute is dropped.

## Implementation Plan (Next.js)

### Helper

- `glyphLangTag(code, useTraditional)` in `packages/shared/src/glyph-language.ts` — pure mapper
  implementing the Rule 3 table. Unit tests for each row (esp. `zh`/`yue`/`lzh`
  flipping with the preference, and `ja`/`ko` staying fixed).

### Font stack (Rule 6)

- `apps/web/src/app/globals.css` defines separate JP/SC/TC/KO family stacks.
  The active L1 selects the UI family through `data-ui-lang`, and script-tagged
  L2 containers select their own family. A shared fallback list is deliberately
  avoided because the first installed Han-capable face wins before `lang` can
  distinguish Japanese from Chinese.
- `apps/mobile/components/GlyphText.tsx` applies the same resolved language
  domain to native UI/content text, with platform regional families. The Babel
  transform installs it for every app `<Text>` element; `TokenizedText` also
  passes its resolved L2 tag to the native ruby/plain-text paths.

### Components (Rules 1–8, 10)

Apply to every place that renders L2 text — tag the L2 container with the
preference-resolved `lang` **and** its matching `dir` (Rule 8), leaving L1 UI
text to `<html lang>`:

- `components/video/subtitle-display.tsx` — transcript lines + their L1
  translations (Rule 4).
- `components/tokenized-text.tsx` / `token-span.tsx` — tokenized L2 text
  (Rule 4 for any L1 gloss shown inline).
- `components/dictionary-entry-card.tsx` and `components/dictionary/*`
  (examples, collocations, related, mistakes, word-list-sidebar,
  saved-word-entry-card, inline-definition) — L2 heads, examples, related
  forms (preference-resolved per Rule 3). The bracketed phonetic row also
  carries `lang` + `dir="ltr"` (Rule 10).
- `components/inflection-table.tsx` — L2 inflected forms.
- `components/reader/*` and epub reader — already set `lang` + `dir`; route
  the `lang` through the preference-resolved tag for Han codes.
- `components/save-button.tsx`, `voice-picker.tsx`, and any other surface
  rendering L2 text.

When applying, follow the "tag the container" rule — a handful of container
tags, not per-leaf changes.

## Dependencies

- `useScriptPreference()` hook (`hooks/use-script-preference.ts`) — existing.
- `settings-provider` `display.traditional` toggle — existing.

## Open Questions

- Should the font audit (Rule 6) ship as part of this spec or as a separate
  follow-up? Fonts without JP/SC/TC faces nullify the benefit of tagging, so
  it is listed as required here.

## Verification

- `npx turbo typecheck` and `npm run build:check -w apps/web`.
- Unit tests for `glyphLangTag(code, useTraditional)` covering the Rule 3
  table (esp. `zh`/`yue`/`lzh` flipping with the preference, and `ja`/`ko`
  staying fixed).
- A manual rendering check of ja / zh-Hans / zh-Hant pages with `traditional`
  toggled both ways, using the codepoints in Rule 6 (骨, 直, 免, 画, 与, 关),
  confirming the expected glyph per language.
- Grep that no bare `lang="zh"` remains in `apps/web/src` (should all be
  script-tagged per Rule 3/Rule 5).
- `apps/web/src/components/dictionary-entry-card.test.tsx` pins Rule 10: the
  compact and full phonetic spans must carry the L2 `lang` and `dir="ltr"`.

RTL learning text owns its block direction, and its shared text-action row puts the menu at the logical trailing edge (left for RTL). The translation retains its own language and direction. RTL ruby annotations must not overhang the column boundary; retain logical token indices for karaoke, selection and dictionary interactions.

### Reinstatement after the long-transcript performance fix (2026-12-28)

Restore the RTL layout fix atop bounded interactive transcript rendering and the shared selection dispatcher. Scope the ruby-overhang override specifically to RTL token rendering rather than a global direction selector; left-to-right token rendering remains unchanged. Do not undo or bypass viewport hydration.
