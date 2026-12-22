# SPEC-128: Onboarding & Level Setup — the language sequence and the level prompt

## Metadata

- **Spec ID**: SPEC-128
- **Feature**: The onboarding sequence as built — sign-up/sign-in entry, the L1/L2 picker, the level
  step, and the same level step when a learner switches to a language with no level yet
- **Status**: complete (documented retrospectively, 2026-12-05 — the behaviour shipped in
  `ae0673b66`; this spec records it, it did not precede it). Amended 2026-12-09 for the
  cloud-aware gate and the level step's button labels (3.13.0).
- **Created**: 2026-12-05
- **ROADMAP Phase**: Phase 2 — Auth + Core Navigation
- **See also**:
  - [SPEC-001 — Language Selection & Routing](001-language-selection.md) — the URL contract this
    sequence hands over to.
  - [ADR-0017](../adr/0017-unified-language-picker.md) — the single responsive picker used on both
    platforms; the wide/narrow split this spec's layout sits on.
  - [SPEC-127 — Vocabulary Level Test](127-vocabulary-level-test.md) — the level the step offers to
    measure, and the test link's gating.
  - [SPEC-108 — Web Function Invocation Budget](108-web-function-invocation-budget.md) — why the
    `/[l1]/[l2]` subtree (which contains the level-setup route) may not use request-time APIs.
  - [ADR-0042](../adr/0042-settings-modal-container.md) — settings as the profile destination that
    also exposes the level picker.

## Overview

A new learner picks a language pair and then is asked one question: **what level are you?** That
answer — `progress[l2].level`, a 1–7 value — is the input every difficulty surface reads: the video
level filter, hard-word highlighting in subtitles and the reader, the recommendation queue, and
SPEC-066's new-card ordering. Until 2026-12-05 it could only be set in the profile, after the
learner had already watched something with a default level.

This spec documents the shipped sequence:

```
register / verify / login
        │
        ▼
/language-select  ──step 1──▶  L1 + L2 (+ Chinese script toggle)
        │                         │
        │                         └─ pair persisted in user settings (last-used pair)
        ▼
   level stored for the L2?
        │ no                                   │ yes
        ▼                                      ▼
   step 2: "What's your level?"          /[l1]/[l2]/explore
   level select · test link · Skip · Save
        │
        ├── Save (or Skip) ──▶ /[l1]/[l2]/explore
        └── "Not sure? Test my level" ──▶ /[l1]/[l2]/level-test
```

and the same question at the other moment a level is missing — when switching into a language the
learner has never set up:

```
switcher → new L2 has no level? ──yes──▶ /[l1]/[l2]/level-setup → explore
                                 └─no──▶ the page they were on (web) / Explore (mobile)
```

Both platforms have it: web routes through `/[l1]/[l2]/level-setup`, mobile through the modal
`app/level-setup.tsx`.

## Why a step rather than a settings row

Three reasons, in order of weight:

1. **The default is not neutral.** With no level, the video filter and hard-word highlighting fall
   back to a middle default; a beginner sees B2 content and an advanced learner sees beginner
   content. Asking once at the start is cheaper than every learner discovering the setting later.
2. **The picker already has the learner's attention.** Onboarding is the one moment where a
   question about the learner is expected; the same question inside Settings is a maintenance task.
3. **The test needs a home.** SPEC-127's test is a 4-minute investment; offering it next to the
   level question, with Skip beside it, is the only place in the product where the trade is obvious.

## The sequence, step by step

### Entry points

| Entry | Destination | Note |
|---|---|---|
| Register, e-mail verified | `/language-select` | `register/page.tsx` — `router.push(verifyEmail ? getExploreUrl() : '/language-select')` |
| Verification link (`/auth/verified`) | `/language-select` after 2 s | the confirmation screen |
| Login | explicit `callbackUrl`, else the restored pair `/{l1}/{l2}/explore`, else `getExploreUrl()` | cloud `settings_v2.languagePair` wins over the cookie fallback |
| Landing pages / 404 / footer | `/language-select` | public header, not-found body, pricing CTA |

