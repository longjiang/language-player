# SPEC-148 — Tabbed popup dictionary

## Metadata

- Status — implemented, 2026-12-21
- Roadmap — Phase 4, web and mobile
- Scope — shared popup used by readers, transcripts and other tokenized surfaces. The standalone dictionary and Chrome extension keep their current layouts.

## Goal

A learner can compare entries, save a specific reading and explore examples without losing the original sentence. This revises the web and mobile popup presentation in SPEC-033, SPEC-084, SPEC-094, SPEC-125 and SPEC-132. Preserve the lookup and saving rules. ADR-0007 governs the standalone hub.

## Layout and behavior

1. The header keeps the exact surface or selection, its own audio, copy, pronunciation and distinct lemmas. Show all analyses in order. Use the phrase pronunciation when token pronunciation is unavailable. Wrap raw header pronunciation in square brackets once, but do not rewrap formatted pronunciation or its pitch markers. Keep search behind a magnifier. Omit page and match counts. Retain source links and close behavior.
2. The first tab row chooses a dictionary record. Hide it for one record. Keep matches on one horizontally scrollable line, even for long phrase lookups with many entries. Keep the active match in view when it changes, and keep all matches reachable without wrapping the chips into the definition area. Label every tab with just the headword and a parenthesized part of speech, e.g. *aire (noun)* in English or *aire (Substantiv)* in German. Localize the punctuation, spacing and recognized part of speech using tab-specific inline labels that preserve each locale’s casing, not a runtime lowercase transform. Omit missing parts of speech. Keep definitions inside the active card. Preserve distinct IDs even for near-identical generated answers. Keep standard entries in analysis then surface order and include resolved saves and extracted phrases. Late translations must preserve the active ID.
3. Show one compact DictionaryEntryCard with its own audio, formatted pronunciation, alternate script, level, grammatical details and numbered meanings. Run numbered meanings inline, wrapping naturally, with the same relaxed line spacing on web and mobile. Use bold numerals without a trailing period, and separate meanings with space instead of a middle dot. Put the localized part of speech directly before the first meaning of each group, in the same text flow; include that label in the line measurement. Initially show up to three rendered lines, not three meanings. When additional definition text is hidden, reserve space for the localized Show more action at the end of line three. Recalculate the fit when width or text metrics change. Show more or Show less expands or collapses in place. The inline Show more and Show less actions use the same font size as the meanings. Show a localized generated-source label once for AI records. Use a bookmark without a visible text label at the trailing edge of the active entry card, vertically aligned with its headword row. Keep headword, audio, pronunciation and proficiency badges in that order at the leading edge. In the merged header it belongs in the trailing action group. Give it a minimum 44-by-44 tap target and localized save or remove accessibility names; use outlined and filled states and retain the pending guard and removal flow for the active ID. For one resolved record whose normalized headword matches the surface (case-insensitive, accent-sensitive), combine the surface header and entry into one borderless section, with one headword and one audio control. For this merged header, group Speak and Copy with the surface at the leading edge, and group Save, Search and Close at the trailing edge. Align both groups to the same control row. Give Save, Search and Close matching 44-by-44 targets and icon sizing. Keep Search and Close the same size and top-right alignment even when the bookmark is on a separate entry card or while lookup results are loading. Keep Speak and Copy compact and use the same semantic icon color for both. On mobile, keep their glyphs compact within centered 44-by-44 touch targets; explicitly center the wrapping leading control row within the same minimum 44-point height as the trailing group. Place the distinct lemma immediately after the control row, visually close to the surface word with a little extra space below it before the first entry card. Keep the speaker close to the surface word and the copy glyph close to the speaker by using compact visual insets inside adjacent, independent 44-point targets; wrapped leading content must remain clear of the trailing controls. Put the proficiency badges after pronunciation on the leading side, allowing them to wrap. Keep the bookmark bound to the entry. On narrow layouts, allow the surface and its controls to wrap without overlapping the trailing group. Keep entry details and retain a separate entry card for non-exact or multiple results. A headword link may still open the standalone entry. Remove repeated source and image links and omit a Full entry button.
4. The second row controls the selected entry's DictionaryEntryTabs. Leave a 12-unit gap between the entry and these tabs, including in-place search results. Context opens immediately when a sentence exists, even while the entry lookup is pending. Show only an entry-card skeleton during lookup, with a usable Context panel and any already available translation. Add entry tools when an entry arrives; keep Context mounted so its sentence and translation are not interrupted. Render the containing sentence with TokenizedText. Initially show up to two rendered source lines around the highlighted occurrence, even when the target is late in the sentence. When the source is clipped, mark omitted leading/trailing text with ellipses and suppress the translation until the learner expands Context. When the entire source fits, show its translation if enabled. One Show more/less control expands or collapses the source and any longer translation; do not guess translated word alignment. Put the Show more/less control at the leading edge of the bottom row and omit that row entirely when the source and any visible translation both fit. Match the inline definition expansion control’s font size, weight and semantic color. Do not change lookup state, selection actions or source attribution. There is no separate Context translation control. If the target cannot be located safely, show the first two source lines rather than guessing. Tapping a Context token replaces the surface, lemma analyses, pronunciation, highlight, and entry results in the same popup. Preserve the original Context sentence, its translation and source attribution; never open a second popup for these taps. Arbitrary text selection in Context uses the reader's Copy, Read aloud and Look up menu. Look up submits the exact selected phrase to the same dialog, with the usual phrase analysis, without changing the Context sentence or translation. On Android, the refreshed native selection menu keeps only these three actions, and each action uses the range after the selection handles move. Clear cards and entry tools from the previous lookup while the new results load, and bind saves to the new surface and its entry. TextActionMenu supplies copy and speech. Context sentence translation follows the existing per-L2 Settings → Display → Translation value (`l2[code].display.translation`), shared with reader translation. This applies on web, mobile and the extension wherever the popup displays a source sentence. Use the existing Settings default and persistence; ignore the obsolete independent popup-local preference. Do not show a second translation switch in the Context panel. When the language setting is Off, hide even cached/provided context translation and do not issue a new translation request. Turning it On allows reuse of existing reader or cached translation and on-demand translation as otherwise needed. When enabled in Text View, prefer the existing reader translation on web and mobile. Use the same source-offset sentence pairing as the in-reader translation highlight (SPEC-082); if alignment is unavailable, show the existing translated block rather than guessing. If the reader is already translating the block, wait for that result. Retain on-demand sentence translation only when the reader has no translation available or pending. Existing reader translations can display offline, but do not send requests offline or for identical languages. Keep the choice unchanged when translation is unavailable. Web PDF Page View uses the on-demand cached page translation in SPEC-089 instead of retranslating an isolated sentence. Retain only the necessary expansion row and bottom-sheet clearance on phones. Do not infer target-language word alignment. Retain subtitle timestamps and visible-cue boundaries.
5. Reuse Videos, Explain, External search, Corpus and eligible Forms with current filters, access gates and language rules. Fit the popup tool row to its available width on web and mobile. Where all labels cannot fit, keep the selected tab’s full label and collapse inactive tabs with icons to icon-only controls with localized accessible names. Use content-sized tabs and let the row wrap only when the compact controls cannot otherwise fit, never clipping a tab. Keep whole-selection explanation available separately from the chosen canonical entry. Preserve the original external term as an option. If lookup finishes without an entry, keep Context, Explain and External Search in that same tab row; do not stack fallback tools inline or show entry-only tools. Without a sentence, default to External Search and only start an explanation when Explain is selected. Offline mobile keeps only available Context. Keep expensive panels out of initial context rendering. Never start AI explanation automatically on entry selection.
6. Search in place with debounced suggestions and explicit lookup. Allow English definition matches. Open results without attaching unrelated source context to saves or AI. Back restores the original selection. Ignore stale requests. Use the offline dictionary on mobile when available.
7. Retain the reader tap guard, top-anchored web and tablet dialog, phone bottom sheet and keyboard-aware scrolling. Keep localized labels, semantic colors and native script preferences. No new backend routes.
   Follow [SPEC-160 motion guidance](160-web-redesign-and-mobile-parity.md#motion-follow-up--2026-12-30) on open and user dismissal. Keep the same surface while switching entries or looking up a word in Context. The tablet card grows from its fixed top and the phone sheet comes from below. Reduce Motion shows the settled state immediately.

### Saved entry priority
On a new ordinary word tap (including saved multiword tokens), promote
dictionary entries whose identity is already saved for the current learning
language ahead of unsaved entries, preserving relative order within each
group. Use the same saved-ID resolver as bookmarks, including legacy LLM
aliases; do not infer a save from spelling or lemma alone. Default to the
first saved entry as results arrive, without overriding an explicit chip
selection. Keep the whole-form priority for explicit phrase selections,
including saved-first order among equally exact entries. All other
dictionary cards remain selectable. When an inflected surface has a saved
record but its exact ID is missing from normal lookup results, resolve the
original entry from its saved snapshot, exact ID cache, device dictionary or
read-only entry endpoint. Match only explicit saved forms/occurrences and
validate the returned ID; do not regenerate a substitute or silently save
another meaning. This recovery is independent of AI lemma guesses.

## Acceptance checks

- Tap saved Spanish `intrusa` when the saved card is noun `intruso`:
  the bookmarked noun is first and initially active, ahead of unsaved
  `intrusa`, adjective `intruso`, and other entries. Manually selecting a
  different card retains that selection while late results arrive.

- Look up a phrase with 15 or more matches. Verify the entry picker stays one line and the last match can be scrolled to and selected without moving the tool tabs.
- Tap *aires*. The surface pronunciation stays fixed while noun and interjection tabs change the card, save target and tools independently.
- Select *al igual que*. Show a single phrase without a redundant picker. Select *había escrito en el siglo XVI*. Display the whole selection and selectable canonical matches. For *el siglo XVI*, retain distinct generated records with independent saves.
- Tap *fréquente*. Preserve all lemma analyses and the surface result. Only eligible entries show Forms. Changing an entry must never leave an invalid tab selected.
- Enable the language’s Translation in Settings, show the sentence and verify translation remains on for an in-place Context lookup, a new popup and after reload or relaunch; confirm the popup has no independent translation switch. Tap another word while its lookup is slow: only the original dialog stays open and the same Context remains visible. Verify only the newest lookup can publish results. Select *bien con*, verify Copy / Read aloud / Look up, and check that Look up replaces the entry without opening a second dialog or refetching Context. Turn the language’s Translation setting Off and verify Off persists, any existing translation hides and no new context translation is requested. Search *llegar*, inspect its forms and return to the original lookup without navigating the reader.
- In Text View, look up a word in a translated paragraph with multiple sentences. Confirm the popup uses the same translated sentence as the reader highlight without a new request, including while a reader translation is still loading. Verify the fallback from a surface without an existing translation.
- Hold an entry request pending. Verify the sentence and cached translation appear alongside the entry skeleton, then let the entry resolve without remounting Context.
- Exercise partial loading, no match, network errors, offline saves and unmatched legacy saved IDs. Wait for both phrase and direct results before declaring a miss. Keep usable matches visible.
- On a narrow phone and browser, select External Search with Context and all entry tools available. Verify the active label is readable and all inactive icons remain reachable. Widen the popup and verify all labels return when they fit.
- Test both themes, long labels and phonetic text, RTL, touch and keyboard focus, and the phone keyboard with search and AI follow-ups.

## Explain contextual metadata (2026-12-25 polish)

The Explain tab renders the learner-facing explanation, never the leading bare `LEMMA: ... | ...` machine protocol line. Apply the single leading-line presentation projection defined in [SPEC-035](035-ai-explanation-follow-ups.md#contextual-lemma-protocol-is-not-explanation-text-2026-12-25) on web, mobile and extension, including streamed partial-prefix/header and cached replies. The existing contextual lemma/POS resolver still consumes the raw model response and raw history/cache remain intact. Keep body mentions of lemma, inline dictionary links and other markdown; the Copy action copies visible explanation text only. This does not alter the dictionary entry header or its displayed lemma.

## Phrase lookup demand and exact-first dispatch (2026-12-25; verified local implementation)

[SPEC-154 §5c](154-llm-cost-optimization.md#5c-review-quiz-generation-and-dictionary-phrase-lookup-audit-2026-12-25-owner-approved-local-targets) governs this performance refinement for the web/native popup. Phrase enrichment runs only for a visible current lookup generation. Deduplicate compatible exact phrases, use existing exact SQL batch/offline/cache first, and invoke rich lookup only for actual misses using the compatible lookup coalescer. Preserve all-lemma/surface/phrase order and validation, and existing useful enrichment; no changes to linguistic or AI prompts. Drop unscheduled or stale work on close/focus/context/token/language changes; reject late previous-generation results. Hidden popup/mount-only work must not trigger speculative rich phrase lookup; already-dispatched work may finish. Keep translation-specific session gating unchanged. Acceptance: hidden/close, duplicate and exact-hit/miss cases, stale lookups, compatible cache/coalescing, navigation and linguistic parity; no production savings are assumed from code-only checks. Local commit `4ad6f6400` verified 64 focused Review/dictionary regressions, including nineteen real web-popup checks (non-English exact-entry/L1 preservation and immediate-close/hidden-document guard), ten shared cache and four popup-demand checks; both app TypeScript checks passed. Real-device/browser quality and production measurement remain separate.

## Vocabulary bookmark state (2026-12-23 polish)

The same plain bookmark glyph represents the selected vocabulary record on
web and native. **Hollow outline with explicit no fill** always means the
record is not saved (Save word); **solid fill matching the current semantic
foreground/stroke** means that exact record is saved (Saved / Remove from
saved words). Apply the shape distinction to icon-only and labeled buttons,
dictionary popups and details, dictionary/list cards, saved-word recovery,
review controls and saved-source markers. Preserve localized action labels,
pending/disabled state, exact saved-record identity and all existing save or
remove behavior. It is independent of light/dark mode and does not depend on
an amber accent or hardcoded black. Native SVG must receive literal
`fill="none"` for an unsaved state (an undefined fill can override
the icon library's no-fill default); web uses `currentColor` for saved
fill. Test saved → unsaved and unsaved → saved in both themes, including the
icon-only full-detail button prescribed below. Non-vocabulary icons such as Add to playlist and
the Saved Words navigation destination are outside this state convention.

## Full dictionary detail header and footer (2026-12-25 polish)

The owner approved matching the full standalone dictionary card to the compact popup's bookmark treatment without changing its full definition layout. On web this applies to the standalone full-detail heading (h1), not the embedded h2 Review entry; on native it applies to the full detail card rather than compact variants:

- First row: leading headword and alternate script when present; trailing saved/SRS status dot when applicable and a **single icon-only bookmark at the top-right**, vertically aligned to that row. The bookmark is independent of the headword/navigation target, has the same semantic outlined/filled saved state, minimum 44-by-44 CSS pixel/native point touch target, localized save/remove accessibility name, and existing pending and removal logic. Remove the duplicated labeled bookmark from the footer.
- Second row: leading audio control, formatted pronunciation, then the proficiency/CEFR (or applicable language-specific level) badge immediately after pronunciation. Keep badges on the leading side rather than right-aligned separately; allow the pronunciation and badges to wrap naturally without colliding with the bookmark, including long script/RTL cases. Do not invent a level when unavailable.
- Remove the standalone full-card footer links to Wiktionary, Bing Images and Google Images (and the unused full-card image-link sheet). Do not remove compact/list-card-specific links or the separate dictionary tabs/tools, the saved-context source attribution (SPEC-153), textbook coverage, definitions or saved metadata. Preserve five-meaning disclosure, exact saved entry identity and the context captured when opening full detail from a popup.
- Regression: compare full detail on web/mobile with compact cards; verify first/second row layout, no visible bookmark label or redundant footer link, no unintended navigation on save/remove, accessible outline/fill in both themes, badges immediately after pronunciation, no clipping at narrow widths and full definitions/tabs still accessible. Native real-device and desktop/mobile visual QA remain separate from automated component checks.

**Local verification:** the native full-detail card in `apps/mobile/components/dictionary/DictionaryEntryCard.tsx` has centered leading/trailing first-row controls, independent 44-point bookmark, pronunciation and proficiency badges on the wrapping second row, no full footer source/image links, and unchanged compact/tool variants. Four focused final layout tests in `apps/mobile/tests/full-dictionary-bookmark.test.ts` and full mobile TypeScript passed. The standalone web h1 full-detail header and footer in `apps/web/src/components/dictionary-entry-card.tsx` implements the same alignment and preserves embedded h2 Review and compact variants; all ten focused dictionary-card tests and full web TypeScript passed in the final web regression run. Real-device visual QA remains outstanding.

## Saved Words grid cards (2026-12-25 polish)

This variant applies **only to Saved Words grid cards on web and native**, not all compact cards: the Word List, search results, dictionary sidebar, Review and standalone detail preserve their own layout/disclosure contracts. Saved source/sentence presentation remains governed by [SPEC-153](153-saved-word-context-sources.md).

- Reuse the visual header language of full detail: leading headword (alternate script when appropriate) and trailing SRS status dot plus a single independent, icon-only 44-by-44 bookmark on the same centerline. No labeled Save/Remove footer; make the localized action name accessible and preserve selected record identity, pending state and remove confirmation where applicable. The loading/unresolved states keep the bookmark in the header. Do not trigger navigation when pressing the bookmark or definition disclosure.
- Second row: Speak, pronunciation and proficiency/CEFR (or applicable language-specific level), all in **one line**. Long pronunciation is ellipsized/truncated (not allowed to wrap), badge and speech control retain their space; an absent pronunciation or level is not fabricated. Unlike the standalone detail header, this compact grid must not use a wrapping pronunciation row.
- Definitions use the existing **three rendered-line** inline disclosure behavior, including localized part of speech, numbered meanings, measured inline Show more/less only on actual overflow. Re-measure when available width or font metrics change; do not confuse three lines with three meanings. Retain complete text and allow the learner to expand in place.
- Every card in a responsive grid row has the same height: stretch all cards to the row's tallest natural content, including saved-context metadata and loading/unresolved states. Expanding one card grows the row and its peers; collapsing reflows naturally. This is row-local, not a fixed height across all rows. Do not regress stable list keys, lazy lookup or the shared native SRS store (ARCH-014 and SPEC-126).
- Remove Wiktionary, Bing Images and Google Images footer links from this variant; retain dictionary data/provenance internally, and keep source sentence/attribution from SPEC-153. Remove the redundant visible “Recovered AI definition” heading above Saved Words cards (including loading of a known recovered entry) without altering persisted generated-entry snapshots, recovered flags, identity, recovery behavior, or the existing separate Review label. Do not add a second provenance/source heading in its place; the card's normal generated-source indication remains where applicable.
- Regression: compare saved/unsaved/loading/unresolved/recovered cards across responsive widths, long/missing pronunciation and badges, definitions of fewer/exactly/more than three rendered lines and expanded/collapsed row height. Verify keyboard/touch controls do not navigate, saved-context source remains independently usable and unsaving preserves exact record. Exercise grid row alignment after a lazy definition resolves and after expansion/collapse; visual and device QA are separate from automated layout/structure checks.

**Local verification:** the Saved Words-only `savedGrid` opt-in is implemented in web and native SavedWordEntryCard/DictionaryEntryCard. Web uses CSS grid stretch and flex wrappers for resolved, loading and unresolved cards; initial focused suite passed 29/29 (11 card, 5 measured inline definitions, 2 source row, 5 AI, 6 shared parser/display) and full web TypeScript. The subsequent removal of the visible recovered-AI heading in `SavedWordEntryCard` passed 16/16 card/inline-definition tests (an overlapping regression group, not additive unique coverage) and preserves `recoveredFetchKeys`, recovered snapshot metadata, persistence and the separate Review label. Native reuses the established `WordGridRow`/FILL_CELL equal-height mechanism, provides the header bookmark in all states, one-line pronunciation/CEFR, measured inline definitions, and removes the recovered-heading UI while retaining snapshot resolution and Review behavior. All five focused final native tests and full mobile TypeScript passed. Automated checks establish structure and measured-disclosure behavior, not visual geometry on a live grid. Assistant live-browser access timed out and the offline harness lacked a required dependency. **Owner visual verification (2026-12-25, MacBook Air over LAN):** the owner confirmed the Saved Words grid aligned and looked good; the observed layout showed equal-height cards within rows, pronunciation and proficiency badge on one line, and the localized Chinese Show more affordance. This confirms the tested browser/window layout only; other responsive widths, expansion/collapse geometry and native device visual QA remain outstanding.

## Definition disclosure (2026-12-23 polish)

- The popup limit is three **rendered lines**, not three meanings. For
  example, the exact seven meanings of Spanish *campo* occupy three lines in
  the physical iPad portrait card, including its part of speech, and need no
  disclosure. A genuinely longer entry such as *pasar* must reserve space for
  the inline Show more action before reaching line three; widening the popup
  or changing native font scale remeasures the fit. Both clients retain the
  three-line clamp throughout collapsed measurement. Ignore stale or duplicate
  native layout events from completed probes.
- The standalone dictionary **detail page** has a separate definition
  disclosure: initially show up to five complete numbered meanings in their
  usual vertical list. If additional meanings exist, a localized Show more
  control with the number remaining expands the complete list in place;
  Show less returns to the compact list. All meaning text and numbering
  remain intact. Reset disclosure for a new entry. This keeps examples and
  conjugation tabs within easy reach on stacked tablet and phone layouts and
  does not change the popup's measured line rule or review's full definition
  presentation.
- Acceptance: look up *campo* and *pasar* from an actual reading context;
  verify that every meaning fitting within three lines remains visible,
  overflow displays a usable inline action, and expansion / collapse works
  at different widths. Open the full *pasar* entry (21 meanings) and verify
  five complete meanings, Show more (16), all 21 after expansion, and the
  video / conjugation tabs reachable without expanding.

## References

Classic's WordBlockPopup.vue provides the selection and entry actions. The current mobile port follows web with native views per ADR-0010. See ARCH-007, ARCH-014, ARCH-038, ADR-0034, SPEC-035, SPEC-036, SPEC-047, SPEC-052, SPEC-109, SPEC-114, SPEC-131 and SPEC-147.

## Screenshot feedback (2026-12-22) — revision requirements

- Reopening an identical lookup or Context translation should reuse the result, rather than repeatedly waiting on the same service. In-place lookups must keep the current Context and not stack dialogs, including links within explanations.
- Compact the vertical spacing around the lemma, record header and definitions; keep uniform outer padding on all four sides of the shared compact word card, saved or unsaved. Give saved-context previews modest equal spacing above and below the short divider and breathing room before the source attribution. Align the saved-status dot to the bookmark/headword row; preserve accessible targets and exact saved-entry identity.
- In Explain, show the original selected surface or phrase first and the active dictionary candidate second when distinct. Explain the selection in its actual sentence by default, rather than an unrelated fuzzy candidate.
- Group verb forms by meaningful mood/form categories, with readable person/number labels and non-finite forms (e.g. *viendo*, gerund) separated from finite indicative forms. Keep the active grouping clear and all existing forms reachable.
- Regression examples: *captando* in a clipped long sentence; *cargos* source attribution; *viejo* saved status; *Y no es para menos* whole-phrase explanation; *veía* conjugations; and linked lemmas *vela* and *silvestre* in an explanation.

**Device verification (2026-12-22, iPad 10 on retained debug build 67 with updated Metro JS):** The merged *alcanzar* header displayed its saved-status dot beside the bookmark. In both Page View and Clean Text View, the clipped Context excerpt displayed leading/trailing ellipses and no translation while collapsed; the final Clean Text View check showed exactly two rendered lines. The decorated excerpt is remeasured and edge context is trimmed without cutting the focused token.


### Corpus row speech and compact layout (web and mobile)

Show collocation groups as heading-separated compact rows (no padded cards).
Use a responsive one- or two-column group layout based on the actual panel's
available content width, not device type or viewport breakpoint. Two columns
must each have at least 200 logical pixels at standard text size, separated
by a 16-pixel gap; grow the minimum with learner zoom/accessibility scale,
and use one column if the pair cannot fit. Wrap long headings, phrases and
translations instead of clipping; preserve source/group order, appropriate
UI-language direction, independent group disclosure and visible-row
translation scheduling. The same rules apply to standalone Dictionary Corpus
and popups on web/mobile, including iPad portrait and landscape, desktop and
any sufficiently wide narrow device. The Design Workbench includes a
no-network specimen using the production grid at narrow and wide widths. Each collocation and corpus example has the standard text action menu; its Speak opens the same [sentence playback controls](087-paginated-reader.md#experimental-multilingual-continuous-reading-cloud-voice-local-pilot) as Review and reader text. Individual dictionary pronunciation buttons remain unchanged.

## Popup header wrapping (2026-12-26 owner polish)

Keep the surface word, speech/copy and trailing controls intact on narrow phone layouts, including localized Chinese UI and larger accessibility fonts. The surface word and pronunciation may wrap naturally within the remaining leading column. Put the pronunciation and lemma in independently measured normal-flow text below the control row, with explicit nonnegative spacing; never overlap the previous row by negative margins or fixed heights. Preserve actual surface pronunciation/lemma selection, accessible 44-point trailing controls, and sense/entry tabs. Apply on web and native. Test long surface/IPA and lemma, narrow widths, font scaling and controls.
