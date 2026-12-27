# Settings Architecture

> ADR-0068 and [SPEC-155](../specs/155-settings-fields.md) govern V2 field writes. Whole-object PUT and row LWW below describe legacy clients only.

## Metadata
- **Arch ID**: ARCH-011
- **Feature**: Settings storage, mutation, and synchronization
- **Status**: as-built (web + mobile); the V2 design below is implemented —
  see [Current Implementation](#current-implementation-web--mobile-2026-08-24)
  and the
  [known issue](#known-issue-settings_v2-resets-to-default-debug-in-progress-2026-08-24)
  at the top of this page
- **Created**: 2026-07-17
- **Last updated**: 2026-10-18 (per-L2 vs global table rewritten to the as-built schema; `display.translation` moved per-L2; settings sync endpoints corrected to the `/user-settings` row API)
- **ROADMAP Phase**: Cross-cutting (all phases)
- **Scope**: Classic (legacy, `settings_classic` only), GO (reference),
  Next.js Web (active, `settings_v2`), React Native Mobile (active,
  `settings_v2`)

---

## ⚠️ Known Issue — settings_v2 resets to default (debug in progress, 2026-08-24)

**Symptom:** settings intermittently reset to defaults ("from time to time")
across devices sharing the `settings_v2` column (web + mobile).

**Ruled out so far:**
- **Classic Nuxt** — only reads/writes `settings_classic`; never touches
  `settings_v2` (verified: `store/settings.js` + server `upsert_settings`
  `coalesce` keeps the columns independent). Classic's own reset bug is
  isolated to classic.
- **Chrome extension** — originally device-local only; SPEC-135 EXT-30 added
  `GET/PUT /user-settings` sync. It is no longer ruled out (see the incident
  below).

**Root cause (first pass, fixed):** the confirmed production root cause
(commit `32154e91`, 2026-08-18) was `createSettingsV2()` stamping fresh
defaults with `ts = now`, which outranked the user's saved copy in LWW and,
via the debounced PUT / outbox, destroyed the cloud row. The fix made fresh
defaults carry an **epoch ts** so they lose LWW. The same failure mode was
still reachable through **persist-before-hydration** vectors and was closed in
commit `c90214e8` (2026-08-24): `persist()` drops+logs writes while the
in-memory state is pristine defaults, Settings → Display gates `ensureL2` on
`cloudHydrated`, and mobile's `update*` setters no longer build patches from
stale render closures.

**Additional reset paths fixed (2026-12-16).** Mobile used to mirror the
language pair during startup before the cloud read. Even a skipped persist
advanced the in-memory timestamp and could cause the cloud row to lose.
Mirroring now waits for a successful read for the active account and skips
unchanged pairs. Both apps retain the remote timestamp on restore, including
mobile sync pulls. Web promo dismissals use the existing settings provider
so a separate snapshot cannot overwrite newer edits in the same tab. Web
sends each debounced edit even if a previous request is still pending.
Whole-row last-write-wins still applies to concurrent edits across devices.

**Reset incident (2026-12-27, 07:06:45 UTC).** Production sync history
confirmed a whole-row `PUT /user-settings` immediately after a GET in
the same second, without a referrer. The preceding settings snapshot
(`ts=2026-12-27T07:01:50.634Z`) had review daily limit 200, Quick Gloss
off, an explicit Spanish reader voice, and seven L2 entries. The replacement
had daily limit 20, Quick Gloss on, automatic voice, and two L2 entries
(en/ja). This is consistent with extension migration: `migrateLegacySettings`
stamped a fresh defaults-filled blob with "now"; `hydrateSettings` then
uploaded that blob on a larger local timestamp, and `putSettingsBlob` gave
the write a fresh server LWW timestamp without a device identifier. This is
a strong code-path match, not proof of the precise device or client.

**Phase 1 — extension bootstrap hardening (owner approved).** Existing
cloud settings always win over an unverified local or migrated cache, regardless
of its timestamp; hydration itself never PUTs. A successful authenticated GET
with explicit null is distinct from failed, malformed, or unavailable GET.
Only explicit settings edits and promo dismissals are eligible writes: store
their intended leaf changes locally, scoped to the authenticated account.
Apply them to a fresh verified cloud base, or defaults after confirmed absence,
not a stale cached blob; if GET/PUT fails, retain pending intents and retry.
A successful legacy PUT is not an acknowledgement: read back the intended
leaves before clearing pending work, since a lost LWW write also returns 200.
Do not synthesize unedited fields as explicit mutations, including unrelated
per-language speech settings. Logged-out edits stay local. Pending work and
delayed responses must never cross account boundaries. An authenticated
write sends its freshly reconciled blob timestamp and a stable install
identifier. This interim GET/PUT path narrows the race but is still whole-row
LWW with concurrent web/mobile writes; phase 2 will replace the settings
writers with an atomic leaf-patch API.

**Diagnostics shipped (2026-08-24):**
- `ab8efbb9` — durable `lp_settings_diag` ring buffer
  (`packages/utils/src/settings-diagnostics.ts`) recording every settings
  event (local load, hydrate apply/skip, persist-skip, PUT/outbox, user-change
  reset, `clearUserData` wipe). Deliberately NOT wiped on logout. Web:
  reload reads `[settings] recent diagnostics:`, or run
  `window.__settingsDiag()` in DevTools. Mobile: boot log via Metro
  (SecureStore-backed).
- `ae5fa87e` (monorepo) + `9080cea` (python server repo) — stable per-install
  device id (`lp_device_id`) sent with every settings write, and server-side
  **write-attribution logging** on both write paths.

### Debug protocol — what to do when the reset happens next

1. **Server logs first (authoritative cross-device view).** Both settings_v2
   write paths now log attribution:
   - web → `PUT /user-settings`: `[user_data_columns] PUT /user-settings ok
     user=… device=… ts=… settings_v2.ts=… dailyNewLimit=… dayStartHour=…`
     (`routes/user_data_columns.py`)
   - mobile → `/sync/push` outbox: `[sync] settings upsert user=… device=…
     ts=… settings_v2.ts=… dailyNewLimit=… dayStartHour=…` (`utils_sync.py`
     `_h_settings`)
   Look for the last few writes before the reset. A **defaults push** shows
   `dailyNewLimit=20 dayStartHour=4` — that line names the `device=` that
   wrote it and the client `ts=` that beat the saved copy in LWW.
2. **Correlate with the client ring buffer** on the affected device: boot log
   `[settings] recent diagnostics:` or `window.__settingsDiag()` (web).
   `hydrate APPLY cloud … review: {dailyNewLimit:20,…}` means the cloud row was
   already defaults when it arrived; `persist SKIPPED` lines mark the
   protected window from `c90214e8`.
3. **If the culprit is still unexplained**, capture: the full
   `[settings]`/`[sync]` console lines around the reset, the server log window,
   and which platform(s)/device(s) were in use. The next agent should read
   this section plus the implemented hooks below.

**Note:** the diagnostics require the updated builds — web/mobile clients
must be rebuilt/redeployed (device id + ring buffer) and the Flask server
restarted (write-attribution logs) for the lines above to appear.

---

## Overview

Settings control the user's display preferences, learning parameters, and UI behavior. They span three categories:
1. **Display** — phonetics, translations, script variant, theme
2. **Learning** — daily new card limit, quiz mode
3. **Speech** — TTS voice, speech rate

This document analyzes how settings are stored, mutated, and synced across all three apps, identifying gaps and divergence.

---

## Settings Inventory

### All Settings Across Three Apps

| Setting | Classic | GO | Next.js Web | Type | Per-L2? | Synced to Cloud? |
|---|---|---|---|---|---|---|
| `showTranslation` | ✅ `true` | ✅ `true` | ✅ `true` | boolean | Classic: ✅ / GO: ❌ / Web: ❌ | Classic: ✅ / GO: ❌ / Web: ❌ |
| `showPhonetics` | ✅ `true` | ✅ `true` | ✅ `true` | boolean | Classic: ✅ / GO: ❌ / Web: ❌ | Classic: ✅ / GO: ❌ / Web: ❌ |
| `showDefinition` | ✅ `false` | ✅ `false` | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `useTraditional` | ✅ `false` | ✅ `false` | ✅ `false` | boolean | Classic: ✅ / GO: ❌ / Web: ❌ | Classic: ✅ / GO: ❌ / Web: ❌ |
| `showQuickGloss` | ✅ `true` | ✅ `true` | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `autoPronounce` | ✅ `true` | ✅ `true` | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `quizMode` | ✅ `false` | ✅ `false` | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `darkMode` / `skin` | ✅ `"dark"` | ✅ `true` | ❌ | boolean/string | ❌ | Classic: ✅ |
| `zoomLevel` | ✅ `0` | ❌ | ❌ | number (0–7) | Classic: ✅ | Classic: ✅ |
| `useSerif` | ✅ `false` | ❌ | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `showByeonggi` | ✅ `true` | ❌ | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `showPinyinForHigherLevelWordsOnly` | ✅ `false` | ❌ | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `phoneticsOnly` | ✅ `false` | ❌ | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `disableAnnotation` | ✅ `false` | ❌ | ❌ | boolean | Classic: ✅ | Classic: ✅ |
| `voice` (TTS) | ✅ `null` | ❌ | ✅ `undefined` | string? | Classic: ✅ / Web: ❌ | ❌ |
| `rate` (TTS) | ❌ | ❌ | ✅ `0.75` | number | ❌ | ❌ |
| `speed` (playback) | ✅ `1` | ❌ | ❌ | number | ❌ | Classic: ✅ |
| `autoPause` | ✅ `false` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `collapsed` | ✅ `false` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `karaokeAnimation` | ✅ `true` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `useSmoothScroll` | ✅ `false` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `dailyNewLimit` (SRS) | ❌ | ❌ | ✅ `20` | number | ❌ | ✅ (via srs_progress blob) |
| `mode` (transcript/subtitles) | ✅ `"subtitles"` | ❌ | ❌ | string | ❌ | Classic: ✅ |
| `subsSearchLimit` | ✅ `true` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `muteAutoplay` | ✅ `false` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `adminMode` | ✅ `false` | ❌ | ❌ | boolean | ❌ | Classic: ✅ |
| `preferredCategories` | ✅ `[]` | ❌ | ❌ | string[] | ❌ | Classic: ✅ |
| `tvShowFilter` | ✅ `null` | ❌ | ❌ | string? | Classic: ✅ | Classic: ✅ |
| `categoryFilter` | ✅ `null` | ❌ | ❌ | string? | Classic: ✅ | Classic: ✅ |
| `corpname` | ✅ `null` | ❌ | ❌ | string? | Classic: ✅ | Classic: ✅ |

### Per-L2 vs Global

> **Rewritten 2026-09-11 to the as-built state.** The previous version of this
> table was written against the *V2 design draft* and had drifted from the
> shipped schema in three ways: it listed `definition` as global (it is
> per-L2), it listed `autoPronounce` / `disableAnnotation` as global (neither
> exists in V2), and it used the draft's `global.*` / `interaction.*` wrapper
> names (the shipped blob is flat — see the structure below). Every row here is
> verified against `packages/shared/src/types.ts` and the settings screens of
> both apps.
>
> **Also on 2026-09-11:** `display.translation` (translation lines) moved from
> global to per-L2 — it appears in the per-language table below, not the global
> one. See [Migration](#migration-displaytranslation-global--per-l2-2026-09-11).

#### Structure as built

The shipped `SettingsV2` has **no `global` wrapper**: global settings are
top-level sections, and every per-language setting lives under `l2[code]`.

```
SettingsV2
├── v: 2
├── ts: string                                    ← single LWW timestamp (§Conflict Resolution)
├── tokenizedText: TokenizedTextSettings          ← GLOBAL (Display tab)
├── display: DisplaySettings                      ← GLOBAL (Display tab)
├── playback: PlaybackSettings                    ← GLOBAL (Playback tab)
├── review: ReviewSettings                        ← GLOBAL (Review tab)
├── search: SearchSettings                        ← GLOBAL (Search tab)
├── languagePair?: LastLanguagePair               ← GLOBAL / cloud
└── l2: Record<string, L2Settings>                ← PER-LANGUAGE
    └── { tokenSpan, display, speech, content }
```

#### Global settings (apply to every L2)

| Setting | Path | Default | Where edited |
|---|---|---|---|
| Popup dictionary enabled | `tokenizedText.enabled` | `true` | Display (web + mobile) |
| Text size | `tokenizedText.zoom` | `0` (0–7) | Display |
| Font | `tokenizedText.typeFace` | `'default'` | Display |
| Line height | `tokenizedText.leading` | `1.625` | Display |
| Quiz mode | `tokenizedText.mode` | `'normal'` | Display |
| Quick gloss (saved words) | `tokenizedText.quickGloss` | `true` | Display |
| Translation size | `tokenizedText.translationSize` | `0.8` | Display |
| Theme | `display.theme` | `'dark'` | Display |
| L2 ↔ translation split | `display.translationSplit` | `0.6` | reader splitter drag (web); no settings control |
| Playback speed | `playback.speed` | `1.0` | **no control in either app** |
| Auto-pause | `playback.autoPause` | `false` | Playback |
| Karaoke highlight | `playback.karaokeMode` | `true` | Playback |
| Smooth scroll | `playback.smoothScroll` | `false` | Playback |
| Collapsed video | `playback.collapsedVideo` | `false` | unused (web delegates to YouTube's controls) |
| Captions display | `playback.transcriptMode` | `'transcript'` | Playback |
| New cards per day | `review.dailyNewLimit` | `20` | Review |
| Next day starts at | `review.dayStartHour` | `4` | Review |
| Subs search breadth | `search.expandSubsSearch` | `false` | Search (Pro-gated) |
| Last-used L1/L2 pair | `languagePair` | absent | written on every language change |

**Why global:** display and interaction preferences are consistent across
languages — if you want translations, you want them everywhere — and video
player behavior is independent of which language you're studying. Classic's
per-L2 model was overly granular (users rarely want a different `zoomLevel` per
language). *(Translation lines are the one exception and are per-L2; see below.)*

**`dailyNewLimit` is one global number, enforced per language.** Setting it to
50 means 50 for every L2. But each L2's review deck gets its own budget
computed against that language's cards only — Russian having more cards never
reduces Japanese's budget; the budgets don't share a pool.

**`languagePair`** (`{l1, l2, updatedAt}`) is the last-used L1/L2 pair, written
on every language change and read after login (any device) to land the learner
back on the pair they last used instead of a fresh `/language-select`.
Cross-device via `settings_v2` LWW. Absent on a brand-new account (the user has
never used Language Player). Mirrors Classic's `l2Settings[l2Code].l1`.

#### Per-language settings (`l2[code]`)

| Setting | Path | Default | Where edited |
|---|---|---|---|
| Show translation lines | `display.translation` | `true` | Display |
| Phonetics display | `tokenSpan.phonetics.show` | `'ruby'` | Display |
| Phonetics conditions | `tokenSpan.phonetics.conditions` | `'always'` | Display |
| Interlinear gloss | `tokenSpan.definition.show` | `false` | Display |
| Character set (zh) | `display.traditional` | `false` | Display (zh only) |
| Hanja / hán tự (ko, vi) | `display.byeonggi` | `true` | Display (ko, vi only) |
| TTS voice | `speech.voiceURI` | `null` (auto) | Speech |
| TTS rate | `speech.rate` | `1.0` | Speech |
| TV show filter | `content.tvShowFilter` | `null` | **no control, no writer** |
| Category filter | `content.categoryFilter` | `null` | **no control, no writer** |
| Explore/Media filter bar | `content.explore` (`selection`, `excludeMusic`, `category`, `locale`) | `selection: null` (seeds from the profile level), `excludeMusic: false`, `category: null`, `locale: null` | Explore/Media page (not Settings) |

**Why per-language:**

- **Translation lines** (`display.translation`) — moved here 2026-09-11 (was
  global). A learner may want translations for a language they are just
  starting and none for one they read fluently. This restores Classic's own
  per-L2 `showTranslation`; old blobs are migrated automatically (see the
  note below).
- **Phonetics** — needs differ by language (pinyin for zh, furigana for ja, none
  for en). `conditions: 'hardWords'` means a word is "hard" if its
  `levels[].numeric` or `frequencyLevel` ≥ the user's level, OR the entry is
  cached but has neither — unknown words are treated as hard. Words not yet in
  cache are NOT counted (wait for the async bulk lookup).
- **Interlinear gloss** — whether every word needs its definition inline is a
  property of the language's difficulty for that learner, not of the app.
- **Script variant** (`traditional`, `byeonggi`) — intrinsically per-language:
  only zh has 简/繁, only ko/vi have hanja/hán tự. Both fields are ignored for
  other languages, and the UI only renders the control for those codes.
- **Speech** (`voiceURI`, `rate`) — voices are language-specific by
  construction, and a user may prefer 0.75× for a difficult language (Japanese)
  but 1.25× for a familiar one (Spanish).
- **Content filters** (`tvShowFilter`, `categoryFilter`) — content is
  language-scoped. These two are **schema-only today**: no screen writes them
  (they are carried over from Classic's per-L2 design).
- **Explore/Media filter bar** (`content.explore`) — content is language-scoped,
  so the selected pill (All / level / Kids), the exclude-music toggle and the
  Category / Locale menus (SPEC-140) are remembered per language rather than
  globally; the Explore/Media page is the writer (SPEC-004). `selection: null`
  means "never chosen" and the page falls back to the profile level;
  `levelAtSelection` is internal bookkeeping recording which profile level
  the choice was made against, so a later profile-level change re-syncs
  the selection. `category` (a YouTube category id) and `locale` (a BCP-47-ish
  tag matched exactly against `youtube_videos.locale`) are the SPEC-140
  filters; both default to `null` = All. They are independent of each other and
  of `excludeMusic`, which is never cleared by them — a selected category only
  *overrides* it for the request (see `exploreFeedFilters`). None of this is
  shown in Settings.
  **Renamed 2026-12-17:** the field was `profileLevelAtSelection` until
  then. That nested key tripped the production WAF's `.profile` rule when an
  account had more than one language profile; `normalizeExploreFilter` still
  reads the old name, and the mobile outbox normalises legacy queued payloads
  before pushing them. See SPEC-053 § Gate-rejected batches are isolated.

#### Migration: `display.translation` global → per-L2 (2026-09-11)

`display.translation` was a single global boolean. It is now
`l2[code].display.translation`, because a learner may want translation lines for
a language they are just starting and none for one they read fluently — the
same argument that keeps phonetics and script variant per-L2. It also restores
Classic's own per-L2 `showTranslation`, which the V2 flattening had dropped.
Tracking: commits `1f2fde5e` (schema), `caca78a1` (web), `ba02d77f` (mobile).

Migration is automatic and needs **no `v` bump** — `normalizeSettingsV2()` folds
a stored/cloud `display.translation` into every language entry that does not
already carry a per-L2 value (idempotent and additive; an explicit per-L2 value
always wins). A learner who had translations OFF does not silently get them
back. A brand-new language starts from `L2_DISPLAY_DEFAULTS.translation`
(`true`), which is the normal per-L2 semantic — the same way phonetics defaults
to `'ruby'` for a language you have never configured.

`normalizeSettingsV2()` also gained **per-entry** normalization in the same
change (`normalizeL2Settings()`). It previously did `l2: raw.l2 ?? base.l2`,
which left every field added after a blob was written as `undefined` for that
language — consumers defended with `?? false` / `!== false` checks and any that
did not read the wrong value. Adding a per-L2 field is only safe with this in
place, and it fixes the same latent gap for the fields that already existed.

**Test-page harnesses.** The web `/[l1]/[l2]/tokenizer` page and mobile's
`(me)/tokenizer-test` render MANY languages at once, so there is no single
language for their translation toggle to write to. Each card now follows its own
language's setting, and the page-level toggle became a local, **unpersisted**
preview override (`showTranslationOverride`) that flips every card for
comparison without editing each language's setting.

#### Mobile-only, device-local (never synced to the account)

These are **not** part of `settings_v2` — they live in device storage and are
deliberately excluded from GET/PUT `/user-settings` and the sync outbox.

| Setting | Storage | Scope | Where edited |
|---|---|---|---|
| Offline Mode (network kill switch) | SecureStore `lp_offline_mode` | **Global** (device-local) | Network — see SPEC-053 |
| Offline dictionary packs | per-L2 SQLite file `dict_<l2>.db` (`-` → `_`, e.g. `dict_zh_Hans.db`) | **Per-language** (device-local) | Offline dictionaries — see SPEC-013 |

Offline Mode is a per-device network control (it is explicitly documented as
local-only in SPEC-053: it must not follow the account onto a device that has
network, and a logged-out login screen must not be able to sync). Downloaded
dictionary packs are per-language by file layout — each L2 has its own pack and
its own download status.

#### Historical keying, for contrast

| App | Per-L2 Keying | Mechanism |
|---|---|---|
| **Classic** | ✅ Most display settings | `state.l2Settings[l2Code]` — nested object inside general settings |
| **GO** | ❌ All flat | Single `SettingsState` object, no per-language nesting |
| **Next.js Web (pre-V2)** | ❌ All flat | Individual localStorage keys, no per-language awareness |
| **Web + Mobile (as built)** | ✅ The nine settings above | `l2[code]` — see [Current Implementation](#current-implementation-web--mobile-2026-08-24) |

**V2 Design:** Moves display/interaction settings to global scope and keeps
only truly language-specific settings per-L2. This was a deliberate
simplification, applied to the *display* settings only — phonetics, script
variant, definition and speech all stayed per-language because they are
genuinely language-specific.

---

## Classic & GO Implementation Reference

> **Classic app settings details** have been moved to `docs/arch/001-classic-app-architecture.md` → "Settings Architecture" section.
> **GO app settings details** have been moved to `docs/arch/002-go-app-architecture.md` → "Settings Architecture" section.
>
> Key differences at a glance:
> - **Classic**: Vuex store, `zthSettings` key, per-L2 via `l2Settings[l2Code]`, synced to Directus `user_data.settings`, server-wins conflict resolution
> - **GO**: `useReducer` in `SettingsContext`, `userSettings` key in `expo-secure-store`, flat/global settings (not per-L2), **not synced** to backend

---

## Current Web App State (Problem Statement)

> **Historical (2026-07, pre-consolidation).** This section described the
> three independent settings mechanisms that the V2 design below replaced.
> As of 2026-08-24 the unified `useSettings()` hook/provider is implemented on
> both web and mobile — see [Current Implementation](#current-implementation-web--mobile-2026-08-24)
> for the as-built state.

The Next.js Web app currently has **three independent settings mechanisms** with no shared architecture:

### Store 1: Display Settings (`lib/settings.ts`)
- **Storage:** Three separate `localStorage` keys: `lp_show_translation`, `lp_use_traditional`, `lp_show_phonetics`
- **Pattern:** Plain module with synchronous getter/setter functions — no React context
- **Reactivity:** ❌ Reads are synchronous `localStorage.getItem()` calls; components do NOT re-render on cross-tab changes. The `onSettingChange()` cross-tab listener exists but is unused.
- **Sync:** ❌ Not synced to cloud
- **Per-L2:** ❌ Global only

### Store 2: Speech Settings (`hooks/use-speech.ts`)
- **Storage:** Single `localStorage` key: `zthSpeechSettings` → `{ voiceURI?, rate? }`
- **Pattern:** React hook + context (`SpeechProvider`)
- **Reactivity:** ✅ Reads via React state (loaded in `useEffect`)
- **Sync:** ❌ Not synced to cloud
- **Per-L2:** ❌ Global only

### Store 3: SRS Settings (`hooks/use-srs.ts`)
- **Storage:** Single `localStorage` key: `zthSrsProgress` → `{ settings: { dailyNewLimit }, cards: {...} }`
- **Pattern:** React hook + context (`SrsProvider`)
- **Reactivity:** ✅ Reads via React state
- **Sync:** ✅ Debounced cloud sync via the SRS row API (`PUT /srs/cards` → Supabase `user_srs_cards`); `dailyNewLimit` travels with the settings row
- **Per-L2:** ❌ Single global value (the new-card budget it controls is still enforced per language)
- **Note:** `dailyNewLimit` is piggybacked inside the SRS progress blob; it's not a standalone setting

### Summary of Current Problems

| Problem | Impact |
|---|---|
| Three separate localStorage namespaces | No single source of truth; inconsistent patterns |
| `lib/settings.ts` uses synchronous reads | Components don't re-render on setting changes |
| No per-L2 settings | Can't have different preferences per language |
| Only SRS settings sync to cloud | Display/speech preferences lost on new device |
| `onSettingChange` defined but unused | Cross-tab changes don't propagate |
| Settings page requires auth | Guest users can't access settings |

---

## Gaps & Divergence

### 1. No Unified Settings Store (Web)
The Next.js app has three independent settings mechanisms with no shared architecture. Simple display settings use a plain module, speech uses a custom hook, and SRS uses another hook. There is no single source of truth.

**Recommendation:** Consolidate into a single `useSettings()` hook/provider, or at minimum unify the localStorage namespace.

### 2. Non-Reactive Display Settings (Web)
`lib/settings.ts` reads localStorage synchronously via plain functions. Components like `TokenizedText` and `useScriptPreference` call `getUseTraditional()` at render time — they will NOT re-render when the setting changes in another tab or in the Settings page (unless the component remounts).

**Recommendation:** Wrap display settings in a React context with `useState` + `useEffect` + `storage` event listener.

### 3. Missing Per-L2 Settings (GO + Web)
Only the Classic app supports per-language settings (e.g., show pinyin for Chinese but not for Spanish). Both GO and Web apply settings globally without language awareness.

**Recommendation:** Key settings by L2 code, like Classic's `l2Settings[l2Code]` pattern.

### 4. No Cloud Sync for Display/UI Settings (GO + Web)
Settings like `showTranslation`, `useTraditional`, `darkMode` are device-local in GO and Web. Classic syncs all settings to Directus. Without sync, a user's preferences don't follow them across devices or survive clearing browser data.

**Recommendation:** Sync all settings to the cloud via the `user_data` endpoint, using the same JSON blob pattern as Classic.

### 5. Divergent Defaults
| Setting | Classic | GO | Web |
|---|---|---|---|
| `darkMode` / `skin` | `"dark"` (string) | `true` (boolean) | Not implemented |
| `showDefinition` | `false` | `false` | Not implemented |
| `showQuickGloss` | `true` | `true` | Not implemented |
| `autoPronounce` | `true` | `true` | Not implemented |

### 6. Missing Settings in Web
The Web app is missing many settings present in Classic and GO:
- `showQuickGloss` — quick definition for saved words
- `showDefinition` — inline definition on tokens
- `autoPronounce` — TTS on word popup open
- `quizMode` — blank out saved words for self-testing
- `darkMode` — light/dark theme
- `zoomLevel` — text size scaling
- `showByeonggi` — hanja/han tự for Korean/Vietnamese

### 7. Settings Page Requires Auth (Web)
The Web middleware lists `'settings'` in `AUTH_REQUIRED_SEGMENTS`. Guest users cannot access settings. Classic and GO allow settings changes without login.

---

## Migration Path (Classic → Web)

> **Historical.** The migration described here was completed: the unified
> `useSettings()` hook now exists on both platforms (see
> [Current Implementation](#current-implementation-web--mobile-2026-08-24)).

When migrating settings from Classic to the Next.js Web app:

1. **Unify storage** — Create a single `useSettings()` hook/provider with:
   - General settings (theme, playback, admin)
   - Per-L2 settings (display preferences keyed by L2 code)
   - Auto-save to localStorage + debounced cloud sync

2. **Adopt Classic's per-L2 pattern** — `l2Settings[l2Code]` with language-aware defaults

3. **Sync to cloud** — Extend the `user_data` sync to include a `settings` JSON blob (separate from `srs_progress`)

4. **Fix reactivity** — All settings reads should go through React state, not synchronous localStorage calls

5. **Port missing settings** — Prioritize: `darkMode`, `quizMode`, `showQuickGloss`, `autoPronounce`, `zoomLevel`

6. **Consider guest access** — Either allow settings without auth (store in localStorage only) or clearly communicate why auth is required

---

## Current Implementation (web + mobile, 2026-08-24)

The V2 design below is implemented and is the as-built architecture. The
details that follow ("V2 Data Structure Design", "Sync Strategy", "Conflict
Resolution", "Storage Layout") describe the design; this section records what
is actually in the tree.

**Storage & sync, per platform:**

| | Web | Mobile |
|---|---|---|
| Local store | `localStorage` key `lp_settings` | SecureStore key `lp_settings` |
| Hook | `apps/web/src/hooks/use-settings.ts` (context: `providers/settings-provider.tsx`) | `apps/mobile/hooks/use-settings.ts` (context: `contexts/SettingsContext.tsx`) |
| Cloud hydrate | `GET /user-settings` → `settings_v2`, ts-based LWW (`cloud.ts > local.ts` applies) | same, plus a pull-merge bridge from the sync engine (`subscribeEntity('settings')`) |
| Cloud write | Debounced 3s `PUT /user-settings` with `settings_v2` + `updatedAt` | Debounced 3s `enqueueSyncOp` (`settings`/`v2` outbox op) → `/sync/push` |
| Server | `routes/user_data_columns.py` `settings_put` | `utils_sync.py` `_h_settings` |
| DB | `user_settings.settings_v2` (jsonb), `updated_at` bigint — server-side LWW: `where excluded.updated_at >= public.user_settings.updated_at` | same |

**Canonical types/factory:** `packages/shared/src/types.ts` — `SettingsV2`,
section defaults (`*_DEFAULTS`), `createSettingsV2()` (stamps an **epoch ts** so
fresh defaults lose LWW — commit `32154e91`), `normalizeSettingsV2()`.

**Speech consumption (2026-09-01):** both apps' `use-speech.ts` hooks read
`voiceURI` / `rate` per-L2 from `settings_v2` (`getL2(code).speech`) — the
same values the Settings → Speech pages write via `updateL2`. The hooks no
longer read or write the legacy `zthSpeechSettings` localStorage/SecureStore
key (nothing wrote it since the V2 migration, so picking a voice in Settings
had no effect on TTS playback). The one-time legacy migration in
`use-settings.ts` is unchanged.

**Voice auto-selection (2026-09-02, ARCH-031):** when `speech.voiceURI` is
`null` (the "Auto" option) the hooks resolve a concrete voice via the
quality-ranked picker in `packages/shared/src/voice-selection.ts`
(`pickBestVoice`) — the user's saved id always wins when it still exists, a
stale id falls back to auto-pick, and when no voice matches the L2 the app
does not speak (logs a warning) rather than reading L2 text with a
wrong-language voice. A stale id now also stops being written back — it is
simply ignored for that utterance. Diagnostics via the `speech` log domain
(ARCH-027).

**Anti-reset guards (commit `c90214e8`, 2026-08-24):**
- `persist()` drops (and logs) any write while the in-memory state is still
  pristine defaults (`hydratedFromSource` ref) — a fresh-ts defaults blob would
  otherwise outrank the saved copy in LWW and destroy the cloud row.
- Settings → Display gates `ensureL2` on `cloudHydrated` (both platforms).
- Mobile `update*` setters build patches from the functional updater's `prev`,
  not a stale render closure.

**Diagnostics (2026-08-24):**
- `lp_settings_diag` ring buffer (`packages/utils/src/settings-diagnostics.ts`,
  commit `ab8efbb9`) — every settings event, survives reloads and logout wipes.
  Web: `[settings] recent diagnostics:` boot log or `window.__settingsDiag()`.
- Per-install `lp_device_id` + server write-attribution logs (commit
  `ae5fa87e` + python `9080cea`). See the
  [Known Issue](#known-issue-settings_v2-resets-to-default-debug-in-progress-2026-08-24)
  section at the top for the debug protocol.

**Cross-tab settings sync (2026-12-15, SPEC-143):** web `useSettings` listens
for `storage` events on `lp_settings` and adopts a strictly newer `v: 2` blob
from another tab (parse/validate via `lib/settings-storage.ts`), marks it as
hydrated, and does not persist or cloud-sync from the receiving tab. `ThemeSync`
now applies `display.theme` only when settings load or `display.theme` changes;
it holds next-themes' theme and setter in refs so the unstable setter cannot
re-trigger the effect and fight a theme change that arrived through
next-themes' own cross-tab listener. This closes the theme ping-pong observed
during SPEC-142 Task 2 verification. Mobile has one window and no cross-tab
channel, so this remains web-only.

**Not implemented (differences from the V2 design below):**
- Per-section `ts` conflict resolution — still a single top-level `ts`.
- `darkMode`/`theme` lives in `display.theme` on both apps; the V2 design
  sketched `global.theme` — the shipped `DisplaySettings.theme` is the
  canonical location.
- **There is no `global` wrapper, and no `interaction` section.** The shipped
  blob is flat: `tokenizedText`, `display`, `playback`, `review`, `search` are
  top-level sections alongside `l2`. The design's `global.display` /
  `global.interaction` grouping was dropped (2026-09-11 note).
- **`definition` is per-L2, not global.** The design put it in
  `global.display`; the shipped path is `l2[code].tokenSpan.definition.show`,
  and both apps' Display screens write it through `updateL2`. Likewise the
  `tokenizedText` section (as-built) did not exist in the design — `zoom`,
  `quickGloss` and `mode`/quiz live there now, not in `global.display` /
  `global.interaction`.
- **`autoPronounce` and `disableAnnotation` do not exist in V2.** The design
  carried them over from Classic; the shipped equivalent of `disableAnnotation`
  is `tokenizedText.enabled`, and `autoPronounce` has no counterpart.
- `playback.speed` is a schema field with **no control in either app** (it has
  never been written since the V2 migration), and `l2[code].content`
  (`tvShowFilter`, `categoryFilter`) has no control and no writer. (The third
  `content` field, `content.explore`, DOES have a writer — the Explore/Media
  filter bar, SPEC-004.)
- **`display.translation` is per-L2, not global** (moved 2026-09-11). The
  design's `global.display.translation` no longer exists; the shipped path is
  `l2[code].display.translation`.

---

## V2 Data Structure Design (Next.js Migration Target)

> **Historical design record — superseded by the as-built schema.** The
> migration is complete: see
> [Current Implementation](#current-implementation-web--mobile-2026-08-24) for
> what shipped, and
> [Per-L2 vs Global](#per-l2-vs-global) for the verified scope of every
> setting. The structure and type sketches below are kept as the design
> rationale, **not** as a description of the code — in particular the
> `global.*` / `interaction.*` wrapper and the placement of `definition`,
> `translation`, `zoom`, `quickGloss` and quiz mode do not match the shipped
> types (the differences are listed in the "Not implemented" list above).

### Design Goals

1. **Single source of truth** — one `localStorage` key, one React context, one sync endpoint
2. **Per-L2 settings** — users can have different display preferences per language (like Classic)
3. **Fully reactive** — all reads go through React state; cross-tab changes propagate via `storage` events
4. **Cloud-synced** — settings follow the user across devices, survive cache clears
5. **Versioned** — `v` field enables schema migrations without data loss
6. **Type-safe** — TypeScript types in `@langplayer/shared` serve as the canonical schema
7. **Backward-compatible** — migration reads from the three old storage keys (`lp_*`, `zthSpeechSettings`, `zthSrsProgress`) on first load

### Type Definitions

Types are defined in `packages/shared/src/types.ts` as the canonical source. See `GlobalSettings`, `L2Settings`, `SettingsV2`, and the `*_DEFAULTS` constants and `createSettingsV2()` factory.

**Structure — nested by functional category:**

```
SettingsV2
├── v: 2
├── ts: string
├── global: GlobalSettings
│   ├── theme: 'light' | 'dark' | 'system'
│   ├── playback: { speed, autoPause, karaokeMode, smoothScroll, transcriptMode }
│   │   └── NOTE: collapsedVideo exists in the type but is NOT in the settings UI.
│   │       The web player delegates to YouTube's embedded controls, making it
│   │       impractical to collapse the player at this time.
│   ├── display: { translation, quickGloss, definition, zoom, serifFont }        ← Display tab
│   ├── interaction: { quizMode, autoPronounce, disableAnnotation }
│   └── review: { dailyNewLimit }                                                 ← Review tab
└── l2: Record<string, L2Settings>
    └── L2Settings
        ├── display: { phonetics, traditional, phoneticsOnly, phoneticsForHardWordsOnly }  ← Display tab
        ├── speech: { voiceURI, rate }                                                      ← Pronunciation tab
        └── content: { tvShowFilter, categoryFilter }
```

**Categories mapped to Settings page tabs:**

| Category | Location | Settings Page Tab |
|---|---|---|
| `global.display` + `l2[L2].display` | Global + Per-L2 | **Display** — translations, phonetics, script, zoom, font |
| `l2[L2].speech` | Per-L2 | **Pronunciation** — TTS voice, speech rate |
| `global.review` | Global (single value, enforced per L2) | **Review** — daily new card limit |
| `global.playback` | Global | *(future tab)* — speed, auto-pause, karaoke, scroll, collapse |
| `global.interaction` | Global | *(grouped into Display tab)* — quiz mode, auto-pronounce, disable popup |
| `global.theme` | Global | *(app-level, not in settings page)* — light/dark/system |
| `l2[L2].content` | Per-L2 | *(future tab)* — TV show filter, category filter |

### Design Rationale

#### Why three top-level keys (`global`, `l2`, `learning`) instead of Classic's flat structure?

Classic mixes global and per-language properties in one flat object with a nested `l2Settings` key. This is confusing — you can't tell at a glance whether `autoPause` is global or per-language. The three-key design makes the scope immediately obvious:

| Key | Scope | Example |
|---|---|---|
| `global` | Applies everywhere, regardless of L2 | `theme`, `playback`, `display`, `interaction`, `review` |
| `l2` | Scoped to the target language being learned | `display.phonetics`, `speech.voiceURI`, `content.tvShowFilter` |

`learning` has been folded into `global.review` since `dailyNewLimit` is the only learning parameter. The value is a single global number, but it's applied per language — each L2's deck gets its own `dailyNewLimit` new cards per day, matching the per-language SRS card store.

#### Why nest by functional category?

Flat interfaces scatter related settings (e.g., `playbackSpeed`, `autoPause`, `karaokeMode` are all video behaviour but separated by alphabetization). Nesting by category:
- **Makes the settings page trivial to build** — each tab maps to one sub-object: `global.display` + `l2[code].display` → Display tab, `l2[code].speech` → Pronunciation tab, `global.review` → Review tab
- **Enables partial updates** — `updateGlobal({ playback: { ...global.playback, autoPause: true } })` changes one category without touching others
- **Self-documents scope** — a setting nested under `l2[code].speech` is clearly per-language; under `global.display` it's clearly global
- **Future-proofs** — adding a "Notifications" category means adding `global.notifications: {}` without touching existing keys

#### Why `l2` is a `Record<string, L2Settings>` instead of an array?

Classic uses `l2Settings: { zh: {...}, ja: {...} }`. This is perfect — dictionary lookup by L2 code is O(1), and JSON serialization round-trips cleanly. Arrays would require linear scans and risk duplicate keys. The `Record` type also naturally handles the "missing key → use defaults" fallback pattern.

#### Why `speech.rate` is per-L2?

A user might prefer 0.75× speed for a difficult language (Japanese) but 1.25× for a familiar one (Spanish). Per-language speech settings match the user's mental model.

#### Why is `dailyNewLimit` in `global.review` instead of a separate `learning` key?

It's the only learning parameter. Nesting it under `global.review` keeps the top-level keys to two (`global` + `l2`) and maps directly to the Review tab in the settings page. The value is a single number, but the daily budget it controls is applied per language — each L2's review deck gets its own `dailyNewLimit` new cards per day, matching the per-language SRS card store. If genuinely per-language limit *values* are needed later, it can move into `L2Settings` without breaking the schema.

#### Why NOT include SRS cards in this store?

SRS cards (`{ zh: { wordId: SrsFields } }`) are large, change frequently, and have different access patterns. They remain in their own store (`zthSrsProgress`). The `settings` field that was previously embedded inside `zthSrsProgress` moves into this unified store.

### Migration From Legacy Keys

On first load, the `useSettings()` hook reads from the three old localStorage keys and migrates data into the new shape:

```
┌──────────────────────────────────────────────────────┐
│                 Migration Map                         │
├──────────────────────────────┬───────────────────────┤
│  Old Key / Source            │  New Path             │
├──────────────────────────────┼───────────────────────┤
│  lp_show_translation         │  l2[currentL2].display.translation │
│  lp_use_traditional          │  l2[currentL2].display.traditional │
│  lp_show_phonetics           │  l2[currentL2].display.phonetics   │
│  zthSpeechSettings.voiceURI  │  l2[currentL2].speech.voiceURI  │
│  zthSpeechSettings.rate      │  l2[currentL2].speech.rate      │
│  zthSrsProgress.settings     │  global.review.dailyNewLimit   │
│    .dailyNewLimit            │                                 │
└──────────────────────────────┴───────────────────────────────┘
```

**Migration strategy:**
1. Read `lp_settings` (new key) — if present and `v >= 2`, use it directly.
2. If not present, read the three old keys and build a `SettingsV2` object.
3. Write the migrated object to `lp_settings`.
4. **Do NOT delete the old keys** — Classic and GO apps may still read them. The old keys become stale but harmless.
5. **Migration runs once** — the presence of `lp_settings` with `v: 2` prevents re-migration.

**Caveat (updated 2026-09-11):** all four per-language legacy keys map to
`l2[currentL2].display.*` / `l2[currentL2].speech.*`. None of them carries a
language, and settings migration runs before the app knows which L2 the learner
will open, so the recovered values are held in a `LegacySettingsSeed` and applied
by `ensureL2` when it creates the **first** language entry — the first language
the learner visits is the one they came from. The seed is transient (never
persisted or synced). Legacy `lp_show_phonetics` was a plain boolean, so `true`
maps to the modern default `'ruby'` and `false` to hidden.

Before 2026-09-11 that migration was **broken**: it stashed the recovered
phonetics / traditional / speech values in `__migratedPhonetics` /
`__migratedTraditional` / `__migratedSpeech` fields on the settings object and
nothing ever read them, so every migrated value was silently dropped (and the
dead fields leaked into the persisted blob). Fixed in `e2faa10a`.

### Component API

The `useSettings()` hook provides a clean, minimal API:

```typescript
// apps/web/src/hooks/use-settings.ts

function useSettings() {
  // ── Full store (rarely needed directly) ──
  settings: SettingsV2;

  // ── Global ──
  global: GlobalSettings;
  updateGlobal: (patch: Partial<GlobalSettings>) => void;

  // ── Per-L2 (for the current L2 from useLanguage()) ──
  l2: L2Settings;                              // resolved with defaults
  updateL2: (patch: Partial<L2Settings>) => void;

  // ── Lifecycle ──
  loaded: boolean;                             // true after initial load completes
  error: Error | null;                         // non-null if load/sync failed
}
```

**Usage examples:**

```tsx
// Toggle a global display setting
const { global, updateGlobal } = useSettings();
<Toggle checked={global.display.translation}
        onChange={v => updateGlobal({ display: { ...global.display, translation: v } })} />

// Toggle a per-L2 setting
const { l2, updateL2 } = useSettings();
<Toggle checked={l2.display.phonetics}
        onChange={v => updateL2({ display: { ...l2.display, phonetics: v } })} />

// Change theme
<ThemeSelector value={global.theme}
               onChange={t => updateGlobal({ theme: t })} />

// Change daily new card limit
const { global, updateGlobal } = useSettings();
<Slider value={global.review.dailyNewLimit}
        onChange={n => updateGlobal({ review: { ...global.review, dailyNewLimit: n } })} />
```

For convenience, the hook may also expose shallow setters for common operations:

```tsx
// Convenience: toggle a single boolean in a nested category
const { toggleGlobalDisplay, toggleL2Display } = useSettings();
<Toggle checked={global.display.translation}
        onChange={() => toggleGlobalDisplay('translation')} />
```

### Sync Strategy

```
┌────────────────────────────────────────────────────────────┐
│                     useSettings() hook                       │
│                                                             │
│  Mount:                                                     │
│    1. Try lp_settings (v2) from localStorage                │
│    2. If missing, migrate from old keys (lp_*, zth*, etc.)  │
│    3. Set React state → components re-render                │
│    4. If logged in, fetch cloud copy via GET /user-settings  │
│    5. Merge: latest ts wins per top-level key               │
│    6. Persist merged result to localStorage                 │
│                                                             │
│  On change (updateGlobal / updateL2):                        │
│    1. Update React state (immediate UI response)            │
│    2. Write to localStorage (immediate, survives reload)    │
│    3. Schedule cloud sync (debounced 3s)                    │
│       → PUT /user-settings { settings_v2: JSON.stringify() } │
│                                                             │
│  On cross-tab change (StorageEvent):                        │
│    1. Listen for 'lp_settings' key change                   │
│    2. Parse and merge into React state                      │
│    3. Components re-render automatically                    │
│                                                             │
│  Conflict resolution:                                       │
│    - global and l2 sections have independent timestamps      │
│      via the top-level SettingsV2.ts                         │
│    - On cloud merge: per-section last-write-wins            │
│    - This prevents a theme change on device A from wiping   │
│      a phonetics change on device B                         │
└────────────────────────────────────────────────────────────┘
```

### Conflict Resolution: Per-Section Timestamps

A single `ts` field on the root object is simple but coarse — changing the theme on your phone would overwrite a phonetics change made on your laptop seconds earlier. Instead, each section can carry its own `ts`:

```typescript
// Refined: per-section timestamps for granular conflict resolution
export interface SettingsV2 {
  v: 2;
  ts: string;                    // fallback / overall timestamp
  global: GlobalSettings & { ts: string };
  l2: Record<string, L2Settings & { ts: string }>;
}
```

However, this adds complexity. **Start simple with a single `ts`.** If merge conflicts become a real problem in practice, per-section `ts` can be added later as a non-breaking schema change (additive — old clients ignore unknown fields).

### Storage Layout Summary

> **Updated 2026-08-24:** settings live in Supabase `public.user_settings`
> (via the Flask row API), not Directus `user_data`.

| What | Where | Key / Field |
|---|---|---|
| **Settings (v2)** | web: `localStorage` / mobile: SecureStore | `lp_settings` |
| **Settings (v2)** | Supabase `user_settings` | `settings_v2` (jsonb) + `updated_at` (ms, server LWW) |
| **Settings (Classic)** | Supabase `user_settings` | `settings_classic` (jsonb — unchanged, Classic-only) |
| **SRS Cards** | web: `localStorage` / mobile: SecureStore | `zthSrsProgress` |
| **SRS Cards** | Supabase | `srs_progress` (unchanged) |
| **Saved Words** | web: `localStorage` / mobile: SecureStore | `zthSavedWords` |
| **Saved Words** | Supabase | `saved_words` (unchanged) |
| **Settings diagnostics** | web: `localStorage` / mobile: SecureStore | `lp_settings_diag` (ring buffer, never wiped) |
| **Device id** | web: `localStorage` / mobile: SecureStore | `lp_device_id` (write attribution, never wiped) |
| **Old keys (deprecated)** | `localStorage` | `lp_show_translation`, `lp_use_traditional`, `lp_show_phonetics`, `zthSpeechSettings` |

### Backward Compatibility with Classic (Production)

**Classic is still live in production** and reads/writes `user_data.settings` with a flat format (`{ skin, mode, l2Settings: { zh: {...} } }`). V2 writes a nested-by-category format (`{ v: 2, ts, global: {...}, l2: {...} }`). These are **not compatible** — writing V2 to the Classic column would corrupt Classic's data on next sync.

**Solution: separate `settings` storage for the V2 format — now a `settings_v2`
jsonb column on the Supabase `public.user_settings` row.**

```
Supabase public.user_settings          (one row per user)
├── settings_v2   ← GO + Next.js Web (V2 nested blob, jsonb)
└── …             ← other per-user settings columns

Classic (Directus-era, still live)
└── user_data.settings   ← Classic only (flat blob; not touched by V2)
```

When Classic is eventually retired, its `settings` column is dropped and
`settings_v2` becomes the single canonical store. The `v` version field in the
blob ensures future migrations are safe without another column rename.

**Flask API changes (shipped 2026-08-24, via the row API rather than `user_data`):**

| Step | What actually shipped |
|---|---|
| 1 | `public.user_settings` row per user holding `settings_v2` (jsonb), not a new `user_data` column |
| 2 | `GET /user-settings` returns the stored row (`routes/user_data_columns.py`) |
| 3 | `PUT /user-settings` upserts it with server-side LWW |
| 4 | Classic's `settings` field is untouched — it continues to work as before |

### File Layout

> **Implemented (2026-08-24).** The tree below matches the shipped layout; the
> `NEW`/`REMOVE`/`SIMPLIFY` annotations are the original migration plan and are
> now done (web) or mirrored in mobile.

```
packages/shared/src/
├── types.ts           ← GlobalSettings, L2Settings, SettingsV2,
│                         all _DEFAULTS constants, createSettingsV2() [CANONICAL]
├── settings.test.ts   ← LWW epoch-ts + normalize tests

packages/utils/src/
├── settings-diagnostics.ts  ← lp_settings_diag ring buffer + getOrCreateDeviceId
│                              (commit ab8efbb9 / ae5fa87e)

packages/api-client/src/
├── user-data-columns.ts     ← getUserSettings / putUserSettings (settings_v2 row API)

apps/web/src/
├── hooks/
│   └── use-settings.ts     ← unified settings hook (implemented)
├── lib/
│   ├── settings.ts         ← REMOVED (replaced by use-settings.ts)
│   └── user-data-wipe.ts   ← logout wipe; records a diag event (keeps lp_settings_diag)
├── providers/
│   └── settings-provider.tsx  ← wraps useSettings() in React context (implemented)
├── components/settings/    ← settings MODAL (ADR-0042): dialog, list, detail,
│                              deep-link route component, row primitives
└── app/[l1]/[l2]/
    ├── layout.tsx          ← <SettingsProvider> in provider tree (implemented)
    └── settings/           ← metadata + deep-link routes that open the modal

apps/mobile/
├── hooks/use-settings.ts       ← mobile twin of the web hook (SecureStore + outbox)
├── contexts/SettingsContext.tsx ← SettingsProvider / useSettingsContext
├── contexts/SettingsDialogContext.tsx ← app-wide settings modal host + openSettings()
├── components/settings/        ← settings MODAL (ADR-0042): dialog, list, detail,
│                                 route component, row primitives, per-category screens
├── app/(tabs)/(me)/settings/   ← deep-link routes that open the modal
└── lib/user-data-wipe.ts       ← logout wipe (keeps lp_settings_diag / lp_device_id)
```

---

## Future Considerations

- **Settings import/export** — Allow users to export settings as JSON for backup or transfer
- **Per-setting sync granularity** — Instead of syncing the entire blob, sync individual settings to reduce conflict surface
- **Setting validation** — Classic validates against default keys; this pattern should be preserved
- **Setting migration** — When settings schema changes, provide migration functions (like the SRS store's `createSrsStore()`)
- **Cross-tab sync** — The `onSettingChange` utility in Web exists but is unused; wire it up for multi-tab consistency