`getExploreUrl()` (`lib/last-language-pair.ts`) returns the pair from the `l1`/`l2` cookies, or
`/language-select` when either is missing — so a browser with no pair lands on step 1 regardless of
which door it came through.

### Step 1 — languages

`LanguagePicker` (ADR-0017), fullscreen variant, title shown. On confirm it:

1. persists the Chinese script preference when the L2 is `zh` (traditional/simplified);
2. records the pair as the last-used pair in user settings (`setLanguagePair` from
   `SettingsContext`, i.e. cloud-backed — this is what survives a device change and what the login
   redirect reads);
3. hands `(l1, l2)` to the page, which decides between step 2 and Explore.

**Layout:** the page clamps the picker to `max-w-5xl`. Before that it stretched edge to edge on a
2831 px monitor, and two columns of short language names read as one wide table.

### Step 2 — the level

`LevelSetup` ([level-setup.tsx](../apps/web/src/components/level-setup.tsx)):

| Element | Behaviour |
|---|---|
| Title | `level_setup.title` — "What's your level?" |
| Body | `msg.set_level_for_recommendations` — "Set your current {l2} level for personalized video recommendations." |
| Select | `LanguageLevelSelect`, all seven levels, the L2's primary scale (HSK / JLPT / TOPIK / IELTS / CEFR) with CEFR fallback (Chinese level 7 uses HSK 7-9 instead) |
| Test offer | `level_test.cta_profile` — "Not sure? Test my level" → `/[l1]/[l2]/level-test`; **rendered only when `supportsLevelTest(l2)`**, because the test route 404s otherwise. Clicking it records `/[l1]/[l2]/explore` as the return target (one-shot session key, 30-minute TTL), so applying a level at the end of the test finishes the step instead of stranding the learner on the result |
| Primary | `action.continue` — enabled only once a level is chosen; writes `progress[l2].level` on selection, so Skip never undoes a choose-then-change |
| Secondary | `action.skip` — always available, writes nothing |

Both labels render inside `<Text className={buttonTextClass(variant)}>`: the app `Button` is a bare
`Pressable` and React Native drops a raw string child, which shipped the primary as an unlabelled
purple bar (fixed 2026-12-09). The select shows the stored level once it arrives, never overriding a
choice already made.

The card is centred (`mx-auto w-full max-w-xl`) inside the clamped page.

### Exit

Both buttons land on `/[l1]/[l2]/explore`. The flow has **no `next` parameter**: a learner who
chose a level mid-watch from the switcher is not returned to the video (see § *Open questions*).

Skip is a first-class exit, not a failure: the learner has watched nothing yet, and the level step
is a convenience. Nothing on this screen is gated on the answer.

## Switching languages

| | Web | Mobile |
|---|---|---|
| Trigger | `LanguageSwitcher` (header) → `LanguagePicker` dialog | `LanguageSwitcher` (drawer header) → `LanguagePicker` dialog |
| Level check | `readStoredLevel(newL2)` — synchronous localStorage read | `readStoredLevel(newL2)` — one SecureStore read |
| Missing → | `setLanguagePair(newL1, newL2, 'level-setup')` | `router.push('/level-setup')` |
| Present → | the previous destination (`pickRedirectTarget(pathname) ?? 'explore'`) | Explore when L2 changed, same page for an L1-only change |
| The step | `/[l1]/[l2]/level-setup` (static page in the pair subtree) | `app/level-setup.tsx` (modal) |
| After Save/Skip | `router.replace('/{l1}/{l2}/explore')` | `router.replace('/(tabs)/(media)')` |

Two rules the check follows:

- **Only on an L2 change.** The level is per L2, so switching the *interface* language (L1) never
  asks.
- **Only when absent.** `undefined` is the trigger; a stored level is never re-asked, and `0`/`8`
  cannot occur (the parser clamps to 1–7, anything else reads as `undefined`).

