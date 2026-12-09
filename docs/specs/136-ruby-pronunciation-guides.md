# SPEC-136 — Ruby Pronunciation Guides: Canonical Language List

## Metadata

- **Spec ID**: SPEC-136
- **Feature**: The canonical list of which learning languages (L2) show ruby pronunciation guides, which do not, how a client decides for a given token, and how the internal term *ruby* relates to the user-facing terms *phonetics* / *pronunciation guide*.
- **Status**: in progress (2026-12-09) — the canonical list is settled; help-doc alignment and the Japanese corrections land in this same documentation pass (G1–G4); Hindi ruby and the saved-word eligibility drift are open implementation follow-ups (G5–G6)
- **Created**: 2026-12-09
- **Last updated**: 2026-12-09 — initial canonical list; help docs aligned; Japanese doc corrections; Hindi and saved-word drift recorded as follow-ups
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Governing decisions**: [ADR-0038](../adr/0038-native-ruby-text-rendering.md) (native ruby on mobile), [ADR-0039](../adr/0039-flat-ruby-run-web.md) (flat ruby run on web), [ADR-0059](../adr/0059-phonetic-transcription-typeface.md) (phonetic typeface), [SPEC-080 Rule 10](080-web-lang-attribute-glyph-rendering.md) (readings are L2 content carrying `lang` + `dir="ltr"`), [SPEC-087 §5](087-paginated-reader.md) (phonetics modes and reading attachment)
- **Related specs**: SPEC-055, SPEC-066, SPEC-080, SPEC-086, SPEC-087, SPEC-088, SPEC-103, SPEC-114, SPEC-131, SPEC-135
- **Related arch**: ARCH-016 (server tokenization/pronunciation per language), ARCH-017 (reading source and saved-word override), ARCH-018 (offline romanization), ARCH-030 (ruby rendering)

## Why this spec exists

The question "which languages get ruby pronunciation guides?" had no canonical answer. Six documents describe pieces of it, and none lists the set:

- [SPEC-087 §5](087-paginated-reader.md) says furigana for Japanese, pinyin for Chinese, jyutping for Cantonese, "romanization for Korean and other languages with a reading" — but never names the others.
- [ARCH-016](../arch/016-server-tokenization.md) tabulates a `Pron. Support` column per tokenizer, which is about the *server* pipeline, not about what a client renders.
- [ARCH-018](../arch/018-local-tokenization-strategy.md) lists the offline romanizers (ko, ru, bg, uk, el, hy, ka, th) — mobile-only.
- [SPEC-055](055-local-tokenizer-testing.md) calls `zh, ja, ko, ru, ar, yue, hi` "ruby-bearing scripts" in a test-screen ordering, which reads like a support matrix but is not one.
- [SPEC-066](066-srs-review-page.md) and [SPEC-114](114-tokenized-dictionary-surfaces.md) say "phonetics-eligible L2s" and defer the list to `isPhoneticsEligible()` in code.
- The help docs ([settings](../../packages/docs/content/general/settings.md), [video player](../../packages/docs/content/media/video-player.md)) name Chinese and Japanese only and say "other languages" without defining which.

That produced three classes of confusion: languages that are gated in code but never get a reading (Hindi), saved words that get ruby where the language is otherwise suppressed (French), and internal docs that describe Japanese ruby as katakana at word level while the shipped behavior is hiragana per kanji. This spec settles the list, names the rule behind it, and records the drifts instead of leaving them implicit.

**This spec changes no runtime behavior.** It defines the reference, corrects the docs that drifted from shipped behavior, and records the implementation gaps as follow-ups.

## Terminology (settled)

| Term | Meaning |
|---|---|
| **Ruby** (ruby text, ruby annotation) | A short pronunciation guide typeset *above* the base characters it annotates. Web uses `<ruby><rt>`; mobile draws it with the platform text engine (`CTRubyAnnotation` on iOS, ruby spans / painted readings on Android). |
| **Reading** | The text in the ruby slot: pinyin, jyutping, hiragana furigana, Revised Romanization, Paiboon+, ISO romanization, Buckwalter/SAMPA, or IPA. |
| **Phonetics** / **pronunciation guide** | The user-facing names for the same feature. Settings label the control "Phonetics"; help docs say "pronunciation guides". These terms are **interchangeable with ruby** — a pronunciation guide is normally rendered *as* ruby, which is what ruby is for. Nobody should read "phonetics" and "ruby" as two features. |
| **Ruby mode** | The `phonetics.show === 'ruby'` display mode: reading above the word. |
| **Replace mode** | The `phonetics.show === 'word'` display mode: the reading replaces the word text. It consumes the same reading but is not ruby. |
| **Eligibility** | `isPhoneticsEligible(l2Code)` — the language-level gate defined in `packages/utils/src/language.ts`. |

