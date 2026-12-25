# SPEC-035: AI Explanation Follow-ups

## Metadata

- **Spec ID**: SPEC-035
- **Feature**: Multi-turn "Ask AI" follow-ups on the DeepSeek explanation card — free-form input plus preset aspect buttons
- **Status**: complete (web + mobile; Chrome extension, 2026-12-09 in `e5750148e`/`6630f0ad2`/`9de831cc7`) — extension items SPEC-135 EXT-22..25 (EXT-24 deferred by product decision)
- **Created**: 2026-08-03
- **Last Updated**: 2026-12-25 — contextual lemma protocol presentation (web, mobile and extension)
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Scope**: Web (Next.js), Mobile (React Native/Expo), Python (Flask), Chrome extension (`apps/chrome-extension` dictionary popup `DictionaryCard` and the line-explanation surface)
- **Related specs**: [SPEC-135](135-chrome-extension-web-parity.md) (Chrome extension parity program — the extension's AI surface is EXT-22/EXT-23/EXT-24/EXT-25), [SPEC-033](033-selection-actions.md) (the tokenized-text action menu this spec extends)

## Summary

The DeepSeek explanation card (dictionary popup and dictionary entry page) is a
multi-turn chat: after the initial explanation it lets the user type **any**
follow-up message (a free-form text input) and offers a configurable set of
one-tap preset follow-up buttons — **Inflection**, **Morphemes**,
**Etymology**, **Syntax**, and **Synonyms** — plus the **Examples from Videos**
flow. Each preset streams a new explanation focused on that aspect of the
looked-up word.

The completion provider is selected by Flask (ARCH-003), including for streaming and multi-turn follow-ups; clients retain the same SSE contract. Dedicated reader web search and fetch are not part of this provider switch. If the selected OpenCode completion fails before its first visible token, Flask can retry once using direct DeepSeek. After any visible token, it reports the error without replaying or caching the partial response.

## Behavior

- Each assistant reply has icon-only regenerate and copy buttons beneath it. They stay visible while a reply is streaming but are disabled until it finishes.
- Follow-up buttons are styled as rounded boxes with a sharp bottom-right corner and stay pinned at the bottom of the card.
- Once a follow-up button is pressed, it disappears from the list for the rest of the conversation (each follow-up can be used once per transcript). That state is derived from the live transcript, so a preset consumed by a turn that a regenerate later removed becomes available again (see below).
- The card renders as a chat transcript. The initial explanation appears as the first assistant bubble on the left.
- Clicking a follow-up appends a user chat bubble on the right (labelled with the button, e.g. "Inflection"), then streams the DeepSeek reply into a new assistant bubble below it.
- **Free-form follow-up (multi-turn):** a text input at the bottom of the card lets the user type anything. Submitting appends a user bubble with the typed text and streams the reply. Follow-up turns (free-form and preset) send the prior conversation to the backend so the model keeps the word/context grounding; the initial explanation is a single-turn request.
- Regenerate re-runs that reply's prompt **as the end of the conversation**: every
  later message is removed first, then the reply is re-streamed with the turns
  that survive as history. A one-line notice reports how many later replies were
  removed. Copy copies that reply's text.
- Preset prompts reuse the same backtick formatting instruction as the main prompt, so L2 words and examples stay tokenized and clickable.
- When there is a context sentence, it is included in the prompt; the dictionary entry page (no context) uses the generic variants.

### Contextual lemma protocol is not explanation text (2026-12-25)

For a contextual dictionary Explain request, the response may begin with a machine-readable plain-text line of the form `LEMMA: <citation form> | <English part of speech>`. Its purpose is to help the existing contextual dictionary-candidate resolver; it is not a user-visible heading or explanation.

- Apply the shared display projection at the assistant-reply rendering and Copy boundaries on web, native mobile and Chrome extension. Remove only the **first leading bare protocol line** (case-insensitive, allowing leading blank whitespace). Render the remaining explanation normally through the existing Markdown, inline vocabulary/quote and other interactive content. Ordinary later uses of “lemma” and literal `LEMMA:` lines in the explanation body remain unchanged; user-authored turns and replies without this leading metadata remain intact.
- During streaming, withhold a partial protocol prefix/header (including across arbitrary chunk boundaries) until it can be classified or its line is complete. Render useful body text progressively as before, with the existing loading affordance while only metadata is available. Do not briefly flash the machine header, even on a cached reply or regeneration.
- Keep the full raw assistant response in the existing parsing, cache and conversation history pipeline, including contextual lemma/POS extraction and subsequent requests. This is a presentation-only change; do not change the prompt protocol, API/SSE shape, cache keys, provider routing, contextual dictionary selection, or raw transcript persisted for follow-ups. Copy should contain only visible assistant explanation text, not the hidden protocol line.
- Regression: streamed `L` → `LEMMA:` → header/line ending → body, leading blanks/CRLF, cached completed replies, ordinary markdown and later literal lemma mentions, and an existing parser fixture with valid contextual lemma/POS. Assert raw response and next-turn history are unchanged, while Render/Copy output contains no leading metadata. Test each platform's actual explanation presentation path, including existing interactive examples.

**Local verification (2026-12-25):** the shared `contextualLemmaDisplayText` helper in `packages/utils/src/popup-lookup-cache.ts` passed 6/6 tests. Web Explain stream/restore/follow-up presentation and raw parser/history passed 5/5 focused tests. Native `components/dictionary/AiExplanation.tsx` passed the presentation-consumer regression (1/1) and full mobile TypeScript; Markdown, quote chips, timestamps and Copy are based on the visible text and the spinner remains until a visible body arrives. Chrome extension dictionary Explain rendering/clipboard and raw history passed 43/43 focused tests, including two new presentation cases; the extension currently assembles the SSE response before displaying it, so the shared partial-prefix guard is tested without claiming progressive extension playback. No release or device/provider QA is implied by these local checks.

### Regenerate rewrites history (one live branch)

Regenerate is **not** an in-place edit of a single bubble. Clicking it on reply
*N*:

1. Removes every message after reply *N* (permanently — the transcript keeps one
   live branch, so no reply is left on screen that no longer follows from its
   context).
2. Re-streams reply *N* with the **surviving** turns as the multi-turn history
   (`messages`), the same shape a follow-up sends, with the server-side cache
   bypassed for that turn.
3. Shows a one-line notice (`msg.regenerate_removed_turns`) reporting how many
   later replies were removed, so the truncation is visible rather than looking
   like data loss.

**Context is never lost.** The history sent with a follow-up — and with a
regenerated reply — is reconstructed from the live transcript:

- Each assistant turn contributes `{ role: 'assistant', content }` (its rendered
  text, or the serialized pattern + example explanations for an "Examples from
  Videos" turn — see below).
- Its user turn is the exact request that produced it (the stored prompt), which
  is what makes the **original prompt** part of every later request rather than a
  flat re-prompt. Restored turns (whose prompt is not persisted, see the storage
  note) fall back to the bubble label/text.
- The initial explanation is streamed **single-turn** (no history), and stays
  single-turn when regenerated, so it keeps hitting the existing `md5(prompt)`
  cache path.
- An "Examples from Videos" reply **is** included in the history, serialized to
  plain text (pattern heading + pattern + each matched line and its explanation).
  Omitting it left two consecutive `user` turns — a question with no reply before
  the next question — which broke the context outright.
- A free-form turn in the reader/video surfaces stores its typed question
  separately from the preloaded-content preamble, so regenerating it re-issues
  the question against the **current** surface content instead of a stale frozen
  copy.
- Preset buttons' used-once state is derived from the live transcript, so a
  preset spent by a turn the regenerate removed is offered again.

### Restored sessions lose the opening request (known leak, 2026-10-28)

A transcript persisted under a `storageKey` (reader / web reader / note / image /
book / video Ask AI) stores only `role` / `text` / `label` / `presetKey` — never
`prompt`, which embeds the full preloaded content and would blow the
`localStorage` / `AsyncStorage` quota. On restore, the opening request is
therefore gone, and `buildAiChatHistory`'s fallback fills the first **user** turn
with the assistant's own reply text (no preceding user bubble exists for the
initial explanation). The model is asked a follow-up whose grounding turn is its
own prior answer, not the request that produced it.

`apps/web/src/components/ai-explanation.test.tsx` characterization test
("sends the assistant reply as the user turn when the session was restored")
pins this behavior down. The fix is to persist a **compact** context (the word /
form / sentence, or a short `prompt` when it is small) and rebuild the opening
request on restore — the same approach `buildFreeFormPrompt` already uses for
regenerate — and to stop fabricating a user turn from `text`. Not implemented
yet.

Otherwise the multi-turn contract is verified end to end: `ai-explanation.test.tsx`
asserts the exact `POST /chatgpt/stream` body for the initial + free-form,
multi-turn and preset flows (the prior conversation is always attached), and a
live probe against the deployed endpoint answered a bare "请帮我区分容易混淆的
词" follow-up with "你上一轮问的是 `加わる`…", i.e. the server forwards
`messages` as documented.

### Configurable presets (`followUpPresets` prop)

Preset buttons are now a prop, not hardcoded. `AiExplanation` takes
`followUpPresets?: AiFollowUpPreset[]` (default `[]` — no preset buttons, only
the free-form chat). A preset is:

- `{ kind: 'prompt', labelKey, promptKey }` — a one-tap button that streams a
  prompt built from `promptKey` (resolved with `{ l1Name, l2Name, word,
  context, contextForm }` plus the shared backtick instruction).
- `{ kind: 'examples', labelKey }` — the "Examples from Videos" subs-search
  flow (a special, non-streaming fetch + LLM analysis).

`@langplayer/utils` exports `AiFollowUpPreset`, `DEFAULT_AI_FOLLOW_UPS` (the
dictionary preset set: the five word-aspect presets plus Examples from Videos),
and `presetKey()` (for used-once-per-transcript tracking). The dictionary popup
and detail tab pass `DEFAULT_AI_FOLLOW_UPS` to keep their historical buttons;
a future AI-chat surface can pass a different set or `[]`.

**Reader / video additions.** `AiExplanation` also accepts a `storageKey` — when
set, the chat transcript persists per entity (readers: per note / web page /
book; video: per video) and is restored on mount, plus a **Clear conversation**
button (web `localStorage`, mobile `AsyncStorage`). A video "Ask AI" surface
passes `onTimestampPress`; when set, `[MM:SS]` timestamps in replies render as
tappable chips that call back with the time in seconds (the caller seeks), and
`VIDEO_AI_TIMESTAMP_INSTRUCTION` is appended to prompts so the model cites the
subtitle `[MM:SS]` tokens (web: MarkdownExplanation remark plugin; mobile:
inline timestamp renderer). Timestamps render as chips **anywhere** in the reply —
including inside markdown headings and bold text, not just body paragraphs.

### Keyboard behavior in the mobile dictionary popup

The follow-up field and Send button stay in the same inline row. The popup
uses the shared keyboard-aware scroll view (ADR-0047) to scroll the focused
row above the software keyboard, including after a long explanation. Tapping
Send can submit the focused field without first dismissing the keyboard.
The popup scroll view owns avoidance; its inline composer does not add a
second keyboard inset.

### Tokenized-text action menu presets (`TEXT_ACTION_ASK_AI_PRESETS`)

On mobile, the action menu uses the same dialog as the reader (SPEC-087 §7.1).
Keep the top at 10% of the screen height. Fit the panel to its contents as the
answer streams, then scroll at 80% height or the smaller keyboard-adjusted cap.

The tokenized-text ⋯ action menu's **Ask AI** (the same `AiExplanation` chat)
passes `TEXT_ACTION_ASK_AI_PRESETS` — one-tap buttons *Summarize*,
*Difficult expressions*, and *Grammar points* — scoped to the selected text
block (`contentKey: 'text'`). The two non-summary presets set
`summaryInstruction: false` so they are not mis-shaped as a summary.
`TEXT_ACTION_ASK_AI_INITIAL_PRESET` auto-streams a **concise** explanation of
the block on open (`prompt.explain_selected_text`), replacing the previous
one-shot `buildExplainBlockPrompt` panel. A `summaryInstruction?: boolean` field
on the prompt preset controls whether the summary instruction is appended.

On mobile, a completed reply stays visible when the dialog switches from
streaming text to Markdown. A backticked phrase on its own counts as text.
If parsing produces no blocks, the dialog keeps showing the original lines.

**Video watch-page tab is the exception.** The video "Ask AI" tab (`VideoAskAi`
web / `VideoAskAiContent` mobile) reuses the same `TEXT_ACTION_ASK_AI_PRESETS`
but opens in **`demandMode`** — it does NOT auto-stream the initial
preset (no `TEXT_ACTION_ASK_AI_INITIAL_PRESET`), so it never shows a pre-loaded
"please provide the subtitles" reply. The full subtitle transcript is preloaded
as context (via `contentKey: 'text'` and `readerContent.text`) and the model
responds only when the user taps a preset button or sends a free-form message.
On the video tab the **non-summary** presets (Difficult expressions / Grammar
points) are further constrained by `VIDEO_AI_CONCISE_ITEMS_INSTRUCTION`: they
return at most 20 of the most difficult items (not one per line), open directly
with the first item (no summary/intro), and format each item as the expression /
structure itself as the heading → a brief explanation → one example line (with
its `[MM:SS]` timestamp, per `VIDEO_AI_TIMESTAMP_INSTRUCTION`). Because these
lists are discrete L2 spans, they also append the backtick instruction
(`prompt.explain_ticks`) so each expression / grammar structure renders as
interactive tokenized text (summary-shaped presets stay as untokenized prose).

### Multi-turn endpoint

`POST /chatgpt/stream` now accepts `{ prompt, messages }` in addition to the
single-turn `{ prompt }`. `messages` is the prior conversation
(`[{ role, content }]`); the server streams `[...messages, { role: 'user',
content: prompt }]`. With no `messages` it keeps the single-turn path
(cache key `md5(prompt)`), so the initial explanation still hits existing
caches. The client hook `useStreamingExplanation` exposes this via
`stream(prompt, { messages })`.

## Prompts

- **Inflection** — explain what the lemma (dictionary form) is, how the word is inflecting in the given context (including the inflected form when known), and the meaning of the inflected form.
- **Morphemes** — explain whether the word can be broken down into semantic parts (morphemes), and note any literal interpretations of the word.
- **Etymology** — give the etymology of the word.
- **Syntax** — explain whether the word is functioning as a syntactic element in the given context, and explain what the syntactical structure is (e.g. sentence structure, part of a phrase, a certain grammatical phenomenon, etc).
- **Synonyms** — list synonyms of the word and, for each synonym: give the head word (dictionary form) and its pronunciation; contrast it with the word in meaning and in use; and give example sentences illustrating the difference. When a context sentence is available, the synonyms are listed *for the word as used in that sentence* (the word's sense there), so the contrasts are tailored to the actual usage the user is looking at.

## Sample prompts

Synonyms is the only follow-up that asks for several items per entry (head word, pronunciation, contrast, examples), so its prompts are the longest. Both variants end up followed by the shared backtick-formatting instruction (`prompt.explain_ticks`) appended in code.

**Shared assembly (2026-08-30):** the word-explain prompt for the dictionary
entry ("Let DeepSeek Explain") and the reader "explain selected text" prompt are
now assembled by shared builders in `@langplayer/utils` —
`buildWordExplainPrompt` and `buildExplainBlockPrompt` — consumed by web and
mobile, and required for the Chrome extension (SPEC-135 EXT-23), so the clients
can never diverge again
(previously web/mobile each assembled the `prompt.*` templates in their own
code, and web vs mobile disagreed on the morphology instruction and the
explain-block backtick item). The `prompt.*` template strings remain centralized
i18n keys; the builders only own the assembly (context punctuation cleaning,
template selection, morphology/non-inflecting append for `zh/vi/th/lo/km`,
backtick instruction).

### Template — base (no context; dictionary entry page)

> Please list synonyms of the {l2Name} word "{word}". For each synonym, give the head word and its pronunciation, explain how it contrasts with "{word}" in meaning and in use, and provide example sentences illustrating the difference.

### Template — context variant (dictionary popup, sentence known)

> Please list synonyms of the {l2Name} word "{word}" in "{context}". For each synonym, give the head word and its pronunciation, explain how it contrasts with "{word}" in meaning and in use, and provide example sentences illustrating the difference.

### Fully resolved example (en, word = `run`, context = "She runs a company")

> Please list synonyms of the English word "run" in "She runs a company". For each synonym, give the head word and its pronunciation, explain how it contrasts with "run" in meaning and in use, and provide example sentences illustrating the difference.

Expected shape of the reply (markdown, with backticked L2 strings per `prompt.explain_ticks`):

```markdown
Here are synonyms of `run` as used in "She runs a company" (meaning: to manage, to be in charge of):

**`manage`** — /ˈmænɪdʒ/
- *Contrast*: `manage` emphasises running something smoothly and efficiently; `run` is more informal and broader (can also mean "operate" or "organise").
- *Example*: `She manages a team of twenty.`

**`lead`** — /liːd/
- *Contrast*: `lead` focuses on being in charge of people and direction; `run` is neutral about whether people are involved.
- *Example*: `He leads the marketing department.`
```

## Examples from Videos (AI usage-pattern grouping)

The **Examples from Videos** follow-up (`title.examples_from_videos`) is built on
the subs-search **Sort by AI** grouping (SPEC-081). Instead of a flat list of
picked examples, DeepSeek analyzes the subtitle-search hits and returns the
*single usage pattern* of the word — the one that best matches how the word is
used in the context sentence (when one is available), or the most
representative usage when the lookup has no context (dictionary entry page).

### Behavior

- The follow-up searches subtitles with `/subs-search` for every known form of
  the word (head + script variants + inflections; falls back to head +
  inflected surface form), up to `AI_EXAMPLES_LIMIT = 50` results.
- The Chrome extension is in scope for this flow but not yet at parity: it asks
  for `limit=5&context=2` with the lemma only and sends the raw lines as plain
  text, so it has no usage-pattern grouping and no example chips. Bringing it to
  the behavior in this section is SPEC-135 EXT-24.
- The first 50 results are serialized as a CSV payload (each video contributes
  the matched line ± 1 context line, matched line starred) and sent to
  `POST /chatgpt` together with the localized prose and — when present — the
  context sentence.
- The LLM replies with strict JSON:
  `{"heading": "<meaning in L1>", "pattern": "<syntax pattern in L2>", "examples": [{"video_id": <id>, "explanation": "<L1 text>"}]}`
  — one pattern, and up to `AI_EXAMPLES_MAX = 3` example results that follow it.
- The chat bubble renders a sort-by-AI-style pattern header (L1 heading on top,
  L2 syntax pattern beneath) followed by the example chips, each chip keeping
  its own per-result explanation of the word's usage in that video.
- Parsing (`parseAiExamplesResponse`) tolerates markdown fences, trailing
  garbage, and duplicate ids. If ranking fails, returns malformed output or
  selects no known IDs, show up to three distinct matching videos in search
  order without a usage heading or AI commentary. Only an empty match list
  shows `msg.ai_examples_failed`. A failed search request shows `msg.ai_chat_reply_failed`.

### Sample prompt task block (English, appended after the CSV payload)

> The {l2Name} word "{term}" is used in this sentence: "{context}". Identify
> the usage pattern of "{term}" in that sentence, then pick videos above whose
> matched lines follow that same pattern. Reply with ONLY strict JSON … with
> "heading" in {l1Name}, "pattern" in {l2Name}, and up to 3 "examples".

## i18n

New keys:

- Labels: `action.inflection`, `action.morphemes`, `action.etymology`, `action.syntax`, `action.synonyms`
- Prompts: `prompt.followup_inflection`, `prompt.followup_inflection_context`, `prompt.followup_inflection_context_form`, `prompt.followup_morphemes`, `prompt.followup_morphemes_context`, `prompt.followup_etymology`, `prompt.followup_syntax`, `prompt.followup_syntax_context`, `prompt.followup_synonyms`, `prompt.followup_synonyms_context`
- Free-form input: `placeholder.ask_follow_up` (input placeholder), `action.send` (send button label)
- Regenerate truncation notice: `msg.regenerate_removed_turns` — an ICU plural
  (`{n, plural, one {…} other {…}}`) counting the removed later replies. ICU
  keywords (`plural`, `one`, `other`, `#`) must stay untranslated; web renders it
  through next-intl, mobile through `intl.formatMessage` (its `useT` routes
  plural/select messages there).

All keys are translated in all 18 locales via `translations.csv` (header order: en, zh-Hans, zh-Hant, ar, de, es, fr, id, it, ja, ko, nl, pl, pt, ru, th, tr, vi), then regenerated to `packages/shared/locales/*.json` with:

```bash
node scripts/add-translation-key.mjs payload.json   # one payload per key
node scripts/sync-translations.mjs csv-to-json
```

## Implementation plan

### 1. Translations

- Add `placeholder.ask_follow_up` and `action.send` to `translations.csv` via `scripts/add-translation-key.mjs` — one payload per key, all 18 locales, translations supplied from multilingual knowledge (no external translation APIs).
- Regenerate locale JSONs: `node scripts/sync-translations.mjs csv-to-json`.

### 2. Shared config — `@langplayer/utils`

- Add `AiFollowUpPreset` (discriminated union: `{ kind: 'prompt', labelKey, promptKey }` | `{ kind: 'examples', labelKey }`), `DEFAULT_AI_FOLLOW_UPS` (the dictionary preset set), and `presetKey()` in a shared module, exported from the utils index.

### 3. Backend — `/chatgpt/stream`

- Accept `{ prompt, messages }`; stream `[...messages, { role: 'user', content: prompt }]`. Keep the single-turn path (no `messages`) for the initial explanation (cache key `md5(prompt)`). Add `ask_stream_messages` / `ask_stream_messages_with_cache` to `app_chatgpt`.

### 4. api-client — `useStreamingExplanation`

- Extend `stream(prompt, options)` to forward an optional `messages` list to the endpoint.

### 5. Web — `apps/web/src/components/ai-explanation.tsx`

- Add the `followUpPresets` prop (default `[]`) and drive the preset buttons from it (replacing the hardcoded `FOLLOW_UPS`).
- Replace the per-kind `buildFollowUpPrompt` variant machinery with a single `buildPresetPrompt` that resolves `promptKey` with `{ l1Name, l2Name, word, context, contextForm }` + the ticks instruction (context is carried by the multi-turn history).
- Add a free-form text input + send button; send the typed message as a new user turn with `stream(text, { messages: buildHistory() })`, where `buildHistory()` reconstructs prior turns from each completed assistant reply's `.prompt`/`.text`.
- Update the dictionary popup and detail tab to pass `followUpPresets={DEFAULT_AI_FOLLOW_UPS}` (preserving their historical buttons) and to satisfy the new multi-turn behavior.

### 6. Mobile — `apps/mobile/components/dictionary/AiExplanation.tsx`

- Mirror the web changes: `followUpPresets` prop, `buildPresetPrompt`, `buildHistory`, a `TextInput` + send button, and update the dictionary popup/detail tab callers to pass `DEFAULT_AI_FOLLOW_UPS`.

### 7. Docs

- Update `docs/specs/059-web-release-qa-checklist.md` AI Explain line (include the free-form input + configurable presets).

### 8. Verification

- `npx turbo typecheck` from the repo root (safe with dev servers running). No production builds unless explicitly requested.

### 9. Regenerate rewrites history (2026-10-06)

Supersedes the original "regenerate re-runs that reply's prompt in place"
behavior documented above (SPEC-035 line 21 before this change), which sent the
bare prompt with no `messages` — dropping the conversation context — and left
every later reply on screen.

- **Shared logic — `packages/utils/src/ai-chat-history.ts`** (exported from
  `@langplayer/utils` as `buildAiChatHistory`, `serializeExamplesTurn`,
  `buildFreeFormPrompt`, plus the `AiVideoExampleData` /
  `AiChatHistoryMessage` types), used by web and mobile alike so the two apps
  cannot drift the way they once did on the explain prompts. Unit-tested in
  `packages/utils/src/ai-chat-history.test.ts` (14 cases: prompt-pairing,
  original-prompt retention, the examples turn, `count` truncation, empty
  placeholders, restored-turn fallback, and the free-form request variants).
  - `buildAiChatHistory(messages, count)` takes the number of transcript entries
    to walk, so regenerate can rebuild the history of the turns its truncation
    keeps without waiting for a React state commit. "Examples from Videos" turns
    are included via `serializeExamplesTurn` (pattern heading + pattern + each
    matched line and its explanation) instead of being skipped.
  - The opening user turn of each reply is the stored prompt, falling back to the
    user bubble above it (a preset's label) and then to `text` for restored
    turns — the prompt is not persisted (see the storage note; a large book
    context would blow the quota).
- **Web** (`apps/web/src/components/ai-explanation.tsx`) and **mobile**
  (`apps/mobile/components/dictionary/AiExplanation.tsx`), in lockstep:
  - `handleRegenerate` slices to `[0 … target]`, rebuilds the prompt (for a
    free-form reader/video turn, from the typed question plus the CURRENT
    preloaded content — hence `buildFreeFormPrompt`), re-streams with
    `{ regenerate: true, messages: history }` (omitting `messages` for the
    initial single-turn explanation), and reports the drop count in
    `droppedByRegenerate` for the `msg.regenerate_removed_turns` notice.
  - Preset used-once state moved from a `usedFollowUps` Set to the derived
    `usedPresetKeys` (scanning `ChatMessage.presetKey`, now persisted), so a
    dropped turn frees its button again.
- **Chrome extension (implemented — SPEC-135 EXT-22..25, commits `e5750148e` / `d1cb34943` / `6630f0ad2` / `9de831cc7`):** the
  extension's `DictionaryCard` AI chat still one-shots `POST /chatgpt` per
  action — no streaming, no multi-turn `messages` history, no free-form input,
  no regenerate/copy, presets never retire — and it never passes the language
  names, so its prompt contains `undefined` for `$l1Name$`/`$l2Name$`. This
  paragraph used to say the extension was unaffected; that is withdrawn
  (2026-12-09), and bringing it to the behavior in this spec is tracked as
  [SPEC-135](135-chrome-extension-web-parity.md) EXT-22 (chat/streaming),
  EXT-23 (shared prompt assembly), EXT-24 (Examples from Videos) and EXT-25
  (interactive reply + selection actions).

### Empty replies: web had the fix, mobile did not (2026-12-06)

Reported from a dev build: "Let DeepSeek Explain" from the tokenized-text ⋯
action menu sometimes leaves a **finished, empty assistant bubble** (just the
regenerate/copy icons, no text, no error).

The web card had already been hardened against exactly this; mobile had only
part of the machinery, so the fixes below bring it to parity (and remove the
one remaining way a reply can be cached as empty).

- **One-shot auto-start.** The automatic first stream was guarded by
  `messages.length === 0`. That is *state*, so an effect re-run that happens
  before the appended placeholder commits starts a **second** stream, and
  `stream()` aborts the first — leaving the first (empty) bubble stranded
  forever, because the guard now sees a non-empty transcript and never
  re-fetches. Mobile now uses web's `initialStreamStartedRef`, reset on unmount
  (so a remount can start again) and on word change.
- **Placeholder reuse.** The auto-start reuses the newest empty assistant
  placeholder (`emptyAssistantIdRef`) instead of appending another empty
  bubble, so a retry cannot stack empty bubbles. Follow-up, free-form, and
  regenerate turns still always append.
- **Diagnostics.** Mobile now passes `useStreamingExplanation`'s diagnostics
  callback (as web does) and logs `chars` / `sseLines` / `parsedChunks` /
  `skippedPayloads` / `malformedLines` / `sawDone` / `httpStatus` /
  `durationMs` / `aborted` / `error`. `chars === 0` with no error is the
  signature of a genuinely empty reply as opposed to an abort or an HTTP
  failure. The initial turn's exact prompt is logged too — previously only the
  follow-up and free-form turns logged theirs, which is why this report had
  nothing to diagnose from.
- **Visible failure.** A finished assistant turn with no text (and no video
  examples) now renders `msg.ai_chat_reply_failed` ("Couldn't get a reply.")
  instead of a silent empty bubble, with regenerate still available.
- **A word change drops the old transcript.** When the same card instance is
  reused for a different word (dictionary popup), the previous transcript is
  cleared so the new word auto-fetches rather than showing the old answer. A
  `storageKey` session is keyed by its entity, not the word, and is left alone.
- **The server no longer caches an empty reply** (`zerotohero-python-server/
  app_chatgpt.py`). `save_to_cache` skipped empty content, and the read path
  (`get_cached`) treats a stored empty entry as a miss. Previously
  `''.join(chunks)` was cached unconditionally, and a hit replay is
  `for i in range(0, len(cached), 4)`, so a stored `''` replayed **zero**
  chunks: the stream ended successfully with no text and no error, and the
  empty answer was then served for that prompt forever — a one-off empty model
  response became a permanent empty bubble. Empty entries already in the cache
  are now skipped and overwritten by the next real response (no cache purge
  needed).

### 10. Chrome extension (implemented — SPEC-135 EXT-22..25, 2026-12-09)

The extension popup `DictionaryCard` now implements the behavior above: shared
prompt assembly with real language names, a multi-turn chat over
`/chatgpt/stream` (the background relay returns the SSE body, so the reply
fills on completion rather than token-by-token), free-form input, conversation
history, regenerate/copy, and presets that retire once used. The port order
below is the historical plan:

1. **EXT-23 first** — consume `buildWordExplainPrompt` (pass real `l1Name`/
   `l2Name` + `prompt.explain_ticks`), which fixes the literal `undefined` in
   the prompt with no UI change.
2. **EXT-22** — stream `/chatgpt/stream` through the extension's `apiFetch`/
   `bgFetch` relay, then the chat transcript, free-form input, history,
   regenerate/copy and derived preset retirement (`buildAiChatHistory`).
3. **EXT-24** — Examples from Videos: web limit/context, form terms, structured
   pattern + example chips and playback.
4. **EXT-25** — render backticked L2 spans through the tokenized renderer, and
   add the selection tooltip / phrase cards where the popup hosts a selection.

Verification mirrors §8/§9 on the extension: typecheck (shared packages), build
(`node apps/chrome-extension/build.mjs`), permission audit, and the AI-log lines
that show the streamed turn count and prompt names.