### Reading the level before navigating

Both platforms need the answer *inside a handler*, before navigation, so the hook-based readers are
not usable there:

```ts
// web — apps/web/src/hooks/use-progress.ts
export function readStoredLevel(l2Code: string): number | undefined;

// mobile — apps/mobile/hooks/use-progress-level.ts
export async function readStoredLevel(l2Code: string): Promise<number | undefined>;
```

The web reader parses the `zthProgress` store synchronously; the mobile reader awaits one
SecureStore read and populates the module-level cache the hooks already use.

**`zthProgress` is a cache, not the source of truth.** On a freshly signed-in device it is empty
while the account already has the level, so a local-only read would re-ask a question the profile
has answered (the 3.13.0 defect: signing in as an existing learner on the Redmi tablet showed the
level step for French at C1). Mobile therefore gates on
`readLevelForGate(l2Code): { level, source }` — `readStoredLevel` first, then `GET /progress` for an
authenticated learner, seeding SecureStore with the value it found so later gates and surfaces read
it locally. `source` is `local` / `cloud` / `none` and is logged, which is how the gate's decision is
diagnosed.

**Web still reads local storage only** (`readStoredLevel`) — the same hole, not yet ported: its two
handlers are synchronous. Treat that as a known gap, not as intended behaviour.

## Storage & state

| What | Where | Written by |
|---|---|---|
| Level, 1–7, per L2 | `progress[l2].level` — localStorage + `PUT /progress` | `useProgress(l2).setLevel`, from the step's select and the profile |
| Last-used pair | cloud user settings (`settings_v2.languagePair`), plus `l1`/`l2` cookies (middleware) | step 1's confirm |
| Chinese script preference | `settings[zh].display.traditional` | step 1's confirm |
| Onboarding step in progress | React state only | — |

Nothing about the onboarding sequence itself is persisted: a learner who reloads on step 2 is back
on `/[l1]/[l2]/explore`, with whatever level they had (possibly none). That is deliberate — the
step is cheap to show again and carries no progress worth resuming.

## Gating

| Gate | Effect |
|---|---|
| `progress[l2].level` undefined locally **and** on the server | step 2 / the switch prompt appear |
| `supportsLevelTest(l2)` | the test link appears; the route exists (same predicate as Word List) |
| No gate on the level step itself | any of the 110 L2s can have a level; only the *test* needs level data |
| `[l1]/[l2]` subtree static | the level-setup route is a static page: no `searchParams`, no request-time API (SPEC-108) |

## Strings

| Key | Where | English |
|---|---|---|
| `level_setup.title` | step title | "What's your level?" |
| `msg.set_level_for_recommendations` | step body, profile | "Set your current {l2} level for personalized video recommendations." |
| `level_test.cta_profile` | both level steps, profile | "Not sure? Test my level" |
| `action.continue` / `action.save` | primary button (onboarding / after switching) | "Continue" / "Save" |
| `action.skip` | secondary button | "Skip" |
| `title.select_language`, `msg.popular_languages`, `msg.all_languages`, `msg.select_your_level` | step 1 and the mobile picker | — |

`level_test.cta_from_word_list` ("Not sure which level you are? Take the test") was **deleted** on
2026-12-05 along with the Word List header link: one offer needs one wording, and the Study menu
already carries the test on that page.

## States

| State | What the learner sees |
|---|---|
| Step 1, no pair yet | picker with the welcome title, defaults `en` → unset L2; Next disabled until an L2 is chosen |
| Step 1 → step 2 | the card replaces the picker; no page load |
| Level exists | no step 2 at all — straight to Explore |
| Level exists only on the server (fresh device) | no step 2 — the gate resolves it from `GET /progress` before deciding |
| Step 2, nothing chosen | select shows the placeholder; Continue disabled; Skip enabled |
| Step 2, chosen | Continue enabled; the level is already written (so a later change is honoured) |
| Test clicked | `/[l1]/[l2]/level-test`; the learner returns to Explore from the result, not to the step |
| Switch, level missing | level-setup page/modal, then Explore |
| Switch, level present | previous destination (web) / Explore (mobile) |
| Switch, same L2 | no prompt, no navigation change |