**The rule:** a token gets ruby only when *all* of these hold:

1. the language is phonetics-eligible (not in `PHONETICS_SUPPRESSED`);
2. the settings mode is ruby (`phonetics.show === 'ruby'`), not replace or off;
3. the token has a non-empty reading, and that reading differs from the surface text;
4. the "Show for" scope passes (all words, or hard-words-only for the learner's level);
5. the word is not suppressed by a surface-specific rule (quiz blank, or a highlighted/review-target word without `phoneticsOnHighlight`).

Languages can therefore be *eligible* yet show no ruby today, because no reading source exists yet. The canonical list below only contains languages that are **eligible and have a reading source**.

## The canonical list

Authoritative as of 2026-12-09. A language appears here only when the client can actually render a reading for it.

| Language(s) | L2 codes | Reading rendered | Attaches to | Reading source |
|---|---|---|---|---|
| Japanese | `ja` | Hiragana furigana | Per kanji (kana stay unannotated) | MeCab katakana, converted to hiragana by `katakanaToHiragana()` |
| Chinese (Simplified) | `zh`, `zh-Hans` | Tone-marked pinyin | Per character | pypinyin / CEDICT `pronunciation` |
| Chinese (Traditional) | `zh-Hant` | Tone-marked pinyin | Per character | same, with script conversion at the render layer (ADR-0019) |
| Literary Chinese | `lzh` | Tone-marked pinyin | Per character | pypinyin / CEDICT (SPEC-103: `lzh` is treated like `zh`) |
| Cantonese | `yue` | Jyutping | Per character | CC-Canto lexicon; sub-segment polyfill |
| Korean | `ko` | Revised Romanization | Per word | `koroman` (server PyPI and mobile npm are the same algorithm) |
| Thai | `th` | Paiboon+ tone-marked romanization | Per word | `thaiphon` / `thai_g2p.py`, embedded in the offline dictionary |
| Arabic | `ar` | Buckwalter/SAMPA Latin transliteration | Per word | Qalsadi + Mishkal on the server; SAMPA char map offline |
| Persian | `fa` | Latin transliteration | Per word | Hazm + PersianG2p (server) |
| Russian | `ru` | ISO 9 romanization | Per word | `romanize.py` / `romanize.ts` char map |
| Bulgarian | `bg` | ISO 9 romanization | Per word | char map |
| Ukrainian | `uk` | ISO 9 romanization | Per word | char map |
| Greek | `el` | ISO 843 romanization | Per word | char map |
| Armenian | `hy` | ISO 9985 romanization | Per word | char map |
| Georgian | `ka` | ISO 9984 romanization | Per word | char map |
| Macedonian | `mk` | ISO 9 romanization | Per word | char map |
| Hindi | `hi` | Devanagari romanization | Per word | **Decided here; not implemented yet** — see [Follow-ups](#follow-ups) |

Notes:

- **Japanese is hiragana furigana over the kanji only.** The MeCab reading is katakana data; `buildRuby()` converts it with `katakanaToHiragana()` and annotates kanji↔reading pairs, leaving kana in place. This is shipped behavior on web, mobile and the extension. Older internal docs that said "katakana" or "word-level" were wrong and are corrected in this task.
- **Chinese-family attachment is per character.** `buildRuby()` segments per-character pinyin/jyutping for `zh`/`yue` (and `lzh` through the same path); other languages attach one reading per word.
- **Readings follow the saved sense.** If the saved entry's head word is exactly the surface form, its dictionary reading wins over the lemmatizer's (ARCH-017, `savedEntryReading`). This does not make a suppressed language eligible — see the drift below.
- **RTL base scripts keep an LTR reading.** Arabic/Persian ruby is a Latin reading on RTL text; the reading element carries `dir="ltr"` (SPEC-080 Rule 10).

## Explicitly no ruby

| Language(s) | Why | Where the decision lives |
|---|---|---|
| All Latin-script L2s: `en, fr, de, es, it, pt, nl, sv, no, da, fi, tr, pl, cs, sk, hu, ro, hr, sl, lv, lt, et, is, ga, cy, mt, eu, ca, gl, af, id, ms, vi, tl, ceb, sw, zu, xh, ha, yo, ig, so, rw, ny` | The learner already reads the script; there is nothing to annotate | `PHONETICS_SUPPRESSED` in `packages/utils/src/language.ts` |
| Burmese (`my`) | Complex script with no reliable romanizer yet — deliberately suppressed, not merely unsupported | Same set |
| Khmer, Lao, Tibetan (`km, lo, bo`) | Eligible by the language gate, but no pronunciation source exists | ARCH-016 |
| Han variants other than `zh`/`yue`/`lzh` (`cmn, nan, hak, wuu, …`) | Tokenized but no pronunciation source yet | ARCH-016 |

The two tables are not exact inverses: a language can be outside `PHONETICS_SUPPRESSED` and still show no ruby because no reading source exists yet (Hindi today; Khmer/Lao/Tibetan and the non-`zh`/`yue`/`lzh` Han varieties). That is the correct outcome, not a missing table row.

## How the clients enforce it

- **The gate**: `isPhoneticsEligible()` in [`packages/utils/src/language.ts`](../../packages/utils/src/language.ts) returns `false` for the suppressed set.
- **Web**: `apps/web/src/components/tokenized-text.tsx` resolves the phonetics display to `false` for ineligible languages before any token renders, so no ruby can appear for them.
- **Mobile reader**: `apps/mobile/components/reader/PaginatedReader.tsx` passes `showPhonetics: isPhoneticsEligible(l2Code)`.
- **Mobile tokenized text**: `apps/mobile/components/TokenizedText.tsx` does **not** apply the gate today — drift, recorded below.
- **Extension**: `apps/chrome-extension/src/transcript-app.tsx` does **not** apply the gate today — same drift.
- **Rendering**: web builds a flat run of bare `<ruby>` siblings (ADR-0039); mobile uses the native ruby module or the View-column fallback (ADR-0038). Both consume the shared `buildRuby()` output, so a language listed above renders the same reading everywhere.

## Known drifts from this spec (recorded, not silently normalized)

1. **Saved Latin-script words get ruby on mobile and in the extension.** The saved-entry reading override (ARCH-017) returns the entry's IPA for a language like French, so a saved word such as *portée* gets an IPA reading above it. Web suppresses this because `TokenizedText` applies `isPhoneticsEligible` before rendering; `apps/mobile/components/TokenizedText.tsx` and `apps/chrome-extension/src/transcript-app.tsx` do not, so they render the reading as ruby. This contradicts [§ Explicitly no ruby](#explicitly-no-ruby). **Canonical behavior:** gate the saved reading by eligibility on both surfaces (match web), unless product explicitly wants saved-word IPA as an exception — in which case this spec must say so and the no-ruby list would need a carve-out. Tracked in Follow-ups.
2. **Hindi is eligible on paper but shows no ruby.** `hi` is not in `PHONETICS_SUPPRESSED`, and [SPEC-055](055-local-tokenizer-testing.md) lists it among "ruby-bearing scripts", but neither the server nor the offline mobile pipeline produces a Devanagari reading, so the gate passes and no ruby renders. **Canonical behavior:** Hindi gets ruby; implementation is a follow-up.
3. **Internal docs described Japanese ruby wrongly.** [SPEC-055](055-local-tokenizer-testing.md) said "ruby is katakana, not romaji"; [ARCH-030](../arch/030-ruby-text-native-rendering.md) said "word-level for ja". Shipped behavior is hiragana furigana per kanji (see [§ The canonical list](#the-canonical-list)). Both docs are corrected in this task.
4. **Mobile is internally inconsistent.** The paginated reader gates phonetics by eligibility; the general `TokenizedText` does not. This is the mechanism behind drift 1 and should be fixed together with it.

## Re-evaluation triggers

Re-open this spec (do not just edit a row) when any of the following happens, because each can change the canonical answer:

- **A new dictionary/pronunciation source ships for another Sinitic (Han) language** — e.g. a CEDICT-like lexicon for `nan`, `hak`, `wuu`, `gan`, `cjy`, or another Han variety. Per-character ruby then needs a decision, not an accidental row.
- **A new romanizer/G2P ships** — e.g. Hebrew, Khmer, Lao, Tibetan, Burmese, Devanagari server support, or a new ISO table.
- **`PHONETICS_SUPPRESSED` / `isPhoneticsEligible` changes.**
- **The ruby rendering model changes** — e.g. jukugo-level distribution, inline definitions, or a new platform.
- **Product decides saved-word IPA is a feature, not drift** (drift 1 above).

On re-evaluation, update the two tables, note the date and reason in `Last updated`, and update the help docs in the same change.

## Acceptance criteria

| # | Criterion | State |
|---|---|---|
| G1 | Every language that renders ruby today is in the canonical table, with its reading, attachment and source. | ✅ |
| G2 | Every language that never renders ruby is in the no-ruby list, with the reason. | ✅ |
| G3 | The help docs name the languages in plain language (no "ruby", no code, no implementation detail) and match the tables. | ✅ (this task) |
| G4 | Internal docs no longer claim Japanese ruby is katakana or word-level. | ✅ (this task) |
| G5 | Hindi shows ruby on web, mobile and the extension. | ⬜ Follow-up |
| G6 | Saved-word readings obey the language gate on mobile and the extension (or this spec is amended to allow them). | ⬜ Follow-up |

## Follow-ups

1. **Hindi ruby.** Give Hindi a reading source everywhere:
   - Server: a Devanagari romanization step in the normalization pipeline (the same place `romanize.py` runs for Cyrillic/Greek/Armenian/Georgian), so `LEMMATIZER_REGISTRY` tokens carry `pronunciation` for `hi`.
   - Mobile offline: a Devanagari char map in `apps/mobile/lib/romanize.ts`, matching the server table byte-for-byte (the established parity rule for the other seven romanizable languages).
   - Extension: no separate work if the reading arrives on server tokens.
   - Scheme: an ISO 15919-style learner romanization is the natural sibling of the existing ISO 9/843/9984/9985 maps; IAST is the alternative. Decide before writing the table — recorded as an open question.
2. **Saved-word eligibility drift.** Apply the eligibility gate to the reading used for ruby on `apps/mobile/components/TokenizedText.tsx` and `apps/chrome-extension/src/transcript-app.tsx` (keep the saved-entry *pronunciation row* in the dictionary card — that is a different surface and stays). Then re-check that a saved French word shows no ruby while its dictionary popup still shows the IPA.
3. **Keep the help docs in sync** whenever the tables change — same commit, same task item.

## Open questions

- **Hindi romanization scheme** — ISO 15919-style char map (consistent with the existing ISO tables) vs IAST (scholarly, richer diacritics). Recommended: ISO 15919-style, because it matches the sibling char maps and the learner-facing romanization convention already used for Cyrillic/Greek/Armenian/Georgian.
- **Saved-word IPA** — should it be gated like every other reading (recommended, matches web), or kept as a deliberate "saved words always show a pronunciation" exception? If kept, the no-ruby list needs an explicit carve-out for saved entries and the help docs must not promise "none".

## Files

| Path | Role |
|---|---|
| `packages/utils/src/language.ts` | `PHONETICS_SUPPRESSED` + `isPhoneticsEligible` — the language gate |
| `packages/utils/src/furigana.ts` | `buildRuby()` + `katakanaToHiragana()` — reading attachment (per kanji / per character / per word) |
| `packages/utils/src/pronunciation.ts` | `entryReading()` precedence used by dictionary surfaces and the saved-word override |
| `apps/web/src/components/tokenized-text.tsx` | Web eligibility gate |
| `apps/web/src/components/token-span.tsx` | Web ruby build + saved-word reading |
| `apps/mobile/components/TokenizedText.tsx` | Mobile ruby build (no eligibility gate — drift) |
| `apps/mobile/components/reader/PaginatedReader.tsx` | Mobile reader eligibility gate |
| `apps/chrome-extension/src/transcript-app.tsx` | Extension ruby build (no eligibility gate — drift) |
| `packages/docs/content/general/settings.md`, `media/video-player.md`, `reading/reader.md` | User-facing statement of the list |
