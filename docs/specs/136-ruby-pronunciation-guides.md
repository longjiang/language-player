# SPEC-136 — Ruby Pronunciation Guides: Canonical Language List

## Metadata

- **Spec ID**: SPEC-136
- **Feature**: The canonical list of which learning languages (L2) show ruby pronunciation guides, which do not, how a client decides for a given token, and how the internal term *ruby* relates to the user-facing terms *phonetics* / *pronunciation guide*.
- **Status**: complete (2026-12-09) — canonical list settled, help docs aligned, shared gate adopted on web/mobile/extension, Hindi ruby shipped online (server) and offline (mobile), and the docs updated with the implementation. Only device-level visual verification of the ISO 15919 diacritics remains (recorded in Open questions; no code work left).
- **Created**: 2026-12-09
- **Last updated**: 2026-12-09 — canonical list, help docs, Japanese corrections, terminology and drift records; open questions resolved; implementation plan added; all five items landed (shared `rubyReading` + adoption, server + mobile Hindi romanization, close-out docs)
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

**This spec changes no runtime behavior itself.** It defines the reference, corrects the docs that drifted from shipped behavior, and carries the implementation plan for the remaining gaps.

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
| Hindi | `hi` | Devanagari romanization (ISO 15919-style) | Per word | **Implemented** — server `romanize_hi()` (item 3) + offline mobile state machine (item 4); shared corpus in `test_romanize.py` / `romanize.test.ts` |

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
- **Mobile tokenized text**: `apps/mobile/components/TokenizedText.tsx` resolves
  the phonetics display *mode* to off for ineligible languages before layout
  and rendering (in addition to the reading gate), and
  `computeRubyLayout()` refuses ruby mode for them. Without the mode gate, a
  suppressed language keeps the default `ruby` setting, enters ruby layout
  with no readings, and reserves the reading band above every line as
  top-only spacing.
- **Extension**: `apps/chrome-extension/src/transcript-app.tsx` does **not** apply the gate today — same drift.
- **Settings**: the Phonetics section (mode + "show for" scope) is **hidden**
  when `isPhoneticsEligible(l2Code)` is false — web
  `apps/web/src/components/settings/display-settings.tsx`, mobile
  `apps/mobile/components/settings/DisplaySettings.tsx` (2026-12-11). A
  suppressed language has no reading to show, so the controls would be a
  setting that changes nothing; the stored value is left untouched, so
  switching to an eligible L2 restores the user's choice.
- **Rendering**: web builds a flat run of bare `<ruby>` siblings (ADR-0039); mobile uses the native ruby module or the View-column fallback (ADR-0038). Both consume the shared `buildRuby()` output, so a language listed above renders the same reading everywhere.

## Known drifts from this spec (status)