## Edge cases

- **L1-only switch** — the level is per L2, so nothing is asked; the page reloads in the new
  interface language.
- **Deep-linked switch to an L2 with no level** — the destination is dropped in favour of the level
  step; the learner ends on Explore rather than the video or entry they asked for.
- **A pair with no L2 chosen** — Next stays disabled; `handleConfirm` returns early.
- **Reload mid-flow** — step 2 is not resumed; the learner lands on Explore with the level as it was.
- **`readStoredLevel` on the server** — the web helper returns `undefined` without `window`; the
  call sites are all client handlers, so this only guards against misuse.
- **Legacy level values** — `"4"` (string) parses, `0`/`8`/`"abc"` read as unset and therefore
  prompt again.

## Decisions (recorded retrospectively)

| # | Decision | Why |
|---|---|---|
| **D1** | The level is asked **in onboarding**, not only in the profile. | Every difficulty surface reads it; asking after the first video means the first video is mis-filtered for everyone. |
| **D2** | It is a **second step**, not a modal over the picker. | The picker is already busy (two panes, search, script toggle); a modal over it competes with its own focus. A step also gives the test offer somewhere to live. |
| **D3** | The prompt appears **on switching into an L2 with no level**, not as a banner or a settings nag. | It is the only other moment the value is missing and the learner is already changing something related. |
| **D4** | **Skip is always available** and writes nothing. | The level can be changed later; blocking the product behind a six-option question would be hostile. |
| **D5** | **One wording** for the test offer; the Word List link and its key are gone. | Two sentences for one offer read as two features. |
| **D6** | The onboarding picker is clamped to `max-w-5xl`. | The bi-panel stretched edge to edge on a wide monitor and read as one table. |
| **D7** | **No `next` parameter** on the level step. | The route lives in the static pair subtree, where query params are what flips a route dynamic (SPEC-108); Explore is an acceptable landing after a 5-second question. Recorded as a limitation, not a design preference. |

## Acceptance criteria (as built)

1. A newly verified account lands on `/language-select`; confirming a pair with no stored level
   shows the level step; confirming one with a level goes straight to Explore.
2. The level step offers the test only for an L2 where `supportsLevelTest(l2)` is true.
3. Save writes `progress[l2].level` and lands on Explore; Skip leaves the level untouched and also
   lands on Explore.
4. Switching to an L2 with no level, from the web header switcher or the mobile drawer, shows the
   level step and then Explore; switching to an L2 that has one does not ask.
5. An L1-only switch never asks for a level.
6. The Word List header shows no test link on either platform, and no locale contains
   `level_test.cta_from_word_list`.
7. The level step is centred on a wide viewport and the onboarding picker is clamped.
8. Taking the test from the level step and applying a level returns to Explore (web and mobile);
   taking it from the Study menu leaves the result on screen.
9. `npx turbo typecheck` passes for both apps; `npm run build:check -w apps/web` lists
   `/[l1]/[l2]/level-setup` for each supported pair.
10. A learner who signs in on a new device is not asked for a level the account already has:
    confirming a pair whose level lives only on the server goes straight to Explore on that level
    (mobile; see the web gap under *Reading the level before navigating*).

## Accepted gaps (reviewed 2026-12-05)

Every question this spec raised has been answered. What remains is accepted, not pending.

