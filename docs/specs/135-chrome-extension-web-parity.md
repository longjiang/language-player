# SPEC-135 — Chrome Extension Web-Parity Catch-Up

> ADR-0068 and [SPEC-155](../specs/155-settings-fields.md) govern V2 field writes. Whole-object PUT and row LWW below describe legacy clients only.

> **Implemented follow-on (release verification pending):** [SPEC-153](153-saved-word-context-sources.md) governs navigable saved-word source identifiers, unified attribution cards, legacy resolution and occurrence identity migration.

## Metadata

- **Spec ID**: SPEC-135
- **Feature**: Bring the Chrome extension (`apps/chrome-extension`) to parity with the web app on every surface it implements — token popup dictionary, subtitle/transcript side panel, page tokenizer/reader, page translation, saved words, settings, Pro/auth — closing the behaviors web and mobile shipped between 2026-09-02 and 2026-12-09 that the extension did not receive.
- **Status**: implemented (2026-12-09) — all 36 items shipped except EXT-24/EXT-33, deferred by product decision; manual browser verification pending
- **Created**: 2026-12-09
- **ROADMAP Phase**: Phase 4 (Dictionary) plus a new cross-cutting *Chrome extension parity* workstream (ROADMAP row added with the first implementation commit)
- **Governing decisions**: [SPEC-086 §Web-parity contract](086-chrome-extension-side-panel-redesign.md#web-parity-contract) — the rule this spec enforces; [ARCH-019](../arch/019-chrome-extension-architecture.md) (extension as-built); [ARCH-007](../arch/007-nextjs-dictionary-architecture.md) §Popup Entry Selection; [ARCH-016](../arch/016-server-tokenization.md) (`lemmas[]`); [ARCH-017](../arch/017-tokenization-batch-lookup-pipeline.md) (batch tokenize + lookup); [ARCH-014](../arch/014-saved-words-data-flow.md) (saved words); ADR-0015 (settings), ADR-0019 (script conversion at render), ADR-0034 (Pro gating), ADR-0046 (China-blocked hosts), ADR-0059 (phonetic typeface)
- **Related specs**: SPEC-021, 033, 035, 053, 062, 075, 080, 086, 091, 094, 104, 109, 112, 114, 121, 124, 125, 126, 131, 132, 133, 134
- **Supersedes (for the extension only)**: nothing — the five specs that excluded the extension (SPEC-125, SPEC-132, SPEC-035, SPEC-094, SPEC-104) were revised on 2026-12-09 to put it in scope (commit `fb714ed62`), so this spec adds the implementation instead of overriding them. See [§ Scope revisions](#scope-revisions-2026-12-09-and-remaining-doc-corrections).

## Overview

The Chrome extension ships independently: it has no `package.json`, is bundled on demand by `node apps/chrome-extension/build.mjs`, and loads in Chrome stores as a separate release. SPEC-086 set the rule for it — *"Match the web component's data transformation, cache key, API request shape, authentication behavior, Pro gating, persistence, route construction, and i18n key selection. A visually similar extension-only shortcut is not parity."* — and named the web sources of truth.

Since SPEC-086 shipped, web and mobile kept moving. Some extension work was deliberately deferred with an exclusion note; some simply never happened. The result is a surface that still looks like web but quietly behaves differently, and the drift is now user-visible:

- **The reported case.** French `fréquente` lemmatizes to two different words — `fréquent` (adjective) and `fréquenter` (verb). Commit `e8e609a3d` (SPEC-132, 2026-12-08) made web and mobile look up **every** lemma analysis and render them in the tokenizer's order, with the clicked surface form last (SPEC-125). The extension still stops at the **first** lookup text that returns entries, so `fréquenter` is never queried and the reading the learner wanted never appears. SPEC-132's non-goals explicitly excluded the extension.
- **The same class, found by audit.** 36 gaps across seven workstreams (below), including two that affect paying users' state and money-adjacent promises: a failed subscription check downgrades a Pro learner to free, and a failed saved-word `PUT` is silently lost.

This spec is the consolidation of a full read-only audit of the extension against current web source at `ed8a6b389` (2026-12-09). It is **spec only**: no code changes are included. Its job is to (a) record every gap with evidence and provenance, (b) state the required behavior so an implementer does not have to re-derive it from the web diff, and (c) sequence the work by user impact.

**Scope first (2026-12-09).** The five specs that described behavior while excluding the extension — SPEC-125, SPEC-132, SPEC-035, SPEC-094 and SPEC-104 — were revised in commit `fb714ed62` to include it as a pending surface and to point here for the implementation. Their scope, behavior, acceptance and implementation sections now carry the extension; nothing in them contradicts this spec. The remaining work is implementation, tracked below.

## Audit method and evidence standard

Four independent read-only sweeps were run at `ed8a6b389` (2026-12-09), then de-duplicated and spot-checked against source by the author:

| Sweep | What it covered | Method |
|---|---|---|
| A — Popup dictionary | `apps/web/src/components/dictionary-popup.tsx`, `dictionary-entry-card.tsx`, AI surfaces ↔ `DictionaryCard.tsx`, `DictionaryModal.tsx`, `page-dictionary-frame.tsx`, `lookup-cache.ts` | End-to-end read of both lookup paths, the shared helpers they call, and the producer that seeds the iframe |
| B — Reading surfaces | web subtitle/transcript + `tokenized-text.tsx` + quick gloss + page reader ↔ `transcript-app.tsx`, `page-content.js`, `content-entry.js`, `quick-gloss.ts`, `PageTranslationPanel.tsx` | Semantic diff of the token pipeline, ruby/phonetics, translation, and settings application |
| C — Saved words, settings, Pro, auth | web saved-words provider/save button/settings/Pro providers ↔ `SavedWordsProvider.tsx`, `saved-words.ts`, `SettingsModal.tsx`, `ProBanner.tsx`, `use-subscription.ts`, `auth.ts` | Semantic diff + storage-key and endpoint tracing |
| D — History and specs | `git log --since=2026-09-01` over `apps/web`, `apps/mobile`, `packages/*` (694 commits); keyword search of `docs/specs/`, `docs/adr/`, `docs/arch/` for extension exclusions | Read the introduction commit for each candidate feature, then grep the extension for the equivalent helper/control |

Rules used for the register:

- Every row cites **provenance** (spec and/or commit) and **evidence** on both sides. Line numbers are as of `ed8a6b389`.
- Severity: **High** = wrong/absent behavior on a core promise, or lost user state/entitlement; **Medium** = a shipped control or feature that visibly does less than web; **Low** = polish, edge, or cosmetic.
- The audit was **static** (no extension build, no browser session). Rows whose user-visible severity depends on runtime behavior are flagged under *Unverified claims to reproduce before fixing* in the verification plan; they must be reproduced through the logging required by this spec before the fix is written.
- "Web" is the parity target (mobile is corroborating evidence). The extension is not required to adopt web-only surfaces — those are in [§ Non-goals](#non-goals-and-retained-divergences).

## Baseline — verified at parity (not gaps)

These were checked and are already correct. They are recorded so the implementation does not "fix" them and so review can distinguish drift from deliberate design.

- **Batch tokenization and dictionary pre-fetch (ARCH-017).** The extension queues every lemma **and** the surface form for `/lemmatize-normalized/batch` and `/dictionary/lookup-batch`, with debounce, in-flight dedupe, LRU, negative caching and per-word retry (`transcript-app.tsx:156-180`, `lookup-cache.ts:46-71`, `page-content.js:254-293`). The *data* for parity already exists — the popup discards it (EXT-1).
- **Cache-first popup paint.** The iframe receives the producer's pre-warmed entry groups (`cachedEntries` / `cachedL1Entries`) and seeds its own module cache before render (`page-dictionary-frame.tsx:240-250`, `lookup-cache.ts:33-71`).
- **Phonetic typeface (SPEC-131).** The dictionary card uses `formatPronunciation`, the vendored LP Phonetic face and `lang`/`dir="ltr"` on the card reading (`DictionaryCard.tsx:990-996`, `page-dictionary.css:222-238`).
- **Level badges / frequency bands (SPEC-124)** come from the same shared `formatProficiencyLevel`/`shouldShowLevel` helpers and the same payload on both sides.
- **Free transcript gate (ADR-0034 + SPEC-134).** `FREE_TRANSCRIPT_LINES = 10`, in-flow end-of-list banner, pulsing CTA at the last free line (`transcript-app.tsx:30,779,817-827`).
- **Unified Pro banner (SPEC-134)** and the sale line (`ProBanner.tsx`, `use-featured-coupon.ts`) match web; no hand-rolled upsell remains.
- **Auth/session.** Flask login → Supabase JWT, single-flight refresh with rotation guards, retry-once on 401, best-effort logout (`auth.ts:95-276`). Registration, email verification and password reset are deliberately delegated to the website (documented in ARCH-019).
- **Saved-word record schema, endpoints and quick-gloss precedence.** `{id, forms, date, context, instances}`; `PUT/DELETE/GET /saved-words`; saved-entry-by-id first, then cached match; L1 definition fetch via `/dictionary/lookup` with `pickSavedEntry` preference. The suspected `lemmas[0]` gloss bug is **not** a bug — web makes the identical choice (`token-span.tsx:199`).
- **HTML-entity decoding (SPEC-091)**, lazy ±15-line tokenization windows, translation laziness/retry-on-scroll semantics, page-translation block batching and sentence highlight, page tokenizer's `<ruby>` strip/restore and SPA rescue.
- **Documented intentional absences:** Review/SRS, subtitle-search panel, whole-video token cache, playback controls requiring a native player (captions-display-as, auto-pause, karaoke controls), shelf/book/image limits, reader app, textbook/grammar surfaces, admin. See [§ Non-goals](#non-goals-and-retained-divergences).

## Gap register

36 gaps, grouped by workstream. Each row: **ID**, gap, severity, provenance, evidence (web → extension). Detail follows for every P0/P1 row.

### WS-1 — Dictionary lookup semantics

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-1** | Popup renders only the **first** lookup text that produces entries; every other lemma analysis and the clicked surface form's own entries are dropped | **High** | SPEC-125 `a1764fcbd`; SPEC-132 `e8e609a3d` (extension explicitly excluded) | web builds `[...lemmas, token.text]` and merges all groups (`dictionary-popup.tsx:326-331,341-354,407-413`, `packages/utils/src/popup-entries.ts:32-49`) → ext picks the same `texts` list (`DictionaryCard.tsx:720-723`) then `break`s on the first cache hit (`:742`) and the first network hit (`:763`); local dedupe only inside that one group (`:771-777`) |
| **EXT-2** | No exact batch fallback for unseeded texts, and the rich chain (exact → lemma → fuzzy → LLM) runs on **every** candidate text until a hit — so an alternate analysis can trigger fuzzy/LLM generation | **High** | SPEC-132 §Decision + G3; ARCH-017 §Layer 2 | web: exact `/dictionary/lookup-batch` for missing texts, rich chain for the primary analysis only (`dictionary-popup.tsx:356-405`), negative cache in `packages/utils/src/dictionary-cache.ts:248-261` → ext: no `bulkLookupWords` in the card (import at `DictionaryCard.tsx:18` only `get/set`), each text goes through the rich `/dictionary/lookup` (`:746-769`, `fetchEntries` `:85-100`) |
| **EXT-3** | L1 ≠ en: only the first group is translated, and a partially warm L1 cache is never completed | **Medium** | SPEC-132 §Decision (non-English L1); SPEC-125 §Web 4 | web translates every group that contributed cards, skips only when every displayed id is cached, swaps by id (`dictionary-popup.tsx:415-450`) → ext translates one text and `break`s (`DictionaryCard.tsx:793-824`); if *any* cached L1 exists it renders the partial set and never fetches the rest (`:796-803`) |
| **EXT-4** | No `POPUP-LOOKUP` parity log (`word`, `lemmas`, `pron`, per-text `groups`, `primary`, `surface`) | **Low** | SPEC-125 G6 / SPEC-132 G8 | web `dictionary-popup.tsx:413` → ext only `[DICT] lookup first paint {cacheHit,l1,entries,ms}` (`DictionaryCard.tsx:785-790`); producers log a group count (`page-content.js:710-711`) |

### WS-2 — Paid state and data integrity

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-5** | A failed subscription check downgrades a Pro learner to free; there is no cached last-known plan and four independent hook instances | **High** | SPEC-053:322-356 ("Only an authoritative server answer changes plan state"); ARCH-019:1336-1339 claims parity | web uses shared `classifySubscriptionResponse` and keeps the previous value on `failed` (`apps/web/src/providers/subscription-provider.tsx:57-73`; `packages/utils/src/subscription-check.ts:25`) → ext `authorizedFetch` null → `resetState()`, initial `isPro=false`, no classifier, no cache (`use-subscription.ts:44-78`); hook instantiated at `transcript-app.tsx:560,924` and `page-dictionary-frame.tsx:91,118` |
| **EXT-6** | Saved-word writes are not failure-safe: a failed `PUT` is logged and dropped, no pending-op queue or retry, hydration does not replay pending ops | **High** | SPEC-062 (Phase 2 "same optimistic + retry pattern as web/mobile") | web: `pendingOpKey`/`flushPendingOps` + persisted queue + 10 s retry (`apps/web/src/hooks/use-saved-words.ts:69-90,133-246`; `packages/utils/src/saved-words-sync.ts`) → ext: optimistic `setSavedWords`, `if (!merged) return;` (`SavedWordsProvider.tsx:194-220`), `PUT` failure → `null` then logged (`saved-words.ts:31-52`) |
| **EXT-7** | Saved-word highlight/quick gloss do not react to save/unsave or login/logout on the transcript and page reader — three contexts hold separate caches | **High** | SPEC-062 root causes 2/4; ARCH-019:636 claims a refresh "shortly after" | web: one provider → instant re-render (`tokenized-text.tsx:308`, `save-button.tsx:76`) → ext: popup iframe has its own `SavedWordsProvider` (`page-dictionary-frame.tsx:96,282-307`), side panel another (`sidepanel.tsx:757`), the page reads `/saved-words` only at init and 800 ms after a click and never listens for `lpv_auth` (`page-content.js:295-319,738,1341-1385`) |

### WS-3 — Reading-surface rendering and settings

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-8** | "Show phonetics: Above / **Replace** / Off" — Replace behaves as Above; nothing consumes `phoneticsMode` | **High** | SPEC-086 §4.2:255-268 | web replaces the word with its reading (ja kana exemption, katakana→hiragana) (`token-span.tsx:535-540`) → ext stores `phoneticsMode` and derives only `showPhonetics: mode !== 'off'` (`SettingsModal.tsx:169-171,331-336`); consumers elsewhere: none (grep) |
| **EXT-9** | L2 tokens, ruby and containers carry no `lang`/`dir`; L1 translation lines are untagged, so CJK regional glyph variants are unguaranteed and RTL L2 lines can be visually reordered | **High** (RTL) / Medium (CJK) | SPEC-080 Rules 8/10; ADR-0019 | web tags every container/word/`<rt>` and the translation column (`tokenized-text.tsx:311-312,1021-1045`, `token-span.tsx:560,583`, `text-action-menu.tsx:156-166`) → ext transcript line `lang` missing (`transcript-app.tsx:204-208`), word/ruby untagged (`:344-357`), translation untagged (`:476-478`), page tokens untagged (`page-content.js:425-481`), panel document fixed `lang="en"` (`sidepanel.html:4`) |
| **EXT-10** | Typeface, real text size (16–36 px), translation size and leading are written by Settings but read by nobody; the preview does not render tokens/ruby | **High** | SPEC-086 §4.2:255-268, §638 | web applies `typeFace`/`leading`/zoom-derived size to `TokenizedText` and translation-size ratio to the translation column (`tokenized-text.tsx:329-343`, `text-action-menu.tsx:173-183`) → ext writes `typeFace/textSizePx/translationSize/leading` (`SettingsModal.tsx:159-172,314-327`), readers load only a 5-step `textScale` (`transcript-app.tsx:579-616,930-938`), CSS is fixed `14px`-based (`content.css:313-318,391-396,418-424`), preview is a plain `<p>` (`SettingsModal.tsx:296-297`) |
| **EXT-11** | Traditional/simplified preference is not applied to reading text (only the dictionary head swaps its `alternate`) | **Medium** | ADR-0019; web commits `cecec8efa`, `b6ff23014` | web converts each Han token at render (`token-span.tsx:267-302`) → ext only `DictionaryCard.tsx:334-355`; no conversion in `transcript-app.tsx` / `page-content.js` |
| **EXT-12** | Saved multi-token phrases are never merged, so phrase highlight and phrase gloss do not fire | **Medium** | SPEC-033 cross-boundary retokenization; commit `5c0997e45` | web `splitPhraseTokens` + fragment re-lemmatize + `mergePhraseTokens` with candidates from saved forms (`tokenized-text.tsx:435-530`, `use-highlight-forms.ts:23-44`) → ext has no phrase split/merge and matches one token only (`quick-gloss.ts:63-74`, `page-content.js:373-424`) |
| **EXT-13** | Translation surface lacks per-line skeleton, error banner + retry, response-length validation, and term emphasis | **Medium** | SPEC-021 §Pattern 2 | web `use-subtitle-translation.ts:28-36,78-121`, `subtitle-display.tsx:670-736` → ext `use-translate-lines.ts:69-116` (catch only `logwarn`; partial arrays marked fetched at `:95-108`) |
| **EXT-14** | Token popup context is the whole cue, not the containing sentence | **Medium-Low** | web `sentenceForToken`; SPEC-125 context semantics | web `tokenized-text.tsx:862-895` → ext `transcript-app.tsx:664` (`contextText: cue.text`) |
| **EXT-15** | Line action menu lacks "Translate" and speak-stop toggle | **Low-Med** | SPEC-021 §Pattern 4 | web `text-action-menu.tsx:241-247` → ext `transcript-app.tsx:488-504` |
| **EXT-16** | Saved-entry reading override not applied to ruby | **Low-Med** | ARCH-017:517-529 | web `token-span.tsx:340-350` → ext `transcript-app.tsx:317-340`, `page-content.js:439-460` |
| **EXT-17** | Quick-gloss fallback order is surface-first; web is lemma-first | **Low** | parity of `token-span.tsx` | web `token-span.tsx:304-317` → ext `quick-gloss.ts:92` |
| **EXT-18** | Page reader: translation sentence highlights only on lookup, not hover; no per-block action menu | **Low-Med** | web `reader-block.tsx:99-146`, `sentence-highlight.tsx:27-50` | ext `PageTranslationPanel.tsx:282-303` (hover state only from lookup), no block menu |
| **EXT-19** | Defaults diverge: translation off (web on), smooth scroll on (web off) — undocumented | **Low** | shared defaults | `packages/shared/src/types.ts:1064,1084` → `SettingsModal.tsx:41-44`, `extension-settings.ts:26-28` |
| **EXT-20** | "Hard words only" level comes from a manual local value, not the learner's tracked progress | **Low** | web `use-progress.ts:45-55` | ext level written only by `AccountModal.tsx:49-55`, read at `transcript-app.tsx:589-591`, `page-content.js:1173-1174` |
| **EXT-21** | Page tokenizer prefetch bypasses the shared queue (no negative cache, no in-flight dedupe, failed batch dropped) | **Low** | ARCH-017 §Layer 2 | `page-content.js:266-293` vs `enqueueLookupWords` used by the transcript path |

### WS-4 — AI explanation

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-22** | AI explanation is one-shot, non-streaming; no chat transcript, free-form question, history, regenerate or copy; presets never retire | **High** | SPEC-035 §§Behavior/Multi-turn/Presets; ARCH-019:553 claims streaming | web streams via `useStreamingExplanation` → `/chatgpt/stream`, has input/history/regenerate/copy (`ai-explanation.tsx:8,294,830-855,1228-1255`, `packages/api-client/src/chat.ts:85`) → ext single `POST /chatgpt` per action, each answer replaces the last, six always-rendered buttons (`DictionaryCard.tsx:867-875,964-972,1090-1104`) |
| **EXT-23** | AI prompt is hand-assembled: `$l1Name$`/`$l2Name$` are never passed (prompt contains **"undefined"**), no code-tick formatting contract, morphology decision uses the regional code | **Medium** | SPEC-035 §Shared assembly `dc0125840` | web `buildWordExplainPrompt` with real names + ticks (`ai-explanation.tsx:444-537`, `packages/utils/src/ai-prompts.ts:64-92`) → ext `DictionaryCard.tsx:848-875` using optional props that the only mount never passes (`DictionaryModal.tsx:56-71`, `page-dictionary-frame.tsx:97-112`); `t()` stringifies `undefined` (`i18n.js:100-118`) |
| **EXT-24** | "Examples from Videos": 5 flat lines instead of 50 structured, playable examples; searches the lemma only | **Medium** | SPEC-035 §Examples from Videos:221-260 | web `limit=50&context=3`, head+script+inflection terms, structured pattern/chips/player (`ai-explanation.tsx:674-776`, shared `packages/utils/src/subs-ai-examples.ts:29-31`) → ext `limit=5&context=2`, lemma only, plain text prompt (`DictionaryCard.tsx:914-931`) |
| **EXT-25** | AI reply and context sentence are inert: backticked L2 words are not tappable, the context sentence is plain text with no "Ask AI" action, and there is no selection tooltip (`Copy / Read aloud / Look up`) or `/extract-phrases` phrase cards | **Medium** | SPEC-035 backtick contract; SPEC-033 rev.; SPEC-036:21 | web `MarkdownExplanation` → `TokenizedText`, tokenized context card + `TextActionMenu`, `SelectionTooltip`, phrase cards (`ai-explanation.tsx:1123`, `dictionary-popup.tsx:73-129,238-312,663-716`, `selection-tooltip.tsx:24-77`) → ext `Markdown.tsx:20-21` renders inline code as `<code>`, `DictionaryCard.tsx:289` renders `<p>`, selection opens the modal immediately (`use-selection-popup.ts:17-33`) |

### WS-5 — Entry card and popup chrome

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-26** | No External Search panel (Wikipedia/Wiktionary/Jisho/汉典/Baidu/Bing…), no copy-surface-form button | **Medium** | SPEC-094 (complete 2026-09-07) | web `ExternalSearch` + `buildImageSearchUrls`/`EXTERNAL_SEARCH_GROUP_TITLES` (`dictionary-popup.tsx:661-716`, `packages/shared/src/external-search.ts`), header copy at `:170-178,577-585` → ext no import/key; only two hardcoded image links (`DictionaryCard.tsx:566,1052-1062`) |
| **EXT-27** | Image search is unscoped Google-only; ADR-0046 requires Bing first and an L2-scoped term | **Medium** | ADR-0046:390-394 (documented, still open) | shared `buildImageSearchUrls(term, l2)` (`external-search.ts:127`), web `dictionary-entry-card.tsx:329-330` → ext `https://www.google.com/search?tbm=isch&q=<head>` at `DictionaryCard.tsx:566,1053` (dead link in mainland China, wrong-language images elsewhere) |
| **EXT-28** | Entry route hand-built (no CEDICT comma→`~`), source label untranslated, match-type unstyled, dialog vertically centred so it reflows as cards arrive | **Low** | web `entry-route.ts:18-27`; ARCH-019:923-927 claims top anchoring | web `buildEntryRoute()` (`dictionary-popup.tsx:560-562`), source-label map + amber badge (`dictionary-entry-card.tsx:322-375`), `POPUP_TOP` anchoring (`dictionary-popup.tsx:55-58,199-220`) → ext inline URL (`DictionaryCard.tsx:327`), raw source (`:561`), plain match type (`:562-564`), centred backdrop (`page-dictionary.css:50-63`) |
| **EXT-29** | Saved-word context playback missing; saved words whose entry id is not in the token's lookup render as "not saved" with no repair path | **Low-Med** | SPEC-066; SPEC-062 legacy-data handling | web plays back at the saved timestamp (`dictionary-entry-card.tsx:245-293`) and resolves/warns unmatched saves (`dictionary-popup.tsx:468-540,751-790`) → ext static icon + label (`DictionaryCard.tsx:536-558`), plain id match (`:357`) |

### WS-6 — Settings and account

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-30** | Settings are global (web moved translation/phonetics/TTS to per-L2 on 2026-09-11) and are not synced to `/user-settings` | **Medium** | SPEC-086 §4.1:242 requires the sync; commits `2e5668955`, `31e0e891d` | web `L2Settings` (`packages/shared/src/types.ts:960-1034`), hydrate + debounced `PUT /user-settings` (`apps/web/src/hooks/use-settings.ts:57-58,117`) → ext one global blob (`SettingsModal.tsx:41-44,154-172`, `extension-settings.ts:19-33`; comment "the extension has no backend sync" `:1-9`) |
| **EXT-31** | Applicable display controls missing entirely: interlinear gloss, quiz mode, hanja/hán tự (byeonggi), character-set preference | **Medium** | SPEC-086 §4.2; ADR-0019 | web `display-settings.tsx:264-318`, `token-span.tsx:367-408` → ext `SettingsModal.tsx:26,285-341` has Display/Playback/Speech only |
| **EXT-32** | Settings search uses a hardcoded term list; no no-results/clear-search. Promo dismissals are not account-scoped and survive logout; unconfirmed-email login shows an opaque error | **Low** | SPEC-086:241; SPEC-133 §9.5; ADR-0023 | web shared `SETTINGS_SEARCH_KEYS` + no-results (`settings/settings-list.tsx:10,45-58,122-146`), account-keyed dismissal (`use-promo-dismissal.ts:17-27`), `email_not_confirmed` mapping (`app/(public)/login/page.tsx:36-44`) → ext `SettingsModal.tsx:46-56,209-214`, global dismissal key (`promo-dismissals.ts:21-35,62-76`), raw error (`UserMenu.tsx:74-120`) |
| **EXT-33** | Word-examples entitlement differs: Pro gets 5 raw lines (web 50 structured), free gets none in-extension | **Medium-Low** (product decision) | SPEC-035:234-247; AGENTS.md pricing (free 5 examples) | web free 5 / Pro 50 (`subs-search-results.tsx:72,267-268`), structured examples (`ai-explanation.tsx:674-776`) → ext `limit=5` Pro-only (`DictionaryCard.tsx:82,909-931`) |
| **EXT-34** | No saved-words list / manage / clear surface or hand-off entry | **Low-Med** | SPEC-126 (no extension scope stated) | web UserMenu link + `saved-words` page (`user-menu.tsx:93,164`, `saved-words/page.tsx:45-51`) → ext `UserMenu.tsx:63-69` has no item; `AccountModal.tsx:123` links only "My activities" |

### WS-7 — Fonts and speech assets

| ID | Gap | Sev | Provenance | Evidence |
|---|---|---|---|---|
| **EXT-35** | Rare Han codepoints outside system fonts render as blank gaps (no `/glyph-font` subset + chip fallback) | **Medium** | SPEC-104 (surfaces "web and mobile") | web `RareGlyphText` in token spans + provider (`token-span.tsx:439,559-592`, `rare-glyph-text.tsx`, `providers/rare-glyph-provider.tsx`), shared `packages/shared/src/rare-glyphs.ts:21-93` → ext no reference; `fonts/` ships only LP Phonetic |
| **EXT-36** | TTS uses the stored voice or raw `utterance.lang` (no quality-ranked `pickBestVoice`), default rate 0.75 vs web 1.0; per-script L2 font stacks missing | **Low-Med** | ARCH-031; SPEC-080 Rule 9 (`3d2372980`) | shared `voice-selection.ts:188,213`, web `use-speech.ts:77-109` → ext `extension-settings.ts:72-87` (no ranking), `:26-33` (rate 0.75); `content.css` has no `[lang]` script stacks |

## Priority and phasing

Priority is by user impact, not by effort. Each phase ends with the build + permission checks and its acceptance criteria met.

| Phase | IDs | Why this order | Exit criteria |
|---|---|---|---|
| **P0 — Paid state and data integrity** | EXT-5, EXT-6, EXT-7 | These affect paying learners and lose user data. They are also small, self-contained changes with a shared-utility precedent on web/mobile. | AC-5, AC-6, AC-7 pass; manual offline checks reproduce the fixed behavior |
| **P1 — The shipped-behavior bugs** | EXT-1, EXT-2, EXT-3, EXT-4, EXT-8, EXT-9, EXT-10, EXT-23 | EXT-1 is the reported defect and the SPEC-125/132 deferral; EXT-8/9/10 are settings that currently lie about what they do. EXT-23 is a one-line-class prompt bug. | AC-1..AC-4, AC-8..AC-10, AC-23 pass |
| **P2 — Parity features** | EXT-11, EXT-12, EXT-13, EXT-14, EXT-22, EXT-24, EXT-25, EXT-26, EXT-27, EXT-30, EXT-33, EXT-35 | Web features the extension is visibly missing, or contract items SPEC-086 already promises. EXT-33 needs a product decision first. | AC-11..AC-14, AC-22, AC-24..AC-27, AC-29, AC-32, AC-34 pass |
| **P3 — Polish and decisions** | EXT-15..EXT-21, EXT-28, EXT-29, EXT-31, EXT-32, EXT-34, EXT-36 | Cosmetic/edge behavior, or items that need an explicit scope decision (EXT-31, EXT-34). | The listed ACs pass, or the item is recorded as a retained divergence in ARCH-019 |

## Required behavior (P0/P1 detail)

The detail below is the contract. An implementer should not need the web diff to interpret it; where the web has a rule, that rule is the requirement.

### EXT-1 — Look up every lemma analysis and then the surface form

**Current:** `DictionaryCard.search()` builds the correct text list but stops at the first text that returns entries (cache pass `break` at `DictionaryCard.tsx:742`; cold pass `break` at `:763`), then renders that one group. This is exactly the pre-SPEC-132 web behavior.

**Required:** one entry group per lookup text, merged in the tokenizer's order.

1. **Texts.** `unique([...token.lemmas.map(l => l.lemma).filter(Boolean), token.text])`. `lemma[0]` is the primary analysis (ARCH-016); the surface form is last (SPEC-125).
2. **Cache pass, no short-circuit.** For every text read the shared batch cache under `baseCode(l2Code)` (the key the producers write) and the mounted code (parity with web). Store per-text arrays; a missing text yields an empty group, not a stop.
3. **Exact batch for misses.** One `bulkLookupWords` call for the texts still empty (`@langplayer/utils`, already negative-caches an authoritative miss). Secondary analyses are **exact-only** (SPEC-132 G3).
4. **Rich chain on the primary only.** When the primary analysis still has no entries, run the existing rich lookup (`/dictionary/lookup`, exact → lemma → fuzzy → LLM, with `l1` translation) for that text alone. No fuzzy/LLM for secondary analyses or for the surface form.
5. **Ordering and dedupe.** Merge with `mergePopupEntryGroups(groups)` from `@langplayer/utils` — lemma order preserved, surface group last, deduped by `entry.id`, entries without an id kept. Do not hand-roll the merge (this is the helper SPEC-132 added so web/mobile/extension cannot drift).
6. **`match_type`.** Stamp `exact` for the surface group's entries and `lemma` otherwise (as today), after the merge so a deduped entry keeps its first (lemma) card's stamp.
7. **L1 ≠ en.** Translate every group that contributed cards, by entry id, without blocking first paint; skip the request when every displayed id is already in the L1 cache; complete a partially warm cache instead of rendering it partially translated (EXT-3).
8. **Logging.** One `POPUP-LOOKUP` info line per open with `word`, `primary`, `lemmas`, `pron`, `groups` (per text: entry ids and heads), the merged list, and `surface` — the same fields web logs (`dictionary-popup.tsx:413`).

**Acceptance (AC-1..AC-4):** French `fréquente` renders `fréquent` then `fréquenter` then the surface form's own entries; `liasse` renders `lier` then `liasse`; `mètres` (lemmas `mètre`, `métrer`) renders `mètre`, `métrer`, `mètres` in that order with no duplicate card; a secondary analysis with no exact head adds nothing and makes no LLM call; a primary analysis missing from the dictionary still produces a card through the rich chain.

### EXT-2 — Exact batch + rich-chain scoping

- Import `bulkLookupWords` from `@langplayer/utils` in the card; issue **one** batch for all missing texts (not a loop).
- Popup must not depend solely on the iframe's seeded cache: a cold open (e.g. a token whose line was never prefetched) is a miss for every text, and the batch must fill it rather than the rich chain.
- Never run the rich chain per secondary text. If the primary is empty after the batch, run it exactly once.
- Respect the shared negative cache: an authoritative empty result is not re-requested on the next open of the same text.
- Cache writes go under `baseCode(l2Code)` so the producers' prefetch and the popup read the same entries.

### EXT-3 — Translate every group for non-English L1

- Background-upgrade the merged list: for each group that contributed cards, use cached L1 entries by id if present, else fetch `/dictionary/lookup` for that text with `l1` and merge the translated entries back **by id, preserving order**.
- Skip the whole pass when every merged id is already cached; otherwise fetch only the groups whose ids are not yet cached (in-flight dedupe per text).
- Translations never block or replace the English cards already painted.

### EXT-4 — `POPUP-LOOKUP` observability

- One info-level line per popup open through the app logger, with the fields web logs: `word`, `primary`, `lemmas`, `pron`, `groups` (per text: entry ids and heads), the merged `entries` list, and `surface` — so a log from either client is directly comparable.
- Add the lookup source (`cache` / `batch` / `rich`) as the extension's extra field: it answers "why was this slow" without a second line.
- Emit it on the cache path too, and before the L1 swap, so the line records what the token resolved to and not what translation later repainted.

### EXT-5 — Subscription state is authoritative-only

- **One owner.** A single subscription provider in the extension (side panel and the dictionary iframe both consume it; contexts may not each derive their own `isPro`). The provider exposes `loaded` in addition to `isPro`/`isExpired`/`isLifetime`/`sub`.
- **Classifier.** Use `classifySubscriptionResponse(status, body)` from `@langplayer/utils` (already unit-tested, `packages/utils/src/subscription-check.ts`). Outcomes: `sub` → set; `none` → clear (authoritative); `failed` → **keep the last known value**, do not clear, do not flash free.
- **Persistence.** Cache the last known record per user id in `chrome.storage.local`; hydrate from it before the network check so the first paint of a Pro learner is Pro. Clear on logout, on account deletion, and when the authenticated user id changes.
- **Gating.** Transcript slicing (`FREE_TRANSCRIPT_LINES`), the end-of-list banner, AI explanation and Examples gating consume `loaded`/`isPro` from the provider — no surface may render the free state while `loaded === false`.
- Log one info line per check with the outcome (`sub`/`none`/`failed`) and whether the cached record was used.

### EXT-6 — Saved-word writes survive failure

- Reuse the shared pending-op helpers (`pendingOpKey`, `enqueuePendingOp`, `flushPendingOps` in `packages/utils/src/saved-words-sync.ts`) — do not reimplement the queue.
- Persist `{ store, queue }` for the active L2 in `chrome.storage.local`; hydrate store + replay queue on mount; filter queued deletes out of hydrated state.
- Flush on enqueue, on a retry timer (web uses 10 s), on `lpv_auth` change, and on panel open. A failed flush keeps the op and retries; it must not mutate the optimistic row away.
- Surface the pending state at info level (`log('[LP Extension] saved-word queue flush …')`); a permanently failing flush is a `logwarn` with the queue length.

### EXT-7 — One saved-words/auth revision across contexts

- Define a single invalidation channel — a `chrome.storage.local` revision key (e.g. `savedWordsRevision`), bumped after any successful save/unsave/login/logout, plus a runtime message for same-document listeners.
- Listen and refetch/merge in: the side-panel `SavedWordsProvider`, the dictionary-iframe `SavedWordsProvider`, the transcript saved-word maps, and `page-content.js` (which additionally subscribes to `lpv_auth`, currently missing).
- Debounce refetches (≤1 per 500 ms) so a burst of saves does not storm `/saved-words`.
- After save in the popup, the transcript/page highlight and quick gloss for that word appear without a reload; after logout, highlights and glosses clear without a reload.

### EXT-8 — Phonetics "Replace" mode

- Persist `phoneticsMode` (`above` / `replace` / `off`) and pass it to both readers; `showPhonetics` derived from `mode !== 'off'` remains for backward compatibility with cached settings.
- `above` = current ruby. `replace` = the reading **replaces** the word text; apply web's rules (`token-span.tsx:535-540`): ja replaces only kanji (kana/katakana tokens keep the base text, katakana→hiragana for the reading), other languages replace when the token has a reading. The `scope` All/Hard-words gate and the `shouldShowPhonetics` shared gate still apply in both modes.
- Page reader: the existing visual re-render path (`reRenderTokenPhonetics`) must handle a mode change without retokenizing.
- Settings preview renders the token/ruby view (EXT-10) in the selected mode.

### EXT-9 — `lang` and `dir` on every rendered L2/L1 text run

- L2 token `<span>`, ruby `<rt>`, and the line/block container: `lang={glyphLangTag(baseCode(l2Code), useTraditional)}`, container `dir` = the L2 direction, `<rt dir="ltr">` always (web parity).
- The L1 translation line/block: `lang={l1Code}` and its direction.
- Set the document direction/lang at runtime for the panel surfaces instead of the static `lang="en"`.
- Page tokenizer: tag each token span from the L2 code (the page's own `lang` is the page's language, not necessarily the L2).
- Acceptance is visual + DOM: Arabic/Hebrew lines render in RTL word order; a ja token under a zh-Hans panel has `lang="ja"` and correct glyph variants.

### EXT-10 — Display settings are applied, not stored

- Publish CSS custom properties (or equivalent classes) from the stored display settings on both the transcript and the page reader: typeface family, text size (map the Settings slider onto the web's 16–36 px ladder instead of the current 12–21 px 5-step `textScale`), translation size ratio, leading.
- Apply them to the token line, the translation line, the settings preview, and any surface that renders L2 text (dictionary context sentence included).
- The Settings preview must render the real token/ruby view (SPEC-086 §4.2), honouring phonetics mode/scope and script preference.
- A setting with no consumer is a bug: if a control cannot be applied on a surface, remove it from that surface rather than storing it (SPEC-086 §638).

### EXT-23 — AI prompt assembly through the shared builder

- Replace the hand-built `t('explainWord…')` assembly with `buildWordExplainPrompt` from `@langplayer/utils`, passing real `l1Name`/`l2Name` (resolve via `language-names.ts` in the frame and pass them down the existing `DictionaryCard` props — the props exist but are never supplied), the base L2 code for the morphology decision, and `ticks: t('prompt.explain_ticks')` for the formatting contract.
- Preset follow-up prompts append the same ticks block web does.
- Acceptance: the request payload for a French token contains "English" and "French" (not "undefined"), contains the code-tick instruction, and a Chinese token does not receive the morphology instruction.

## Required behavior (P2/P3, abbreviated)

- **EXT-11 (traditional/simplified):** convert Han token text at render, never before tokenization, using the shared script helpers; direction follows the preference; skip conversion when the source script already matches (ADR-0019 correction in `cecec8efa`).
- **EXT-12 (phrases):** port the web split/merge of saved multi-token phrases; fragments are re-lemmatized and spliced; candidates come from the saved-word maps the extension already builds.
- **EXT-13 (translation surface):** per-line/lookahead skeleton, error state + retry per chunk, reject a partial `translate_array` response before marking a chunk fetched, send the matched `forms` so terms are emphasized. No permanent holes on failure.
- **EXT-14 (sentence context):** the popup's `contextText` (and the saved-word context, and the AI prompt context) is the sentence containing the tapped token, computed with `sentenceContaining`/`sentenceIndexAt` — the same helpers the page reader already imports.
- **EXT-22 (AI chat):** free-form question input, multi-turn history with the same prompt semantics as web, regenerate, copy, streaming via the existing SSE endpoint through the `bgFetch` relay (abortable on close), preset buttons retiring after use. Reuse web's prompt keys and `packages/api-client/src/chat.ts` shapes; do not invent extension-only prompts.
- **EXT-24 (examples):** request the web limit/context, build the form term set from the entry, and render the structured "usage pattern + example chips" output; examples open the source video at the timestamp. Note SPEC-086's "no subtitle-search surface" decision applies to the panel, not to this popup stand-in.
- **EXT-25 (interactive output):** render the AI reply's backticked L2 spans through the tokenized renderer so a tap opens a stacked lookup; tokenize the context sentence with the action menu; add the selection tooltip (`Copy / Read aloud / Look up`) before opening the modal; render `/extract-phrases` phrase cards for a selection, suppressing the empty state while phrase cards are loading or present.
- **EXT-26/27 (external search + images):** render the External Search panel from `packages/shared/src/external-search.ts`, add the surface-form copy button, and replace both image links with `buildImageSearchUrls(term, baseCode(l2Code))` (Bing first, Google second, per ADR-0046 — the blocked host is never the only path).
- **EXT-28 (card/entry chrome):** use the shared entry-route builder (including the CEDICT `,`→`~` id encoding — verify against a real entry page before changing), localize the source label, style the non-exact match badge, and top-anchor the dialog at web's `POPUP_TOP` so entries arriving do not re-centre it.
- **EXT-29 (saved-word context):** render the saved source as a link that reopens the source at the saved timestamp when `youtube_id`/`starttime` exist; resolve saved entries from the shared id cache and warn + offer "remove and re-save" for an unmatched saved id (web parity).
- **EXT-30 (settings scope + sync):** move the per-L2 values (translation display, phonetics, TTS voice/rate) into an `l2[code]` slice, hydrate from and debounce-write to `GET/PUT /user-settings` when authenticated (same read-modify-write helper the promo dismissals use), keep `chrome.storage.local` as the offline cache.

  **2026-12-27 safety amendment:** hydration must never upload cached or
  migrated defaults, even if their local timestamp is newer. A successful
  GET containing an existing settings object is authoritative; an explicit null
  response is confirmed absence, not a network/auth/malformed response.
  Persist explicit user edits (including a single speech or playback leaf,
  and promo dismissal) locally as account-scoped pending intents. Debounced
  or retried writes apply only these intents to a fresh authenticated cloud
  read; confirmed absence may seed the defaults with those edits. Verify the
  intended leaves after a successful legacy PUT before clearing its queue. Unknown
  account state forbids PUT and retains the pending work for the same account.
  Cancel stale work on account change and preserve unrelated language entries,
  review limits and reader voices. Bootstrap/flat-key mirroring never constitutes
  an edit. Language-picker default/seed values also never count as script
  edits; only a touched script checkbox does. Interim full-row writes still have cross-device races; see
  ARCH-011 for the incident and follow-on atomic patch plan.
- **EXT-33 (examples entitlement):** decide the free/Pro split (see Open Question 1) and implement it consistently with the pricing copy; Pro must not see 5 where web shows 50.
- **EXT-35 (rare Han):** wrap extension L2 text in a `RareGlyphText` equivalent using the shared ranges and the Flask `/glyph-font` service **through the existing `bgFetch` relay** (no new host permissions), with the `U+XXXX` chip fallback while loading/missing.
- **EXT-15..21, 31, 32, 34, 36:** implement as described in the register; if a P3 item is declined, record the divergence in ARCH-019 with its reason (that is the only acceptable "no").

## Non-goals and retained divergences

Not in scope; the extension is not required to adopt these web surfaces:

- **Review/SRS** — intentionally absent (SPEC-086:280-284, SPEC-133:127-138). No SRS store, no review-status dot, no card-removal-on-unsave.
- **Reader app** (EPUB/PDF shelves, pagination, notes sidebar, reader search, aligned split) — the extension's page surface is SPEC-075 (tokenize the live page + side-panel translation), not the reader app.
- **Subtitle-search panel** — no SRS/search surface in the side panel (SPEC-086:280-284).
- **Whole-video token cache** — the extension has no LP video id for most hosts (SPEC-061:218-221).
- **Playback controls that need a native player** — captions-display-as, auto-pause, speed, and the karaoke *controls* stay out (SPEC-086 §4.3, ARCH-019). Whether the web's default-on karaoke *visual* (dimming unspoken words from the cue clock) should be computed without controls is Open Question 3; until decided it is a retained divergence.
- **Textbook/grammar/can-do/word-list/level-test/learning-path, admin console, mobile-native features** — no extension surface and no governing doc.
- **Registration, email verification, password reset** — delegated to the website by design (ARCH-019).
- **i18n mechanism** — flat dot-free `chrome.i18n` keys + `CSV_LOOKUP` mapping are architectural (AGENTS.md "Chrome Extension i18n — Special Rules"), not drift.
- **Extension-origin iframe for the dictionary modal** — architectural; EXT-1..EXT-4 work inside it.

## Scope revisions (2026-12-09) and remaining doc corrections

The five specs that described web/mobile behavior while treating the extension as
out of scope were revised on 2026-12-09 in commit `fb714ed62` (SPEC-125,
SPEC-132, SPEC-035, SPEC-094, SPEC-104). Each now lists the extension in its
**Files/Scope**, adds a pending extension section (behavior for 125/132, port
order for 035, implementation for 094/104), and points here for the
implementation and status. So this program no longer overrides their scope —
it fills it in.

The table records what changed, and what still has to be marked when the code
lands (or corrected in the same commit as the relevant EXT item):

| Document | Prior exclusion (withdrawn 2026-12-09) | Where it stands now |
|---|---|---|
| SPEC-125 | §Non-goals + Open Question 3 — "Not the Chrome extension's page tokenizer popup (still lemma-only)" | Extension in scope, pending EXT-1/EXT-3: extension behavior section, G9, implementation row; non-goal and OQ3 removed. |
| SPEC-132 | §Non-goals — "Not the Chrome extension's page tokenizer popup" | Extension in scope, pending EXT-1/EXT-2: extension behavior section, G9, implementation row. |
| SPEC-035 | §Scope = web/mobile/Flask; "Not changed: the Chrome extension's `DictionaryCard` AI chat…" | Extension in Scope, pending EXT-22..25; the "Not changed" note is withdrawn and §10 records the port order (EXT-23 first). |
| SPEC-094 | Surface list = web + mobile | Extension ref + pending implementation section; the two hardcoded Google-only links are called out (EXT-26/EXT-27). |
| SPEC-104 | Feature/goals/surfaces = "web and mobile" | Extension added to goals, surfaces, integration tests, acceptance, rollout and implementation map; pending EXT-35. |
| SPEC-053 (subscription state) | "Both read the shared classifier" = web + mobile | Behaviour is required by EXT-5 here; the spec's own surface list still names web + mobile and should be extended in its next edit (follow-up, not a conflict). |
| ADR-0046 | "Not changed … the extension still hardcodes `google.com/search?tbm=isch` at two call sites" | Still true until EXT-27 ships. Amend that paragraph in the EXT-27 commit. |
| ARCH-019:553 | "a Pro tap **streams** the explanation" | Never implemented — the as-built claim is false; corrected by EXT-22. |
| ARCH-019:914, :929, :923-927, :1336-1339 | Popup "web-parity surface", card image search, top-anchored loading, "same Pro gates" | Overstated: lookup truncation, Google-only links, centred dialog, divergent subscription state; corrected by EXT-1/2, EXT-26/27, EXT-28, EXT-5 and the per-phase doc pass. |
| SPEC-086 §4.3 / ARCH-019 | Playback controls omitted because there is no native video player | **Retained deliberately.** This program adds no player controls; the karaoke visual stays Open Question 3. |

## Cross-cutting requirements

### i18n

- New strings are **flat, dot-free keys** in `_locales/en/messages.json` + the `MANUAL` object in `scripts/generate-locales.js`, or mapped to existing CSV keys through `CSV_LOOKUP` — never a dotted key at the call site (AGENTS.md Rule 1).
- Any message with a `$name$` placeholder needs a `placeholders` entry, or Chrome rejects the whole extension at load (Rule 2).
- Expected new keys: external-search group titles and actions (reuse `packages/shared/src/external-search.ts` titles where a CSV key exists), copy, retry, "Translate" (line action), "Look up" / "Read aloud" (selection tooltip), "unsynced", "nothing found" (settings search), saved-word repair strings. Run `node apps/chrome-extension/scripts/generate-locales.js && node apps/chrome-extension/build.mjs` after locale changes.
- The dictionary iframe already renders in the selected L1; new strings must go through the same `t()` path so it does not fall back to browser UI language.

### Logging

- All extension logging goes through the app-gated helpers in `src/i18n.js` (`log`/`logwarn`/`logerr`, `LOG_LEVEL` 0–3), not bare `console.*`, and every line starts with `[LP Extension]` (AGENTS.md).
- Default is info-level `log()`; `logwarn`/`logerr` only for real error conditions and must carry a trailing `// non-info-level: <reason — stack trace needed>` comment.
- Required observability for this program: `POPUP-LOOKUP` parity line (EXT-4), subscription check outcome + cached-record usage (EXT-5), saved-word queue/flush (EXT-6), invalidation refetch (EXT-7), phonetics mode applied (EXT-8), settings applied per surface (EXT-10), AI prompt name resolution (EXT-23).
- Logs must be sufficient to answer, from a user's console: which lemma text produced which card; whether the popup used cache/batch/rich; why a Pro user saw free; whether a save is still queued.

### Permissions, security, performance

- **No new manifest permission, optional permission, host match, download flow, remote stylesheet or remote code.** `node scripts/check-extension-permissions.mjs` must pass; the permission budget is frozen (SPEC-086 §1.3).
- All new network calls (glyph-font, SSE chat, `/user-settings`) go through the existing `apiFetch` → background `bgFetch` relay. The iframe must not fetch cross-origin directly.
- AI-generated Markdown stays inside the existing sanitized renderer; free-form chat input is rendered as text, never HTML.
- No LLM or fuzzy generation for secondary lemma analyses (EXT-2); no per-popup LLM call when an exact batch hit exists; cache-first paint for prefetched tokens is preserved (a regression here is a P1 bug).

### Build and verification workflow

- After any `src/` change: `node apps/chrome-extension/build.mjs` (auto-bumps the manifest patch version), then reload the unpacked extension and the test page. `content.css`, `page-dictionary.css`, `_locales/`, icons are not bundled — a plain extension refresh suffices for those.
- Run `node scripts/check-extension-permissions.mjs` on every phase.
- No production/native build or store upload without explicit user consent (AGENTS.md §Commands).
- Pure logic that several surfaces share (lookup-group assembly, L1 group translation selection, subscription caching decision) belongs in `packages/utils` with unit tests, not in the extension (SPEC-086 parity contract: reuse shared utilities). The extension has no test runner; shared tests are the regression net.

## Acceptance criteria

| # | Criterion |
|---|---|
| AC-1 | French `fréquente` in a transcript/page renders `fréquent` (first), `fréquenter`, and the surface form's own entries. |
| AC-2 | `liasse` renders `lier` (first) and `liasse`'s own entries; `mètres` renders `mètre`, `métrer`, `mètres` with no duplicate card. |
| AC-3 | A secondary analysis with no exact dictionary head adds no card and causes no LLM/fuzzy request; a primary analysis missing from the dictionary still produces a rich card. |
| AC-4 | One `POPUP-LOOKUP` info line per open contains `word`, `primary`, `lemmas`, `pron`, per-text `groups`, merged ids/heads, and `surface`. |
| AC-5 | With the network offline after a successful Pro check, reopening the panel still shows Pro (no transcript truncation, no AI upsell); a real "free" response still shows free; logout clears the cached plan. |
| AC-6 | Saving a word with the network down keeps it saved, retries, and reaches the server when connectivity returns (visible in the queue/flush log and in a subsequent GET). |
| AC-7 | Saving in the popup highlights + glosses that word in the transcript and page reader without reload; logging out clears them without reload. |
| AC-8 | Settings → Phonetics → Replace replaces word text with the reading in both transcript and page reader (ja kana exemption honoured); Off removes readings; All/Hard-words scope still gates. |
| AC-9 | DOM inspection shows `lang` on L2 tokens/ruby and L1 translations; an Arabic/Hebrew line renders RTL; a ja token under a zh-Hans UI has `lang="ja"`. |
| AC-10 | Typeface, text size (up to ~36 px), translation size and leading all change the rendered transcript/page text; the settings preview renders tokens + ruby. |
| AC-11 | Traditional preference converts transcript/page Han text (both directions), matching web's skip-when-source-matches rule. |
| AC-12 | A saved multi-token phrase is highlighted and glossed in transcript/page where its tokens are contiguous. |
| AC-13 | A failed translation chunk shows an inline error with Retry and leaves no permanent blank lines; a partial response does not mark the chunk complete. |
| AC-14 | Popup context is the sentence containing the token, not the whole cue. |
| AC-15 | Line menu offers Translate and speak-toggle (stop while speaking). |
| AC-16 | Ruby for a saved homograph uses the saved entry's reading. |
| AC-17 | Quick-gloss fallback is lemma-first, surface second. |
| AC-18 | Hovering a page token highlights the translation sentence; each translation block has copy/speak/translate/explain actions. |
| AC-19 | Fresh-install defaults for translation display and smooth scroll match web (or the divergence is documented in ARCH-019 with a reason). |
| AC-20 | "Hard words only" uses the learner's account level when available. |
| AC-21 | Page prefetch uses the shared queue (negative cache hit visible: no repeat request for an authoritative miss). |
| AC-22 | AI explanation streams, accepts a free-form question, keeps history, offers regenerate/copy, and retires used presets. |
| AC-23 | The AI request payload contains "English"/"French" etc. (never "undefined"), the code-tick instruction, and no morphology instruction for zh. |
| AC-24 | Examples from Videos uses the web limit/context and form terms, renders structured examples, and opens the source at the timestamp. |
| AC-25 | Backticked words in an AI reply are tappable **per word** — a tick that spans a whole example sentence opens the word under the pointer, never the span or its first token; the context sentence is tokenized with an AI action; selection shows Copy / Read aloud / Look up before opening the dictionary; a phrase selection renders phrase cards. |
| AC-26 | Popup shows the External Search panel, the copy-surface button, and image links via `buildImageSearchUrls` (Bing first, Google second). |
| AC-27 | Entry links work for a comma-id CEDICT entry; the dialog is top-anchored and does not re-centre as cards arrive. |
| AC-28 | Saved-word source reopens the video at the saved timestamp; an unmatched saved id shows the warning + repair path. |
| AC-29 | Per-L2 settings do not leak across L2s and sync to `/user-settings` when signed in (and back). |
| AC-30 | The applicable missing display controls are either implemented (interlinear gloss, quiz mode, hanja/hán tự, character set) or recorded as a retained divergence with a reason. |
| AC-31 | Settings search uses the shared key list, shows a no-results message and a clear action; promo dismissals are per account and cleared on logout; unconfirmed-email login explains verification. |
| AC-32 | Word-examples entitlement is consistent with the pricing copy in-extension, or the hand-off is documented. |
| AC-33 | Saved words are reachable from the extension (list surface or user-menu hand-off to the web saved-words page). |
| AC-34 | Rare Han codepoints render via a glyph-font subset or a labelled chip, never a blank gap; no new permission added. |
| AC-35 | TTS picks a quality-ranked voice for the L2, defaults to rate 1.0, and does not speak with a mismatched voice; per-script L2 font stacks verified or the gap documented. |
| AC-36 | `node apps/chrome-extension/build.mjs` and `node scripts/check-extension-permissions.mjs` pass in every phase; no new permission/host match. |
| AC-37 | Backticked L2 spans in an AI reply read like web's `MarkdownExplanation` tokens — bold, inherited size and colour, no chip background, no underline, not purple — while staying tappable (hover is the only affordance). Fenced code blocks keep monospace styling. |
| AC-38 | The AI reply's actions are icon-only buttons in web's order — regenerate (refresh icon) then copy — with `aria-label`/`title` from the existing translation keys, copy showing a check for ~1.5 s, and both disabled while a reply is streaming. |

## Verification plan

**Automated / static**

1. `node apps/chrome-extension/build.mjs` — builds both bundles and bumps the manifest build component.
2. `node scripts/check-extension-permissions.mjs` — permission budget unchanged.
3. Unit tests in `packages/utils` for any logic moved there (lookup-group assembly, subscription cache decision, L1 group selection); existing tests for `mergePopupEntryGroups`, `classifySubscriptionResponse`, `saved-words-sync` must keep passing.
4. Grep checks in review: no bare `console.*` in extension source; no `mergePopupEntries`/hand-rolled merge left; no hardcoded `google.com/search?tbm=isch`; `phoneticsMode` has a consumer; `typeFace`/`leading`/`translationSize` have consumers.

**Manual browser matrix** (Chrome, unpacked extension, dev build; YouTube + one plain article page; one page with multi-sentence cues):

| Scenario | Setup | Expected |
|---|---|---|
| Homograph popup | fr, token `fréquente`; `liasse` | AC-1/AC-2 card order and content |
| Secondary miss | fr, token whose second lemma is not a head | AC-3; no LLM request in the background Network panel |
| Non-English L1 popup | L1 de, fr L2 | Every group's definitions are German (EXT-3) |
| Pro state | Pro account, DevTools offline after a successful check | Transcript complete, AI available (AC-5) |
| Save offline | DevTools offline, save a word, reload panel, back online | Word saved + queued flush (AC-6) |
| Save propagation | Save in popup, watch transcript + page | Highlight + gloss appear (AC-7) |
| Phonetics modes | ja + zh L2, Above/Replace/Off | AC-8 |
| RTL + tag inspection | ar/he L2; ja under zh-Hans UI | AC-9 |
| Display settings | Change typeface/size/leading/translation size | AC-10 |
| Traditional | Simplified source, traditional preference | AC-11 |
| Translation failure | Block `/translate_array` | Inline error + Retry, no holes (AC-13) |
| AI chat | Pro, ask a free-form question | Streaming, history, regenerate, presets retire (AC-22) |
| AI prompt | Pro, fr token | Payload shows real names + ticks (AC-23) |
| External search/image | Any token | Panel + Bing/Google scoped links (AC-26) |
| Rare Han | ja/zh page with a rare codepoint | Glyph subset or chip (AC-34) |
| Settings sync | Signed in, change a setting on web, open extension | Value follows (AC-29) |

Capture the `[LP Extension]` console at `LOG_LEVEL = 3` for the popup, the side panel, and the page (three DevTools contexts). The specific lines that prove the fix: `POPUP-LOOKUP` (AC-4), subscription outcome (AC-5), saved-word queue flush (AC-6), invalidation refetch (AC-7), phonetics/settings applied (AC-8/AC-10).

ACs not represented in the matrix are verified by the static/unit checks above or by the DOM/DevTools check described in the AC row itself (AC-15..AC-21, AC-28, AC-33, AC-35).

**Unverified claims to reproduce before fixing**

These rows depend on runtime behavior that a static audit cannot prove; reproduce them with logging first (docs-first workflow rule 5), then fix, then re-check the same logs:

1. EXT-8/EXT-9 user-visible severity for CJK glyph variants and RTL (the missing attributes are proven; the rendered result is not).
2. EXT-19/EXT-20/EXT-21 — settings defaults, progress-level source, page prefetch request repetition.
3. EXT-33 — whether free learners are expected to see examples in-extension at all.
4. EXT-31/EXT-34 — whether those surfaces are deliberately absent (no doc says so; Open Questions 2, 5).
5. EXT-28 CEDICT route behavior (`%2C` vs `~`) — verify with a real entry page before changing.
6. EXT-29 — legacy saved-word id mismatches likely exist only for accounts migrated from Classic; verify with a real account before porting the repair UI.

## Risks

| Risk | Mitigation |
|---|---|
| Iframe cache duplication: the popup runs in an extension-origin iframe with its own module copy of the shared cache | Keep using the seeded `cachedEntries`/`cachedL1Entries` payload (extend it for missing groups) and `bulkLookupWords` inside the frame; do not move lookups to the page |
| SSE streaming through the background relay in an iframe | Prototype the relay → `ReadableStream` path before building the chat UI; if unsupported, fall back to the existing non-streaming endpoint **and record the divergence** rather than silently shipping a slow surface |
| More cards per popup (accepted SPEC-132 trade-off) increases layout/scroll work | Keep cache-first paint, skeletons, top anchoring (EXT-28); measure first-paint timing with `[DICT] lookup first paint` |
| Settings sync introduces write contention with promo dismissals | Use the same read-modify-write helper and one `/user-settings` writer; debounce |
| Rare-glyph fetch volume on CJK pages | Only request codepoints in the shared rare ranges; cache subsets per loaded font; no fetch for system-renderable text |
| Scope creep: 36 items | Follow the phase order; P3 items may be declined only with an ARCH-019 divergence entry |
| Doc drift: ARCH-019/SPEC-086 currently overstate parity | Each phase updates the affected ARCH-019 paragraph and the superseded spec sections in the same commit |

## Documentation updates required with implementation

| Doc | Change |
|---|---|
| `docs/arch/019-chrome-extension-architecture.md` | Popup lookup as-built (groups, batch, rich-primary, L1 all groups); AI explanation streaming/chat; settings actually consumed; subscription provider (single owner, cached, classifier); saved-word queue + invalidation channel; remove the stale "streams"/"same Pro gates"/"web-parity card" overstatements |
| `docs/specs/125-popup-dictionary-surface-entry.md` | **Done 2026-12-09 (`fb714ed62`)** — extension in scope, G9, implementation row. At EXT-1 ship: change "pending" to the commit. |
| `docs/specs/132-popup-dictionary-all-lemmas.md` | **Done 2026-12-09 (`fb714ed62`)** — extension in scope, G9, implementation row. At EXT-1/EXT-2 ship: change "pending" to the commit. |
| `docs/specs/035-ai-explanation-follow-ups.md` | **Done 2026-12-09 (`fb714ed62`)** — extension in Scope, "not changed" withdrawn, §10 port order. At EXT-22..25 ship: fill in the implementation rows. |
| `docs/specs/094-external-search.md`, `docs/specs/104-rare-han-glyph-subsets.md` | **Done 2026-12-09 (`fb714ed62`)** — extension ref/surfaces/acceptance/rollout added as pending. Fill in at EXT-26/27 and EXT-35 ship. |
| `docs/specs/053-mobile-offline-mode.md` | Extend its subscription-state surface list to the extension in its next edit (behaviour is already required by EXT-5). |
| `docs/adr/0046-china-blocked-third-party-hosts.md` | Amend the "Not changed … the extension still hardcodes `google.com/search?tbm=isch`" paragraph in the EXT-27 commit. |
| `ROADMAP.md` | Add the Chrome-extension parity workstream rows (one per phase) under Phase 4/Currently Working On |
| This spec | Fill the Implementation status table per phase with commit hashes; the scope-revision row is already complete. |

## Open questions

1. **Word-examples entitlement for the extension.** Free learners see 5 examples on web; Pro sees up to 50. Should the extension offer the free 5 in-popup, or is the web entry-page hand-off acceptable? *Recommended: Pro 50 structured, free 5 in-popup, matching the pricing copy that already says "5 examples of words in videos" — but confirm, because it adds a non-AI request per popup.*
2. **Missing display controls (EXT-31).** Interlinear gloss, quiz mode, hanja/hán tự and character-set preference are all applicable to a reading surface. Implement all in this program, or document them as out-of-scope and keep the extension's Display category smaller than web's? *Recommended: implement interlinear gloss + character set (cheap, high value), defer quiz/byeonggi with a recorded divergence.*
3. **Karaoke visual — RESOLVED (2026-12-09): implemented.** The extension now dims unspoken words on the active line using a throttled playback clock pushed by the content script, the web progress/lead rules and syllable weights, plus a Playback toggle (`karaokeMode`, default on). Player controls (auto-pause/speed) remain out of scope, as documented.
4. **Saved-words list (EXT-34).** A side-panel list is a new surface; a user-menu link to the web `/saved-words` page follows the existing "web-only account action" precedent. *Recommended: hand-off link in this program; list surface only if requested.*
5. **Per-L2 settings migration (EXT-30).** Adopt the web/mobile `l2[code]` shape (with a one-time migration from the flat keys) and full `/user-settings` sync, or keep global settings with documented divergence? *Recommended: adopt; SPEC-086 §4.1 already promises the sync.*
6. **Streaming fallback (EXT-22).** If SSE cannot be relayed through `bgFetch` cleanly, is a non-streaming chat with a spinner acceptable for the first iteration? *Recommended: yes, with a dated TODO and a doc note.*
7. **Selection tooltip vs immediate lookup (EXT-25).** Web requires "Look up" before opening the dictionary. Is the extra tap acceptable on the extension? *Recommended: yes — it is web parity and prevents accidental popups while selecting text; keep typing/text selection untouched.*
8. **Rare-Han source (EXT-35).** Use the Flask `/glyph-font` subsets through the relay (matches web) or bundle subsets in the extension? *Recommended: relay — no new permissions, no store-size growth; add a local subset later only if latency is measured to matter.*

## Implementation status

| Phase | Items | Status | Commit(s) |
|---|---|---|---|
| Spec scope revisions — SPEC-125/132/035/094/104 include the extension | Doc-only: scope, behavior, acceptance, implementation rows, withdrawn exclusions | complete — 2026-12-09 | `fb714ed62` |
| P0 — paid state & data integrity | EXT-5, EXT-6, EXT-7 | **complete — 2026-12-09** | `ad2f2fbaa` (EXT-5), `d96601c45` (EXT-6/7) |
| P1 — shipped-behavior bugs | EXT-1, EXT-2, EXT-3, EXT-4, EXT-8, EXT-9, EXT-10, EXT-23 | **complete — 2026-12-09** | `d1cb34943` (EXT-1..4, EXT-23), `3015c613f` (EXT-8/9/10) |
| P2 — parity features | EXT-11, EXT-12, EXT-13, EXT-14, EXT-22, EXT-24, EXT-25, EXT-26, EXT-27, EXT-30, EXT-33, EXT-35 | **complete** — all shipped except EXT-24/EXT-33 (deferred by decision) | `802891cf1`, `a8a3bfa39`, `b37a1910b`, `e5750148e`, `963ec0fdb`, `becc2027a`, `8bc2982c1`, `6630f0ad2`, `9de831cc7` |
| P3 — polish & decisions | EXT-15..EXT-21, EXT-28, EXT-29, EXT-31, EXT-32, EXT-34, EXT-36 | **complete** — every item shipped, plus the karaoke visual (was Open Question 3) | `e83242258`, `46329ebba`, `ecc51455f`, `becc2027a`, `56c32bf40`, `56979a142`, `f118bf6b4`, `6bc9bce4a`, `6630f0ad2` |
| Doc pass per phase | ARCH-019 as-built corrections, superseded specs (125/132/035/094/104), ADR-0046 note, ROADMAP row | **complete — 2026-12-09** | this doc pass |

### Verification status (2026-12-09)

- Every phase above was built with `node apps/chrome-extension/build.mjs` and
  passed `node scripts/check-extension-permissions.mjs`; the manifest build
  component was bumped by the build.
- No browser run was possible in this environment, so the manual matrix in
  § Verification plan (popup homograph order, offline Pro state, save-queue
  replay, phonetics modes, RTL/glyph tagging, display settings) is **still
  pending**. The log lines required for that pass exist: `POPUP-LOOKUP`,
  subscription outcome, saved-word queue/flush, saved-words revision reload,
  phonetics/settings applied.
- Known gap in the shipped P1 work: EXT-9's page-reader block direction relies
  on setting `lang`/`dir` on the host block and restoring it on cleanup; a
  visual pass on an RTL page is required before calling it verified.
- EXT-10 applies typeface/text-size/translation-size/leading to the transcript
  and the Settings preview; the page reader still inherits the host page's font
  size (only the L2 language tag is applied there). Recorded as a divergence to
  resolve in a later phase rather than silently claimed as parity.
- **EXT-11 is implemented via a generated compact map, not OpenCC.** Importing
  `opencc-js` (5.8 MB) into the extension's IIFE content bundles was rejected;
  instead `scripts/generate-chinese-script-map.mjs` produces
  `src/chinese-script-map.json` (~80 KB, character-level cn↔t from the OpenCC
  `cn`/`t` presets) and `src/chinese-script.ts` applies it at render. Divergence
  from web: no phrase-level normalization — character-level conversion only.
- **EXT-31 is implemented in full** (character set, interlinear definition,
  quiz mode, hanja/hán tự) for every tokenized surface, not just a reader. The
  controls are shared with the transcript and page reader; AI explanation
  responses are intentionally excluded (SPEC-035), matching web.
- EXT-12 merges boundary-aligned saved phrases; phrases that start/end inside a
  token still need `splitPhraseTokens` + fragment re-lemmatization (not ported).
- **EXT-24 is deferred by product decision (2026-12-09).** The extension has no
  embedded video player, so the structured "Examples from Videos" surface
  (pattern header + playable example chips that seek the source video) cannot be
  reproduced in-extension. The popup keeps its existing simplified Examples
  follow-up (5 subtitle lines fed to the chat). If examples are wanted later, the
  options are a web hand-off to the entry page's Examples tab, or opening the
  matched YouTube links in new tabs without in-extension playback. EXT-33 (the
  free/Pro word-examples entitlement) is deferred with it.
- EXT-22's relay is non-incremental: the SSE body is parsed when the response
  completes, so the transcript fills at the end rather than token-by-token. An
  incremental background port remains Open Question 6.
- Verification after rounds 1–4: `802891cf1`, `a8a3bfa39`, `e83242258`,
  `e5750148e`, `46329ebba`, `ecc51455f`, `963ec0fdb`, `becc2027a`,
  `56c32bf40`, `56979a142`, `f118bf6b4` all built and passed the permission
  baseline (EXT-21 also passed `npx turbo typecheck --filter=@langplayer/utils`);
  the manual browser matrix is still pending for them (quiz reveal,
  interlinear/byeonggi rendering, zh script toggle, rare-glyph subsets,
  hover-sentence highlight and line-menu translate need a visual pass).
- EXT-18 is partial: hover sentence highlight and per-block copy/speak ship, but
  the per-block **explain** action still needs the line-explanation surface
  wired into the panel — tracked as the remaining EXT-18 gap.
- Round 5 also shipped the karaoke visual (`6bc9bce4a`), the web/mobile AI
  loading design, and EXT-30 (`8bc2982c1`): the extension now stores the shared
  `SettingsV2` blob under `lp_settings`, migrates the old flat keys once,
  hydrates/PUTs `/user-settings` with ts-based LWW, and mirrors the flat keys so
  the existing readers keep working. Manual verification still pending for the
  karaoke clock, settings round-trip between web and extension, and the
  AI loading design.
- Round 6 completed EXT-25 (`6630f0ad2`, `9de831cc7`: selection tooltip, tappable
  AI spans with stacked lookup, phrase cards) and the EXT-18 block explain
  action (`6630f0ad2`). **All items are now shipped** except the two deferred by
  product decision — EXT-24 (no in-extension video playback) and EXT-33 (word
  examples entitlement, with it). Known documented divergences: EXT-11 converts
  character-by-character (no OpenCC phrase normalization), and the AI chat
  reply fills on completion (the background relay is not incremental).
- Manual browser verification remains the only outstanding activity: the full
  matrix in § Verification plan has not been run in this environment (no
  browser). Every commit built and passed the permission baseline; shared
  packages changed for EXT-21 were typechecked.
- **Regression fixed (2026-12-09).** After EXT-25 shipped, `DictionaryCard` used
  `onBack`/`onLookupWord` without destructuring them, so every popup render threw
  `ReferenceError: onBack is not defined`; the full-screen dictionary iframe
  stayed mounted and swallowed all page interaction. Fixed the destructuring and
  removed a stale explain-state effect that referenced deleted setters (both
  caught by a static "cannot find name" sweep over the extension sources), and
  added a `ModalErrorBoundary` in the dictionary frame so a future render crash
  closes the modal instead of blocking the page. Also tightened the SettingsV2
  hydrate at the time so it PUTs the account row only when this install is
  strictly newer. **Superseded 2026-12-27:** no PUT from hydration without
  explicit queued user edits (including those from an earlier failed sync).
- **Popup layout aligned with web (2026-12-09).** The two icon-only image
  buttons beside the context sentence were removed (web has no image button in
  the popup; the entry card's source row carries the scoped Bing/Google links).
  The popup now shows the Context sentence and External Search toggles as two
  equal-width buttons side by side, each expanding its own full-width panel
  below; the context card's ⋯ action menu sits beside the sentence. Recorded in
  SPEC-086 §8.4 / §8.6 and the ARCH-019 as-built section.
- **EXT-18 layout refinement (2026-12-09).** The per-block Copy / Read aloud /
  Explain actions were a hover-revealed button row above each translated block;
  they now live in a "…" overflow menu at the block's top-right, beside the
  translation. Same actions, aria-haspopup/expanded semantics, close on outside
  click or Escape, one menu open at a time. Behaviour otherwise unchanged.
- **AI-reply L2 spans: per-word lookup and web typography (2026-12-09, `2c4983d6f`).**
  Two defects in the EXT-25 output surfaced in use. (1) A ticked span was one
  `<code>` and the click handed its whole text to `/lemmatize-normalized/batch`,
  so an example sentence ticks as one span: no returned token equalled the
  sentence and the first-token fallback opened it — clicking "figure" opened
  "Cette". Words are now wrapped individually at render time (`Intl.Segmenter`,
  zh/ja included) and the click resolves the word under the pointer; the
  first-token fallback is logged with the token list. (2) Those spans inherited
  the generic code style — purple, 12 px, chip background, dotted underline —
  while web renders them bold with no decoration; inline code now matches web
  and fenced blocks keep monospace. AC-25 / AC-37 and ARCH-019 record the rules.
- **AI-reply actions are icons, in web order (2026-12-09).** The
  row under a reply was two text buttons ("复制" / "重新生成") in copy-then-
  regenerate order, so its width changed with the locale and it read differently
  from web. It now matches `ai-explanation.tsx`: regenerate (`RefreshCw`) first,
  copy (`Copy`) second, both 20×20 icon buttons with the existing labels on
  `aria-label`/`title`, copy flashing a `Check` for 1.5 s, and both disabled
  while a reply streams. Two icons were added to the extension's inline SVG set
  (no new dependency). AC-38 and ARCH-019 record it.
- **Documentation pass complete (2026-12-09):** ARCH-019 gained the SPEC-135
  as-built section (superseding the stale streaming / same-Pro-gates / full-parity
  claims), the five superseded specs record their extension implementation
  commits, ADR-0046's "not changed" note was amended, and ROADMAP has the
  extension parity line.

## Provenance index (audit reference)

The full audit evidence (per-gap web/extension line references, verified-at-parity lists, and out-of-scope classifications) was produced read-only at `ed8a6b389`; the register above carries the load-bearing references. Key introduction commits backing the rows:

- SPEC-125 surface entry — `a1764fcbd`; SPEC-132 all-lemmas — `e8e609a3d`; shared merge — same commit.
- AI explanation shared prompt assembly — `dc0125840`; streaming/chat — `508dc74e4`, `48a59e750`.
- External search — `b7eccbad1`, `b05d40e29`; image-search scoping / ADR-0046 — `e0930631c`, `9614efc3c`, `bf66a10c4`.
- Subscriptions — `8630791c2`, `dec989f1c` (SPEC-053); saved-word pending ops — SPEC-062 (see spec provenance).
- Per-L2 settings — `31e0e891d`, `2e5668955`, `be7e16fa6`; SPEC-080 Rule 9 fonts — `3d2372980`.
- Rare Han — `5eff3b393`, `0dcacefb7`, `028d5f3ec`; TTS ranking — `ed94d8290`; saved-reading ruby — `3410cbf6c`; phrase merge — `5c0997e45`.
- Pro banner — `80477d2e3`, `865d3ff13` (SPEC-134); cross-platform promotion — SPEC-133.