1. **Saved Latin-script words got ruby on mobile and in the extension.** *(Resolved 2026-12-09, item 2.)* The saved-entry reading override (ARCH-017) returned the entry's IPA for a language like French, so a saved word such as *portée* got an IPA reading above it on mobile and on both extension surfaces; web already gated. The reading now comes from the shared `rubyReading()` helper (SPEC-136 decision: gated like every other reading), which suppresses it for phonetics-suppressed languages and keeps the dictionary card's bracketed IPA row. [§ Decisions resolved](#decisions-resolved-2026-12-09) · ARCH-017 helper table.
2. **Hindi was eligible on paper but showed no ruby.** *(Resolved 2026-12-09, items 3–4.)* `hi` is not in `PHONETICS_SUPPRESSED`, but neither the server nor the offline mobile pipeline produced a Devanagari reading, so the gate passed and no ruby rendered. The server now romanizes Hindi (`romanize_hi`, ISO 15919-style) and the offline mobile port ships in `apps/mobile/lib/romanize.ts`, so web, extension, mobile-online and mobile-offline all render the reading (verified live: `/lemmatize-normalized` returns `maiṁ hiṁdī sīkha rahā hūm̐` for the TC-23 sample).
3. **Internal docs described Japanese ruby wrongly.** *(Resolved 2026-12-09.)* [SPEC-055](055-local-tokenizer-testing.md) said "ruby is katakana, not romaji"; [ARCH-030](../arch/030-ruby-text-native-rendering.md) said "word-level for ja". Shipped behavior is hiragana furigana per kanji (see [§ The canonical list](#the-canonical-list)); both docs were corrected.
4. **Mobile was internally inconsistent.** *(Resolved 2026-12-09, item 2; layout mode gate completed 2026-12-14.)* The paginated reader gated phonetics by eligibility; the general `TokenizedText` did not. Both now compute the reading through `rubyReading()`, so the gate is shared. The mode/layout gate was still missing: a suppressed language such as Spanish kept the default `ruby` setting, entered ruby layout, and reserved an empty reading band above every line even though no reading rendered (visible as top-only spacing / thumbnail misalignment). `TokenizedText` and `computeRubyLayout()` now also gate the mode, so suppressed languages use the base leading and reserve no band.
5. **Settings offered the Phonetics controls to every language.** *(Resolved 2026-12-11.)* Both apps' Display section showed "Show phonetics" (reading above the word / replace the word / off) and its "show for" scope for every L2, including Latin-script ones where the render gate suppresses every reading — a control that could not change anything. The section is now hidden unless `isPhoneticsEligible(l2Code)` (§ *How the clients enforce it*); the stored value is preserved for the next eligible language.

## Re-evaluation triggers

Re-open this spec (do not just edit a row) when any of the following happens, because each can change the canonical answer:

- **A new dictionary/pronunciation source ships for another Sinitic (Han) language** — e.g. a CEDICT-like lexicon for `nan`, `hak`, `wuu`, `gan`, `cjy`, or another Han variety. Per-character ruby then needs a decision, not an accidental row.
- **A new romanizer/G2P ships** — e.g. Hebrew, Khmer, Lao, Tibetan, Burmese, or a new ISO table.
- **`PHONETICS_SUPPRESSED` / `isPhoneticsEligible` changes.**
- **The ruby rendering model changes** — e.g. jukugo-level distribution, inline definitions, or a new platform.
- **Product decides saved-word IPA is a feature, not drift** (drift 1 above).

On re-evaluation, update the two tables, note the date and reason in `Last updated`, and update the help docs in the same change.

## Decisions resolved (2026-12-09)

| Question | Decision | Consequence |
|---|---|---|
| **Hindi romanization scheme** | **ISO 15919-style character table**, the same approach as the sibling ISO maps (ISO 9 for Cyrillic, ISO 843 Greek, ISO 9984 Georgian, ISO 9985 Armenian) — not IAST. Transliteration-style, so the inherent vowel is written (`राम → rāma`, `कमल → kamala`); this is not a schwa-deleted pronunciation transcription. | One mapping table and one inherent-vowel algorithm, implemented in `zerotohero-python-server/romanize.py` and ported 1:1 to `apps/mobile/lib/romanize.ts`; online and offline output must be byte-identical. |
| **Saved-word IPA** | **Gated like every other reading.** No carve-out for saved entries. | The ruby reading is `isPhoneticsEligible(l2Code) ? (savedEntryReading(...) ?? token.pronunciation) : null`. The dictionary card's bracketed pronunciation row keeps showing IPA for a saved French word — that is the dictionary surface, not ruby. The help docs stay accurate when they say Latin-script languages show no guides. |

## Implementation plan

Goal: close G5 (Hindi ruby on every client, online and offline) and G6 (saved-word gating on every ruby surface), with the docs updated in the same commit as each behavior change. No new dependencies. Five commit-sized task items; item 3 is in the separate `zerotohero-python-server` repository.

### A. Shared ruby-reading helper — item 1

Today three clients each compute the ruby reading (`savedEntryReading(...) ?? token.pronunciation`) and only web applies the language gate — that is how the saved-word drift happened. One pure, tested helper makes the rule impossible to re-drift.

- `packages/utils/src/pronunciation.ts` — export:
  `rubyReading({ tokenPronunciation, savedEntry, surface, l2Code }): string | null`
  returning `null` when `!isPhoneticsEligible(l2Code)`, otherwise `savedEntryReading({ savedEntry, surface, l2Code }) ?? tokenPronunciation ?? null`.
- `packages/utils/src/index.ts` — re-export it.
- `packages/utils/src/pronunciation.test.ts` — cases: French saved entry with `phonetic_detail.ipa` and `head === surface` → `null`; French token pronunciation → `null`; `fr-CA` (regional code) → `null`; Chinese saved pinyin → pinyin; Hindi token/saved reading → reading; English → `null`; eligible language with no reading → `null`.
- Keep `savedEntryReading` exported — the dictionary-side formatter and the SRS pronunciation rows still use it.

Docs in the same commit: ARCH-017 § "Reading source (ruby phonetics)" gains one sentence: the ruby reading is gated by `isPhoneticsEligible` through the shared helper.

### B. Saved-word gating on all ruby surfaces — item 2

| Client | File | Change |
|---|---|---|
| Web | `apps/web/src/components/token-span.tsx` | Compute `reading` with `rubyReading({...})`; the existing `TokenizedText` eligibility gate stays as defense in depth. |
| Mobile | `apps/mobile/components/TokenizedText.tsx` | Use `rubyReading({...})` in `getTokenEntryData()` — covers subtitles, transcript, notes/EBook reader, review, textbook and word-list surfaces, and both native and View-column ruby paths. |
| Extension transcript | `apps/chrome-extension/src/transcript-app.tsx` | Same replacement in the transcript `TokenSpan`. |
| Extension page tokenizer | `apps/chrome-extension/src/page-content.js` | Same replacement in the page-content token renderer. |
| Extension settings preview | `apps/chrome-extension/src/components/SettingsModal.tsx` | Gate the preview reading with `rubyReading({ savedEntry: undefined, ... })` so the preview obeys the same rule. |

- Rebuild the extension afterwards: `node apps/chrome-extension/build.mjs`, then reload it in `chrome://extensions`.
- **Unchanged on purpose:** the dictionary card / popup pronunciation row (`formatPronunciation` → `entryReading`) still shows IPA for saved French words; `savedEntryReading` itself is untouched; the mobile `PaginatedReader` and web `TokenizedText` eligibility gates stay.
- Verify: a saved French word (*portée*) shows no ruby in web transcript/subtitle/reader, mobile transcript/subtitle/reader, or the extension transcript/page — while its popup still shows the IPA. A saved Chinese/Japanese word still shows its saved reading in ruby.

Docs in the same commit: SPEC-136 drift 1 → resolved; ARCH-017 § Reading source; ARCH-019 § "Hard words only" phonetics note (the eligibility gate is now the shared `rubyReading` helper, not a per-surface decision).

### C. Server Hindi romanization — item 3 (`zerotohero-python-server` repo)

- `romanize.py`:
  - Add a **Devanagari → ISO 15919-style table** and `romanize_hi(text)`.
  - **Algorithm (not a flat char map).** Devanagari has an inherent vowel, so the function is a small state machine: a consonant emits its base plus the inherent `a` *unless* the next code point is the virama (suppress) or a dependent vowel sign (replace the `a` with the sign's vowel). Independent vowels emit their vowel; anusvara/chandrabindu/visarga append after the vowel; non-Devanagari code points (Latin, digits, spaces, danda) pass through unchanged.
  - Register `'hi': romanize_hi` and `'hin': romanize_hi` in `_ROMANIZERS`; `ROMANIZABLE_LANGS` then includes both.
  - Update the module docstring (it currently lists only Cyrillic/Greek/Armenian/Georgian/Korean).
- **Mapping to implement** (the shared source of truth for mobile, item 4):

  | Group | Mapping |
  |---|---|
  | Independent vowels | अ a · आ ā · इ i · ई ī · उ u · ऊ ū · ऋ r̥ · ॠ r̥̄ · ऌ l̥ · ॡ l̥̄ · ए ē · ऐ ai · ओ ō · औ au · ऍ ê · ऑ ô |
  | Dependent vowel signs (matras) | ा ā · ि i · ी ī · ु u · ू ū · ृ r̥ · ॄ r̥̄ · ॢ l̥ · ॣ l̥̄ · े ē · ै ai · ो ō · ौ au · ॅ ê · ॉ ô |
  | Consonants | क ka · ख kha · ग ga · घ gha · ङ ṅa · च ca · छ cha · ज ja · झ jha · ञ ña · ट ṭa · ठ ṭha · ड ḍa · ढ ḍha · ण ṇa · त ta · थ tha · द da · ध dha · न na · प pa · फ pha · ब ba · भ bha · म ma · य ya · र ra · ल la · व va · श śa · ष ṣa · स sa · ह ha · ळ ḷa |
  | Nukta letters | क़ qa · ख़ k͟ha · ग़ ġa · ज़ za · ड़ ṛa · ढ़ ṛha · फ़ fa · य़ ẏa |
  | Signs | ं ṁ · ँ m̐ · ः ḥ · ् suppress inherent vowel · ऽ ʼ · । ॥ and digits pass through |

  Note: the scheme is ISO 15919 for the letters, but "style" is allowed for rare nukta combinations where one glyph sequence does not render — pin whatever is chosen in the parity corpus so both implementations agree.
- `lemmatize_unified.py` needs **no change**: `hi` already routes to `lemmatize_spacy` → `_normalize_spacy` → `_romanize_if_needed`, so tokens start carrying `pronunciation` as soon as `hi` is in `ROMANIZABLE_LANGS`.
- `test_romanize.py` — add the parity corpus and registry assertions:
  `हिन्दी → hindī`, `नमस्ते → namastē`, `भारत → bhārata`, `कृष्ण → kr̥ṣṇa`, `संस्कृतम् → saṁskr̥tam`, `दुःख → duḥkha`, `राम → rāma`, `कमल → kamala`, `ज्ञान → jñāna`, `क्षेत्र → kṣētra`, `बड़ा → baṛā`, `पढ़ना → paṛhanā`; passthrough for mixed text `हिन्दी 123 ABC।`; empty string; `'hi' in ROMANIZABLE_LANGS` and `'hin' in ROMANIZABLE_LANGS`.
- Verify endpoints with `curl` (never start the server): `POST /lemmatize-normalized {text:"हिन्दी", l2:"hi"}` returns `pronunciation: "hindī"`; `GET /lemmatize-video-normalized?video_id=…&lang=hi` returns readings for a video cached before the change — the video cache stores raw lemmatizer output and normalization runs per request (ARCH-034), so **no cache bump is needed**. Do not bump the spaCy cache namespace either: it caches raw `{word,lemma,pos}` before romanization.
- Commit inside `zerotohero-python-server/` (it is an independent repository, gitignored from the monorepo).
- Docs in the same commit: ARCH-016 § Romanization supported-scripts table (+ quick-reference note and remove the "not implemented yet" caveat).

### D. Mobile offline Hindi — item 4 (monorepo)

- `apps/mobile/lib/romanize.ts`: add `HI_MAP` plus the same inherent-vowel state machine (1:1 with the server), register `hi`/`hin`, and update the header comment (currently says ko/ru/bg/uk/el/hy/ka — it already omits `ar`, fix that too).
- `apps/mobile/lib/romanize.test.ts`: duplicate the server Hindi corpus byte-for-byte, plus registry assertions and the mixed-text passthrough case.
- `apps/mobile/lib/tokenizer.ts`: no logic change — `lemmatizeLocal()` romanizes every word for `ROMANIZABLE_LANGS` languages. Update the stale "(ko/ru/bg/uk/el/hy/ka)" comment to include hi and ar.
- Verify offline: airplane mode, Hindi text/subtitle in the reader and video transcript → ruby shows the ISO 15919 reading; punctuation/space tokens stay reading-free; output matches the online corpus.
- Docs in the same commit: ARCH-018 (offline table + "seven romanizable languages" → eight), SPEC-018 Phase 4 (table row and the § "Phase 4 — Offline Pronunciation / Romanization Parity" section), SPEC-055 TC-23 (Hindi now passes with ruby instead of "no ruby row offline"), SPEC-056 pronunciation-coverage language list, SPEC-058 pronunciation-coverage list + its Hindi note.

### E. Cross-platform verification and close-out — item 5

Verification matrix:

| Check | Where | Pass |
|---|---|---|
| Hindi ruby online | web subtitle/transcript, mobile subtitle/transcript, extension transcript + page tokenizer | ISO 15919 reading above each Hindi word (`hindī` style), word-level annotation |
| Hindi ruby offline | mobile airplane mode | byte-identical to the online corpus |
| Hindi replace mode | all three clients | reading replaces the word |
| Diacritic rendering | all three clients, DevTools rendered-fonts / iOS + Android device | every ISO 15919 glyph renders (`ā ī ū ē ō r̥ ṣ ṭ ḍ ṇ ñ ṁ ḥ`); platform fallback is fine, ASCII substitution is not |
| Hard-words scope | all three clients | readings still hidden/showed by the learner's level |
| SRS reading hint | web + mobile review, spell mode | Hindi hints now say "reading starts with" and show the first reading character (the `isPhoneticsEligible` path in SPEC-066 becomes live) |
| Saved French word | all three clients, transcript/subtitle/reader | no ruby; popup dictionary still shows the IPA row |
| Saved Chinese/Japanese word | all three clients | saved-entry reading still wins in ruby |
| Regression | ja / ko / th / ar / ru samples | ruby unchanged; Japanese stays hiragana per kanji; the extension does not double-render a page's own `<ruby>` |
| Cache behaviour | a Hindi video cached before deploy | readings appear after deploy without cache surgery; if not, that is a bug, not a cache-bump task |

Verification record (2026-12-09, all run during the implementation):

| Check | Result |
|---|---|
| Server endpoint (live dev server) | `POST /lemmatize-normalized {text:"मैं हिंदी सीख रहा हूँ।", l2:"hi"}` → `maiṁ hiṁdī sīkha rahā hūm̐`; spaces stay non-word tokens with no pronunciation |
| Server + mobile parity | the same 15-literal Hindi corpus in `test_romanize.py` and `romanize.test.ts`; both pass (`8 passed` server, `8 tests` mobile) |
| Shared gate | `packages/utils` pronunciation tests (28 passed) cover fr/fr-CA/en suppression with a saved IPA entry and eligible saved overrides (ko/zh/hi) |
| Typechecks | `packages/utils`, `apps/web` and `apps/mobile` tsc clean |
| Extension | rebuilt after the gating change (1.0.110.235 → 1.0.110.236); no Hindi-specific extension change needed — server tokens carry the reading |
| ISO 15919 diacritics (web) | rendered in headless Chrome (macOS) with the inherited Devanagari stack + platform fallback: `r̥ l̥ r̥̄ m̐ hūm̐ saṁskr̥tam k͟ha ḥ ṭ ḍ ṇ ṣ ṛ ḷ` — every mark attaches to its base |
| Saved French word (unit level) | `rubyReading({ l2Code: 'fr', savedEntry with phonetic_detail.ipa })` → `null`; the dictionary card's `formatPronunciation` path is untouched |
| **Pending (non-blocking)** | device-level visual check of the ISO diacritics on the mobile ruby stacks (iOS + Android); the mobile path uses bundled Inter + platform fallback |

Close-out (completed in this spec's final commit):
- Help docs: **no language-list change needed** — "other languages written in their own script" already covers Hindi. Re-read [settings](../../packages/docs/content/general/settings.md), [video player](../../packages/docs/content/media/video-player.md) and [reader](../../packages/docs/content/reading/reader.md) to confirm; no wording change was needed, so no i18n regeneration.
- SPEC-136: Hindi row → implemented; drifts 1–4 → resolved; G5–G8 ✅; status → complete; § Files updated.
- `docs/README.md` → SPEC-136 row ✅ Complete.
- ROADMAP → Phase 4 completed bullet added.
- ARCH-017 reading-source sentence now lists `hi` among the lemmatizer-pronunciation languages.

### Task items and commit order

| # | Repo | Commit scope | Docs in the same commit |
|---|---|---|---|
| 1 ✅ | monorepo | `rubyReading` helper + tests + export | — (helper only; the arch note lands with adoption) |
| 2 ✅ | monorepo | saved-reading gating on web/mobile/extension (+ extension rebuild) | SPEC-136 drift 1, ARCH-017, ARCH-019 |
| 3 ✅ | python-server | Hindi `romanize.py` + tests | ARCH-016 |
| 4 ✅ | monorepo | mobile offline Hindi + tests | ARCH-018, SPEC-018, SPEC-055, SPEC-056, SPEC-058 |
| 5 ✅ | monorepo | verification + close-out docs only | SPEC-136 final, README, ROADMAP, ARCH-017 |

Items 3 and 4 are independent (server first or mobile first both work; online clients pick up the server reading with no client deploy). Item 1 blocks item 2. The Hindi map in items 3 and 4 must be written once and copied byte-for-byte, with the duplicate corpus proving parity.

### Risks and rollback

- **ISO 15919 diacritics** may fall back or mis-render in some ruby stacks (especially `r̥`, which uses combining ring below). Fix the rendering/fallback; do not simplify the scheme silently.
- **Saved-word gating** intentionally removes ruby that some saved Latin-script words show today. Rollback is one helper + its call sites (item 2).
- **Transliteration vs pronunciation**: `कमल → kamala` (inherent vowel written) can look odd to a learner expecting the spoken *kamal*. That is inherent to the chosen ISO 15919-style scheme; a pronunciation-oriented change would be a new decision, not a bug fix.
- **Extension page tokenizer** keeps already-tokenized blocks until the page is re-tokenized — refresh, don't add cache logic.

## Acceptance criteria

| # | Criterion | State |
|---|---|---|
| G1 | Every language that renders ruby today is in the canonical table, with its reading, attachment and source. | ✅ |
| G2 | Every language that never renders ruby is in the no-ruby list, with the reason. | ✅ |
| G3 | The help docs name the languages in plain language (no "ruby", no code, no implementation detail) and match the tables. | ✅ |
| G4 | Internal docs no longer claim Japanese ruby is katakana or word-level. | ✅ |
| G5 | Hindi shows ruby on web, mobile (online **and** offline) and the extension. | ✅ (items 3–4; server endpoint verified live) |
| G6 | Saved-word readings obey the language gate on web, mobile and the extension; the dictionary card's pronunciation row is unchanged. | ✅ (item 2) |
| G7 | All three clients compute the ruby reading through one shared helper, so the gate cannot drift per client again. | ✅ (items 1–2) |
| G8 | The docs listed in the plan are updated in the same commits, and this spec's tables/status reflect reality when the work lands. | ✅ (items 1–5) |

## Open questions

- None blocking — both decisions are made and shipped. Remaining verification only: the **device-level visual check of the ISO 15919 diacritics** on the mobile ruby stacks (iOS + Android). Web was verified in headless Chrome on macOS and every mark attaches (see § Verification record); the mobile reading path uses bundled Inter plus the platform fallback, so a spot-check on a device is worthwhile but not a code change.
- The help docs deliberately keep the generic "other languages written in their own script" wording rather than naming Hindi; it is already accurate and avoids a list that would need maintenance.

## Files

| Path | Role |
|---|---|
| `packages/utils/src/language.ts` | `PHONETICS_SUPPRESSED` + `isPhoneticsEligible` — the language gate |
| `packages/utils/src/pronunciation.ts` | `entryReading()` precedence, `savedEntryReading()` override and `rubyReading()` — the one gated reading used by every ruby surface |
| `packages/utils/src/furigana.ts` | `buildRuby()` + `katakanaToHiragana()` — reading attachment (per kanji / per character / per word) |
| `zerotohero-python-server/romanize.py` | Server romanization; Hindi maps + `romanize_hi()` state machine |
| `zerotohero-python-server/test_romanize.py` | Server romanization parity corpus (incl. the Hindi corpus) |
| `apps/mobile/lib/romanize.ts` | Offline romanization port, incl. the Hindi state machine |
| `apps/mobile/lib/romanize.test.ts` | Offline parity corpus (incl. the Hindi corpus) |
| `apps/web/src/components/tokenized-text.tsx` | Web eligibility gate |
| `apps/web/src/components/token-span.tsx` | Web ruby build + saved-word reading via `rubyReading()` |
| `apps/mobile/components/TokenizedText.tsx` | Mobile ruby build + saved-word reading via `rubyReading()` |
| `apps/mobile/components/reader/PaginatedReader.tsx` | Mobile reader eligibility gate |
| `apps/chrome-extension/src/transcript-app.tsx` | Extension transcript ruby build + saved-word reading via `rubyReading()` |
| `apps/chrome-extension/src/page-content.js` | Extension page-tokenizer ruby build + saved-word reading via `rubyReading()` |
| `apps/chrome-extension/src/components/SettingsModal.tsx` | Extension settings preview via `rubyReading()` |
| `packages/docs/content/general/settings.md`, `media/video-player.md`, `reading/reader.md` | User-facing statement of the list |