| Question | Decision | Why |
|---|---|---|
| **Returning to the destination.** Switching languages mid-video drops the destination, because the step carries no `next` (D7). | **Accepted.** | The alternative — carrying the target in a session-storage key — removes the loss without touching the static route, but it is a second navigation mechanism for a five-second question. If a learner complains about losing a video, that is the moment to build it. |
| **The never-switchers.** A learner who never changes L2 never meets the step; only the profile link catches them. | **Accepted, documented.** | The profile link is permanent and the switch prompt covers everyone who changes language. A prompt on Explore mount would fire for the segment least likely to want it and would need its own "already asked" state to stay quiet. |
| **Mobile screen tests.** The two mobile screens are covered by typecheck only. | **Accepted for now.** | The repo has no RN component-test harness (SPEC-127 § *Implementation status*); adding one is its own piece of work, not a rider on this flow. |
| **Wording.** The title is a question, the offer is "Not sure? Test my level". | **Keep as is.** | The offer stays directly under the dropdown, in the position a learner looks after deciding the dropdown is hard. The title/offer split reads as question-then-escape, not as two offers. |
| **Onboarding length.** Step 2 is a screen the picker could carry inline. | **Keep the second step.** | Inline would save one screen, but it puts a third control group inside the picker's own layout (two panes, search, popular list, script toggle), makes the commit button ambiguous for an optional answer, and leaves no room for a test link that navigates away mid-flow. On mobile, where screens cost more, the inline row is the natural compression if this ever needs shortening. |

## Implementation notes

| Piece | Path |
|---|---|
| Onboarding route (web) | `apps/web/src/app/(public)/language-select/page.tsx` (+ `language-select-flow.tsx`) |
| Level step component (web) | `apps/web/src/components/level-setup.tsx` |
| Switch prompt (web) | `apps/web/src/app/[l1]/[l2]/level-setup/page.tsx` (+ `level-setup-view.tsx`) |
| Switcher (web) | `apps/web/src/components/layout/language-switcher.tsx` |
| Level read (web) | `apps/web/src/hooks/use-progress.ts` — `readStoredLevel` |
| Onboarding route (mobile) | `apps/mobile/app/select-language.tsx` |
| Level step (mobile) | `apps/mobile/app/level-setup.tsx`, `apps/mobile/components/settings/LevelPicker.tsx` |
| Switcher (mobile) | `apps/mobile/components/layout/LanguageSwitcher.tsx` |
| Level read (mobile) | `apps/mobile/hooks/use-progress-level.ts` — `readStoredLevel` (local) and `readLevelForGate` (local → `GET /progress` → seed, used by both gates) |
| Return target | `apps/web/src/lib/level-test.ts` / `apps/mobile/lib/level-test.ts` — `setLevelTestReturnTo` / `takeLevelTestReturnTo` |
| Picker (both) | `apps/web/src/components/language-picker*.tsx`, `apps/mobile/components/LanguagePicker.tsx` (ADR-0017) |
| Last-pair fallback | `apps/web/src/lib/last-language-pair.ts` |

### Switcher level badges (2026-12-22)

In the header language switcher's learning-language (L2) list only, display a compact, color-coded badge immediately before the language code (including the selected row), when the learner has a valid stored level for that language. Use the existing language level scale: CEFR and JLPT labels omit the prefix (A2, N1), while numeric exam labels retain the distinguishing prefix (HSK 2, TOPIK 3). For levels outside an exam's supported range use the existing CEFR fallback, except Chinese level 7, which is always HSK 7-9 (using the 2025 display fallback without altering the numeric value or 2010 syllabus). Levels are read together from the persisted progress store when the switcher opens; no default, invented or unset level appears, and the L1 list and onboarding picker are unchanged.

### Remove a stored level (2026-12-22)

Profile exposes a localized Clear level link next to the test link when an explicit level is stored; the dropdown displays No level selected after clearing. The action clears only the current learning language's preference, retaining study time, goals, test history and other languages. Persist an explicit null locally and send an explicit clearLevel flag with the progress update (ordinary missing/legacy null levels still mean leave unchanged on write). Server reads include null for an unset level, so other updated clients do not resurrect the stale value. A cleared level removes the switcher badge and uses the normal recommendation fallback; it remains genuinely unset for the existing level-setup gate.

Completed-test history sync (SPEC-127) is independent of the stored profile level: clearing the preference does not remove completed attempts or change the user's history on any device.
