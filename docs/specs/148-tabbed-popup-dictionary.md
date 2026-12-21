# SPEC-148 — Tabbed popup dictionary

## Metadata

- Status — implemented, 2026-12-21
- Roadmap — Phase 4, web and mobile
- Scope — shared popup used by readers, transcripts and other tokenized surfaces. The standalone dictionary and Chrome extension keep their current layouts.

## Goal

A learner can compare entries, save a specific reading and explore examples without losing the original sentence. This revises the web and mobile popup presentation in SPEC-033, SPEC-084, SPEC-094, SPEC-125 and SPEC-132. Preserve the lookup and saving rules. ADR-0007 governs the standalone hub.

## Layout and behavior

1. The header keeps the exact surface or selection, its own audio, copy, pronunciation and distinct lemmas. Show all analyses in order. Use the phrase pronunciation when token pronunciation is unavailable. Wrap raw header pronunciation in square brackets once, but do not rewrap formatted pronunciation or its pitch markers. Keep search behind a magnifier. Omit page and match counts. Retain source links and close behavior.
2. The first tab row chooses a dictionary record. Hide it for one record. Label every tab with just the headword and a parenthesized part of speech, e.g. *aire (noun)* in English or *aire (Substantiv)* in German. Localize the punctuation, spacing and recognized part of speech using tab-specific inline labels that preserve each locale’s casing, not a runtime lowercase transform. Omit missing parts of speech. Keep definitions inside the active card. Preserve distinct IDs even for near-identical generated answers. Keep standard entries in analysis then surface order and include resolved saves and extracted phrases. Late translations must preserve the active ID.
3. Show one compact DictionaryEntryCard with its own audio, formatted pronunciation, alternate script, level, grammatical details and numbered meanings. Run numbered meanings inline, wrapping naturally. Initially show up to three; Show more or Show less expands or collapses in place. Show a localized generated-source label once for AI records. Use a bookmark without a visible text label at the trailing edge of the active entry card, vertically aligned with its headword row. Keep headword, audio, pronunciation and proficiency badges in that order at the leading edge. In the merged header it belongs in the trailing action group. Give it a minimum 44-by-44 tap target and localized save or remove accessibility names; use outlined and filled states and retain the pending guard and removal flow for the active ID. For one resolved record whose normalized headword matches the surface (case-insensitive, accent-sensitive), combine the surface header and entry into one borderless section, with one headword and one audio control. For this merged header, group Speak and Copy with the surface at the leading edge, and group Save, Search and Close at the trailing edge. Align both groups to the same control row. Give Save, Search and Close matching 44-by-44 targets and icon sizing. Keep Speak and Copy compact and use the same semantic icon color for both. Put the proficiency badges after pronunciation on the leading side, allowing them to wrap. Keep the bookmark bound to the entry. On narrow layouts, allow the surface and its controls to wrap without overlapping the trailing group. Keep entry details and retain a separate entry card for non-exact or multiple results. A headword link may still open the standalone entry. Remove repeated source and image links and omit a Full entry button.
4. The second row controls the selected entry's DictionaryEntryTabs. Leave a 12-unit gap between the entry and these tabs, including in-place search results. Context opens first when a sentence exists. Render the containing sentence with TokenizedText, highlight the surface and keep nested lookups. TextActionMenu supplies copy and speech. A Translation switch shows an on-demand translation below the sentence. Avoid stacked bottom padding under the switch; retain bottom-sheet clearance on phones. Do not infer target-language word alignment. Retain subtitle timestamps and visible-cue boundaries.
5. Reuse Videos, Explain, External search, Corpus and eligible Forms with current filters, access gates and language rules. Keep whole-selection explanation available separately from the chosen canonical entry. Preserve the original external term as an option. Keep expensive panels out of initial context rendering. Never start AI explanation automatically on entry selection.
6. Search in place with debounced suggestions and explicit lookup. Allow English definition matches. Open results without attaching unrelated source context to saves or AI. Back restores the original selection. Ignore stale requests. Use the offline dictionary on mobile when available.
7. Retain the reader tap guard, top-anchored web and tablet dialog, phone bottom sheet and keyboard-aware scrolling. Keep localized labels, semantic colors and native script preferences. No new backend routes.

## Acceptance checks

- Tap *aires*. The surface pronunciation stays fixed while noun and interjection tabs change the card, save target and tools independently.
- Select *al igual que*. Show a single phrase without a redundant picker. Select *había escrito en el siglo XVI*. Display the whole selection and selectable canonical matches. For *el siglo XVI*, retain distinct generated records with independent saves.
- Tap *fréquente*. Preserve all lemma analyses and the surface result. Only eligible entries show Forms. Changing an entry must never leave an invalid tab selected.
- Show the sentence, toggle its translation, open a nested token and dismiss it. Search *llegar*, inspect its forms and return to the original lookup without navigating the reader.
- Exercise partial loading, no match, network errors, offline saves and unmatched legacy saved IDs. Wait for both phrase and direct results before declaring a miss. Keep usable matches visible.
- Test both themes, long labels and phonetic text, RTL, touch and keyboard focus, and the phone keyboard with search and AI follow-ups.

## References

Classic's WordBlockPopup.vue provides the selection and entry actions. The current mobile port follows web with native views per ADR-0010. See ARCH-007, ARCH-014, ARCH-038, ADR-0034, SPEC-035, SPEC-036, SPEC-047, SPEC-052, SPEC-109, SPEC-114, SPEC-131 and SPEC-147.
