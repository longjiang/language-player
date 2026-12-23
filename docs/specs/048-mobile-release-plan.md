# SPEC-048: Mobile Release Plan — Human QA + App Store & Play Store Distribution

## Metadata
- **Spec ID**: SPEC-048
- **Feature**: Pre-release (informal, human) testing + releasing `apps/mobile/` to the Apple App Store and Google Play Store
- **Status**: complete
- **Created**: 2026-08-06
- **Related**: [ADR-0027 — Defer Automated E2E — Human QA](../adr/0027-defer-automated-e2e-human-qa.md) · [ADR-0013 — App Store Strategy](../adr/0013-app-store-strategy.md) · [SPEC-023 — Mobile E2E Testing](023-mobile-e2e-testing.md) (deferred) · [SPEC-014 — Subscription/Payment](014-subscription-payment-system.md) · [SPEC-025 — Payment E2E (archived)](archive/025-payment-e2e-testing.md) · [SPEC-054 — Subscription & Payment Testing](054-subscription-payment-testing.md) · [SPEC-052 — Mobile Large Screen (iPad) Layout Parity with Web](052-mobile-large-screen-ipad-layout-parity-with-web.md)

## Overview

This is the **release plan for the mobile app**. It covers the full path from
code to store on both platforms:

1. **Pre-release QA** — informal, checklist-based **human** testing (per
   [ADR-0027](../adr/0027-defer-automated-e2e-human-qa.md), automated Maestro
   E2E is deferred).
2. **Apple App Store (iOS)** — build the Release archive, verify it, upload to
   App Store Connect, submit for review.
3. **Google Play Store (Android)** — use the verified existing Play Developer
   account, create the "Language Player 3" app, build the Android AAB, and
   publish through Play Console.

The iOS build details and the two hard-won gotchas from the first archive
remain documented here so future releases are one-command and correct.

## App identity (as of 2026-12-04)

| Property | iOS | Android |
|---|---|---|
| App name | Language Player 3 | Language Player 3 |
| Identifier | `ca.zerotohero.go` (bundle ID — replaces the GO listing) | `ca.zerotohero.go` (package, new Play launch) |
| Version (repo) | `3.11.0` (build `32`) | `3.11.0` (versionCode `32` — next submission) |
| Min OS | iOS 16.4 | set in `app.config.js` |
| Production API URL | `https://pythonvps.zerotohero.ca` | same |

**Launch status:** both stores are live. iOS shipped **3.0.0 (b1)** and has
uploaded through **3.11.0 (b32, TestFlight, 2026-12-04)**; **3.7.3 (b28)** is
the version live on the App Store (submitted 2026-10-26, approved and released
— `READY_FOR_SALE` as of 2026-11-08), and **3.7.0 (b25)** was the pre-release
live version.
Android shipped **3.0.0 (b1)** and **b2 is live in Production**, but the last
Android upload on record is **3.5.0 (b21, Internal testing)** — Production has
not been bumped since launch. Per-release history lives in
[`docs/versioning/build-ledger.md`](../versioning/build-ledger.md) — that file,
not this one, is the source of truth for what shipped.

> Version numbers live in `packages/shared/src/version.json`
> (`PRODUCT_VERSION` + shared `PRODUCT_BUILD_NUMBER`), read by
> `apps/mobile/app.config.js` into `expo.version`, `ios.buildNumber`, and
> `android.versionCode`. Bump **both** stores' versions on every release.

### Store strategy (2026-08-06)

Per [ADR-0013 (revised)](../adr/0013-app-store-strategy.md):

- **iOS — Classic stays**: the Classic Nuxt app remains live as **"Language
  Player 2"**. It is **not** replaced by this app.
- **iOS — GO replaced**: this app **replaces the GO Legacy listing** and is
  named **"Language Player 3"**. The iOS build uses the GO bundle ID
  **`ca.zerotohero.go`** (set in `apps/mobile/app.config.js`
  `ios.bundleIdentifier` and the native project).
  **Why this ID:** a store listing's bundle ID cannot be changed, so updating
  the GO listing requires keeping `ca.zerotohero.go`. Doing so also preserves
  the GO app's IAP product (non-consumable `pro_go`) and existing installs'
  receipt-validation / restore continuity. It does **not** inherit the Classic
  app's `ca.zerotohero.app` IAP product — that stays with Classic. Signing must
  use a Distribution profile for `ca.zerotohero.go`.
  **Backend note:** Classic stays live on `ca.zerotohero.app` (product `pro`)
  and the new app uses `ca.zerotohero.go` (product `pro_go`); the Python
  validator accepts receipts from **both** bundles (`.go` first, then
  `.app`). Canonical identity table: SPEC-014 "Identifiers & IAP".
- **Google Play — new launch**: a new **"Language Player 3"** listing on the
  **existing** Play Developer account, which was **verified 2026-08-11**
  (see § 4). Classic's **"Language Player 2"** is already live on Google Play
  under `ca.zerotohero.app`, so it exists on both stores. The new listing
  uses the same identifier `ca.zerotohero.go` as iOS (Android packages and
  iOS bundle IDs are separate namespaces; keeping them identical avoids
  confusion).

## 1. Testing strategy — informal, checklist-based human QA

**Per ADR-0027**, automated Maestro E2E (SPEC-023) is deferred. Releases are
gated by a **human-executed QA checklist** instead. This is deliberately
informal: no CI, no test runner — a reviewer runs the checklist against a
release build and ticks boxes.

The checklist is derived from SPEC-023's Tier 0–9 catalog, converted from
Maestro assertions to manual checks.

### 1.1 How to run

- Test the **exact release build** you intend to ship (install the `.app` /
  `.aab` on a device or simulator — not Expo Go).
> ⚠️ **Status change (2026-08-29): iOS Simulators are no longer used.**
> All simulator runtimes/devices were removed from this machine and the
> project no longer supports simulator workflows. Any checklist row below
> marked "Run on: Simulator" must be run on a **physical device** instead
> (a development build / TestFlight build). The iOS-simulator-specific
> install instructions in § 1.4 are deprecated.
- **Expo Go is SIMULATOR-ONLY for this project.** Physical-device testing
  (iPad/iPhone) requires a **development build** (`npx expo run:ios --device`)
  or a TestFlight / Ad Hoc build. Expo Go cannot run this app on a real
  device: SDK 57 native modules (incl. IAP) are not in Expo Go, and the
  bundle id is `ca.zerotohero.go`, not `host.exp.Exponent`.
- Use a **real device** for every check — there is no simulator fallback on
  this machine (see the status change above).
- Recommended minimum: iPhone (real), iPad (real), Android phone (real,
  once a build exists).
- Platform split: run the full checklist once on iOS, then the Android subset
  — see [§ 1.3](#13-platform-split--ios-first-android-subset).

### 1.2 Pre-release QA checklist

Checklists are grouped by product flow (smoke/auth → media → dictionary &
vocab → review → reading → settings → offline → deep links → payments).
Tester comments are kept in brackets.

#### S. Smoke  **· SPEC-023 ref:** Tier 0 · **Run on:** Simulator

- ✅ Launch → login screen
- ✅ login → 4 tabs render
- ✅ logout returns to login

#### A. Auth & onboarding  **· SPEC-023 ref:** Tier 1 · **Run on:** Simulator

- ✅ Login ok
- ✅ Login wrong pass
- ✅ Login empty fields
- ✅ register (happy + duplicate email) [language section conflicting with notch after registration]
- ✅ verify email
- ✅ delete account
- ✅ language selection [should go to explore not saved words; language switching from dictionary should go back to explore; when switching to a new language]
- ✅ session persists across background

#### M. Media  **· SPEC-023 ref:** Tier 2 · **Run on:** Simulator

- ✅ Explore feed + level filter + pagination
- ✅ video cards
- ✅ live TV stream + mute [stream should not continue to play when navigating away]
- ✅ channel subscribe
- ✅ video playback [subtitles in 'transcript' mode not showing, tabs invisible, tab content missing]
- ✅ search (results + empty state)
- ✅ TV shows → episodes
- ✅ watch history
- ✅ video queue
- ✅ tap subtitle word → dictionary popup
- ⚠️ multiline transcript - smooth scroll [very slow and buggy - leave as is]
- ⚠️ single line transcript [should be right aligned but have repeated issues implementing - leave as is]

#### 049-M1. Subs-search & player translation (§7)  **· SPEC-023 ref:** Tier 2 · **Run on:** Simulator

- ✅ subs-search translation always stacked below the subtitle
- ✅ text action menu + translations on subs-search subtitle
- ✅ watch full button
- ✅ highlight target form in translation by having target form sent to the translate API [translation is bolded with ** but not properly displayed, keyword is not highlighted in subs - should match apps/web’s way of highlighting the term in translation]
- ✅ specific translated YouTube player errors [test against “untamed” episode]

#### 049-M2. Native text selection & actions (§8)  **· SPEC-023 ref:** Tier 2 · **Run on:** Simulator

- ⚠️ native text-selection actions on TokenizedText [feature missing, leave as is]
- ⚠️ selection opens the dictionary popup (not the action menu) [feature missing, leave as is]
- ⚠️ canonical phrase cards in the selection dictionary popup [feature missing, leave as is]
- ⚠️ immediate sentence passed as selection popup context [feature missing, leave as is]

#### D. Dictionary & vocab  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ save + unsave word
- ✅ word detail - defs
- ✅ Inflections
- ✅ speak button
- ✅ recent searches
- ✅ pitch accent (ja)
- ✅ popup dictionary’s l1≠en defs translation
- ✅ quick gloss
- ✅ chinese cedict cannot open word - “Unrecognized entry ID format”
- ✅ traditional chars (zh)
- ✅ saved list (filter / inline defs / source)
- ✅ saved words render as dictionary entry cards
- ✅ saved-word metadata (date/source/context/form)
- ✅ saved-word form highlighted in the save bar
- ✅ saved-word context - video titles capped
- ✅ dictionary search found / not found
- ✅ AI Explain
- ⚠️ Subs search show-all list [result item needs to scroll horizontally if too long, leave as is]

#### 049-S1. Dict — search/autocomplete & sidebar (SPEC-049 §1)  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ English-definition autocomplete surfaces matching L2 entries (typing “meal”)
- ✅ dead toggles hidden [sidebar missing on phone]
- ✅ Conjugations tab hidden for non-inflecting languages
- ✅ sidebar is a slide-from-right drawer
- ✅ sidebar prev/next in header
- ⚠️ currently-viewed entry card highlighted [not highlighted, leave as is]
- ⚠️ “Related” sidebar title when a corpus list is available [text too large - clipped off, leave as is]

#### 049-S2. Dict — saved words as entry cards (§2)  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ cards tile responsively
- ✅ sort toggle removed

#### 049-S3. Dict — image search grid (§3)  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ Openverse image-search tab
- ✅ LLM-rewritten search with filter pills
- ✅ scrollable query pills + paginated grid + query relaxation
- ✅ skeleton loading + grid placeholders
- ✅ compact image strip in the popup dictionary

#### 049-S4. Dict — corpus tab / Sketch Engine (§4)  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ corpus text is interactive tokenized text with term highlighting
- ✅ related words as infinite-scroll card grid with bookmark + corpus source
- ✅ corpus tab pills: Collocations / Examples / Related / Mistakes [translations show up as English]

#### 049-S5. Dict — AI Explain / DeepSeek (§5)  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ pro-gated explanation embedded in the full entry card
- ✅ interactive tokenized L2 strings in AI-explain responses
- ✅ “ask for two same-sense usage examples”
- ✅ “Let AI Explain” instant + subscription status shared app-wide
- ✅ Follow up questions for “Let AI Explain” [not implemented, should match apps/web’s implementation]

#### 049-Q. Quick gloss & translation styling (§11)  **· SPEC-023 ref:** Tier 3 · **Run on:** Simulator

- ✅ quick gloss restyled with parens + smart spacing
- ✅ TokenizedText respects the text-scaling setting everywhere

#### R. Review (SRS)  **· SPEC-023 ref:** Tier 4 · **Run on:** Simulator

- ✅ No-cards-due state
- ✅ card front and back
- ✅ rate Good → next card
- ✅ all-done + stats
- ✅ undo
- ✅ daily new-card limit

#### 049-R. Review — phonetics & styling (§6)  **· SPEC-023 ref:** Tier 4 · **Run on:** Simulator

- ✅ phonetics on highlighted words; reveal on card flip
- ✅ target form emphasized in review translation; markdown rendered
- ✅ card padding halved on phones; source dates localized
- ✅ tap-to-rate zones removed

#### E. Reading  **· SPEC-023 ref:** Tier 5 · **Run on:** Simulator

- ✅ Notes ✅create/⚠️ edit/✅ rename/✅ delete + ✅ tokenized tap (after editing, translation needs to reload)
- ✅ EPUB reader resume + word lookup
- ✅ EPUB upload
- ✅ web reader fetch
- ✅ web reader TextActionMenu (copy / AI explain / translate / speak)

#### 049-E1. Reading — EPUB bookshelf & search (§9)  **· SPEC-023 ref:** Tier 5 · **Run on:** Simulator

- ✅ per-book EPUB bookshelf with reading progress
- ✅ in-book search with snippets
- ✅ EPUB opens straight to content + page-number estimates
- ✅ in-book back history
- ✅ language-specific EPUB bookshelf
- ⚠️ whole-book model re-engineering [pagination calculation should be more intelligent, but do so without loading forever - leave as is] [some pages are paginated extremely long; tokenization and translation process hangs UI because it’s not lazy or visibility driven - leave as is]
- ⚠️ dictionary popup from clicked tokens / internal links [cannot be tested - books with internal links cannot open - leave as is]
- ⚠️ in-content link fragments [yet to be tested - books cannot open - leave as is]

#### 049-E2. Reading — web reader (§10)  **· SPEC-023 ref:** Tier 5 · **Run on:** Simulator

- ✅ curated reading suggestions
- ✅ markdown formatting [cannot be tested - fails to load]
- ✅ page-title sniffing + tracked visited sites/date
- ✅ reader links open in-app
- ✅ back-to-home button
- ✅ text-source titles capped in the save bar

#### P. Settings & profile  **· SPEC-023 ref:** Tier 6 · **Run on:** Simulator + device

- ✅ Profile info
- ✅ level change
- ✅ display theme light/dark/system
- ✅ playback toggles
- ✅ review settings
- ✅ settings search
- ✅ subscription screen (pro/free)
- ✅ speech voice + rate

#### O. Offline  **· SPEC-023 ref:** Tier 7 · **Run on:** Device

- ✅ Download + delete offline dict
- ✅ tokenizer warning (Category E)
- ✅ airplane-mode reading + dictionary popup
- ✅ offline tokenization
- ✅ offline → online sync
- ⬜ network loss mid-reading

#### L. Deep links & cross-flow  **· SPEC-023 ref:** Tier 9 · **Run on:** Device

The local test page lists every deep link with known-good IDs:
`http://127.0.0.1:5001/mobile-deeplinks` (from the Pixel with adb reverse:
`http://localhost:5001/mobile-deeplinks`).

Route-group segments (`vocab/`, `media/`) are **not** part of deep links — the
app routes are `/word/[entryId]` and `/watch/[videoId]`, so word/video links
must also carry `?l2=ja` for Japanese content.

- ⬜ `languageplayer://word/92130?l2=ja` — word detail (日本語)
- ⬜ `languageplayer://watch/-tKVN2mAKRI?l2=ja` — video (打上花火)
- ⬜ `languageplayer://password-reset?token=<real token>`
- ⬜ `languageplayer://verify-email?token=<real token>`
- ⬜ `languageplayer://select-language`
- ⬜ `languageplayer://settings/display`
- ⬜ L2 switch in deeplinking (`?l2=ja` switches the stored L2 before loading)
- ⬜ forgot & reset password (deep link) [missing deeplinking (website can also reset fine]

#### Pay. Payments  **· SPEC-023 ref:** SPEC-054 · **Run on:** Device

- ⬜ Stripe card
- ⬜ WeChat / Alipay / PayPal
- ⬜ iOS IAP purchase + restore
- ⬜ free-tier gates

> Audio, visual-layout, offline, and payment checks require a human and
> (mostly) a real device — exactly why they are human checks rather than Maestro
> automation. See SPEC-054 for the detailed payment checklist. The `Run on`
> column is **iOS-first** — see
> [§ 1.3](#13-platform-split--ios-first-android-subset) for the Android subset.

### 1.3 Platform split — iOS first, Android subset

The checklist above is **iOS-first** (the `Run on` column assumes the iOS
simulator / iPhone / iPad). You do **not** run the full checklist twice:

1. **Run the full checklist once on iOS** — the app is ~100% shared React
   Native, so this covers all cross-platform logic (auth, media, dictionary,
   review, reading, settings).
2. **On Android, run a targeted platform-specific subset** — these genuinely
   differ per OS and must be verified on the Android build:
   - **Build / install / signing** — AAB install, `versionCode`, package
     `ca.zerotohero.go` (same identifier as iOS).
   - **Native modules** — SQLite, SecureStore, expo-video, expo-speech,
     expo-sharing (share sheet), TTS voices/rate.
   - **OS UI** — Android back button, permission dialogs, keyboard, status
     bar/notch, safe areas.
   - **Deep links** — Android App Links / intents vs the iOS
     `languageplayer://` URL scheme.
   - **Payments** — Stripe / WeChat / Alipay / PayPal web views; Play Billing
     is **N/A** (not implemented — SPEC-014).
   - **Tablet layout** — Android tablets, if targeted (iPad layout parity is
     tracked separately in [SPEC-052](052-mobile-large-screen-ipad-layout-parity-with-web.md);
     the 1.2 checklist no longer has a separate iPad row).
  + app icon.
- **App Privacy / Data Safety** answers (accounts, usage, purchases, etc.).
  The image reader's "Select images" sources add **Photos** — used for app
  functionality (the picked image is sent to `/vision` for OCR, not stored on
  our servers) — plus camera access, with the matching usage strings
  (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, configured in
  `apps/mobile/app.config.js`). Keep the iOS App Privacy answers and the Play
  Data safety form in step with those (SPEC-090 § Entry surfaces).
- **TestFlight** build for beta testers before submitting for review.
- Submit for review with **review notes**: demo account, sample video IDs,
  and a note that the app hits a real backend.

#### App Store listing graphics — asset requirements

> **See [SPEC-070 — Prepare Graphics for App Stores](070-store-graphics-checklist.md)**
> for the joint editorial checklist and independent native-device captures.
> This section lists App Store requirements.

Apple requires only **two** graphical assets for the store listing: the app
icon and screenshots (App Previews are optional videos). There is no feature
graphic, banner, or splash requirement for the App Store (splash screens are
app-side assets, not store assets).

**App icon — required:**

| Property | Requirement |
|---|---|
| Size | 1024 × 1024 px |
| Format | PNG, 72 DPI, RGB (no alpha/transparency) |
| Shape | No rounded corners or transparency — Apple applies the mask |
| Where | App-level "App Icon" in App Information (also shipped in the build) |

**Screenshots — required (1–10 per display size):**

| Property | Requirement |
|---|---|
| Format | `.jpeg`, `.jpg`, `.png` — **no alpha channel / transparency** |
| Count | 1–10 per display size |
| Rule | Use genuine native captures in Apple's exact accepted dimensions; App Store Connect can scale the highest applicable resolution to smaller device classes |

Current capture targets (portrait; swap dimensions for landscape):

| Device family | Accepted target resolution (px) |
|---|---|
| Large Dynamic Island iPhone (e.g. iPhone 15 Pro Max) | **1290 × 2796**; also 1260 × 2736 or 1320 × 2868 from matching hardware/profile |
| Medium Dynamic Island iPhone (if separate set needed) | 1179 × 2556 or 1206 × 2622 |
| Required iPad 13-inch category | **2064 × 2752 or 2048 × 2732**, from matching native hardware/profile |

Apple's [current screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
list medium Dynamic Island iPhone and 13-inch iPad as required categories;
verify smaller-device scaling in App Store Connect after uploading the
native large iPhone and 13-inch iPad sets. Never stretch Android, browser
or smaller iPad captures to mimic these devices. See SPEC-070 for the
complete current capture and validation plan.

**App Previews (optional):** up to 3 videos, 15–30 s, max 500 MB,
`.mov` / `.m4v` / `.mp4` (H.264 or ProRes 422), same display sizes as
screenshots.

**Status (updated 2026-08-14 via App Store Connect API):** screenshots are
present on both 3.0.0 and 3.1.0 en-CA localizations — iPhone 6.7" ×10,
iPad Pro 12.9" ×3, iPad Pro 12.9" (3rd gen) ×9. The earlier 2026-08-12 note
("iPad screenshots are the main gap") is resolved. No App Previews yet
(optional). App icon present from build (app-level in App Information).

**Current refresh:** capture the prioritized 8–10 actual in-app screens in
SPEC-070 on a native iPhone 15 Pro Max and genuine 13-inch-category iPad,
with equivalent editorial choices captured separately on Android. Historical
uploaded assets remain documented above; the new refresh is pending.

### 1.4 Simulator vs real device — concrete steps

> ⚠️ **The simulator block below is deprecated.** Per the 2026-08-29 status
> change in [§ 1.1](#11-how-to-run), this machine has no simulator runtimes, so
> every row runs on a **physical device**. The simulator commands are kept
> because a machine that still has runtimes can use them; do not mark a row as
> passed from a simulator here. To operate a device (screenshot, tap, type) see
> [ARCH-028 § Drive the device from the Mac](../arch/028-local-development-runbook.md#drive-the-device-from-the-mac).

**The local Flask flag.** `EXPO_PUBLIC_API_URL` selects which Flask server the
app talks to. It is read at **bundle time** in `lib/api-url.ts`, so set it
**before** starting Metro / building; changing it later requires restarting the
dev server (or rebuilding). Dev builds default to the right local URL
automatically via `__DEV__`, but set it explicitly whenever you need control
(release builds, LAN IP, staging).

**Local Flask server** — start it on the Mac first (per AGENTS.md this is the
developer's job, not the agent's):

```bash
cd zerotohero-python-server && python3.10 app.py   # serves http://127.0.0.1:5001
```

#### iOS Simulator
The simulator shares the Mac's network stack, so `localhost:5001` reaches the
Mac's Flask server directly.

```bash
# Dev (Expo Go / dev build) — __DEV__ already defaults to localhost:5001
cd apps/mobile && npx expo start --ios

# Release build on the simulator (matches the shipped binary)
cd apps/mobile && EXPO_PUBLIC_API_URL=http://localhost:5001 npx expo run:ios --configuration Release

# …or install the built archive directly:
# xcrun simctl install booted ~/Desktop/LanguagePlayer.xcarchive/Products/Applications/LanguagePlayer3.app
```

#### Real device (iOS or Android)

> ⚠️ **Expo Go is SIMULATOR-ONLY for this project.** A physical iPad/iPhone
> must use a **development build** (`npx expo run:ios --device`) or a
> TestFlight / Ad Hoc build. Do **not** suggest Expo Go for physical-device
> testing — the SDK 57 native modules (incl. IAP) are not present in Expo Go,
> and the app's bundle id is `ca.zerotohero.go`, not `host.exp.Exponent`.

A physical device cannot reach your Mac's `localhost` — point it at your Mac's
**LAN IP** and install a dev build:

```bash
ipconfig getifaddr en0        # macOS: your LAN IP, e.g. 192.168.1.130
cd apps/mobile && EXPO_PUBLIC_API_URL=http://<mac-lan-ip>:5001 npx expo run:ios --device
```

- Phone and Mac must be on the **same Wi-Fi**, and the Flask server must accept
  LAN connections (if a device can't connect, it may be bound to `127.0.0.1`
  only — verify with `curl http://<mac-lan-ip>:5001/`).
- On-device checks that need this setup: audio (TTS), offline (airplane mode),
  payments (Stripe/IAP web views), permissions — the `Device` rows in § 1.2.

#### Android emulator
The Android emulator reaches the host via `10.0.2.2` (already the `__DEV__`
default in `lib/api-url.ts`):

```bash
cd apps/mobile && EXPO_PUBLIC_API_URL=http://10.0.2.2:5001 npx expo start --android
```

> **Never ship a build pointing at `localhost` or a LAN IP.** Release builds
> must use `https://pythonvps.zerotohero.ca` — see § 2 (and the
> [Problems encountered](#problems-encountered) section for the stale-bundle
> trap that produced a `localhost:5001` release).

### 1.5 The four iOS run/build modes & conflicts

| # | Mode | Command | API URL | Native build? |
|---|---|---|---|---|
| 1 | Simulator ONLY · Metro + Expo Go | `npx expo start --ios` | `localhost:5001` (dev default) | ❌ |
| 2 | Simulator · built app | `npx expo run:ios` · `npx expo run:ios --configuration Release` | `localhost:5001` (dev default) | ✅ |
| 3 | Real device · built app | `npx expo run:ios --device` (Expo Go is NOT supported on physical devices), or TestFlight / Ad Hoc from a § 3 archive | `http://<mac-lan-ip>:5001` (dev) / prod | ✅ |
| 4 | App Store · archive | `xcodebuild … archive` (see § 3) | `https://pythonvps.zerotohero.ca` (explicit) | ✅ |

**Conflicts:**
- **One Metro at a time** (port 8081) — modes 1 and dev-mode 2 both start
  Metro; kill first with `kill $(lsof -ti:8081)`.
- **One native build at a time** — modes 2 and 4 share DerivedData +
  `ios/Pods`; never run an archive while `expo run:ios` is compiling.
- **Env-var scoping** — dev modes default to localhost via `__DEV__`; the
  archive MUST set `EXPO_PUBLIC_API_URL` explicitly and keep it scoped to that
  command (a leaked prod URL makes dev hit production).
- Simulator vs real device are independent; Expo Go (`host.exp.Exponent`) and a
  dev build (`ca.zerotohero.go`) can coexist installed, but only one is
  frontmost.
- The iOS bundle ID is `ca.zerotohero.go` — real-device dev builds and archives
  need provisioning for that ID (not `ca.zerotohero.app`).

**Troubleshooting — `expo start` crashes with `Cannot find module 'expo-router/_ctx-shared'`:**
The root `@expo/cli` / `@expo/router-server` (typed-routes generation, enabled
via `experiments.typedRoutes`) must resolve `expo-router` from the **root**
`node_modules`. Keep `expo-router` in the ROOT `package.json`
`devDependencies` so it stays hoisted; if it ever gets nested back under
`apps/mobile/node_modules` (e.g., after a lockfile regeneration), mode 1 fails
at startup. Note: the archive build does **not** cause this — it is purely a
dependency-hoisting condition.

### 1.6 Failure handling

- Any **blocking** failure (crash, broken login, wrong API host, corrupt data)
  stops the release — fix, rebuild, re-verify.
- Non-blocking cosmetic issues may ship but must be logged for the next release.



## 2. Release build — common to both stores

### Production API URL — REQUIRED, not optional

Set `EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca` **explicitly** on the
build command for **both** the iOS archive and the Android AAB. Do **not** rely
on `.env.production.local` — it is not reliably applied during native builds
(see [Problem #2](#2-stale-bundle-embedded-localhost5001)). `lib/api-url.ts`
already defaults Release builds to production via `__DEV__`, but the explicit
env var is the source of truth.

### Version bump

- Product version + shared store build number live in
  `packages/shared/src/version.json` (`PRODUCT_VERSION`,
  `PRODUCT_BUILD_NUMBER`); `apps/mobile/app.config.js` reads them for
  `expo.version`, `ios.buildNumber`, and `android.versionCode`.

> **SPEC-076 (2026-08-14):** versioning is now scripted. Use
> `scripts/bump-product-version.mjs <major|minor|patch>` to bump the shared
> product version, `scripts/next-build.mjs` to assign the shared iOS+Android
> build number, and `scripts/verify-version.mjs` as a pre-upload gate after
> `expo prebuild` and after the archive build. Consumed build numbers live in
> `docs/versioning/build-ledger.md` — never reuse one.

## 3. Apple App Store (iOS)

> **Strategy:** this app **replaces the GO Legacy listing** and is renamed
> "Language Player 3"; the Classic app stays live as "Language Player 2". The
> build uses the GO bundle ID **`ca.zerotohero.go`** (set in
> `apps/mobile/app.config.js` `ios.bundleIdentifier` and the native project) because
> a listing's bundle ID cannot change — see
> [Store strategy](#store-strategy-2026-08-06) for the full reasoning.

### 3.1 Build the Release archive

Run from `apps/mobile/`:

```bash
cd /Users/longjiang/Projects/language-player/apps/mobile

rm -rf ~/Desktop/LanguagePlayer.xcarchive

EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca \
  xcodebuild \
    -workspace ios/LanguagePlayer3.xcworkspace \
    -scheme LanguagePlayer3 \
    -configuration Release \
    -destination 'generic/platform=iOS' \
    -allowProvisioningUpdates \
    -archivePath ~/Desktop/LanguagePlayer.xcarchive \
    archive -jobs 4 2>&1 | tee /tmp/lp-archive.log
```

- `-jobs 4` is fine once the module cache is **warm**. On a **cold** DerivedData
  it can hit the RNSVG race — see
  [Problem #1](#1-rnsvg-rnsvgforeignobjectmanagermm-compile-failure-under--jobs-4-transient).
  When in doubt, `-jobs 1` is guaranteed correct (just slower).
- The archive lands at `~/Desktop/LanguagePlayer.xcarchive`.

> **Note (2026-08-14, corrected 2026-08-16):** `expo prebuild` regenerates
> `ios/` without a development team, so the archive fails with "Signing for
> LanguagePlayer3 requires a development team". The project was renamed from
> `LanguagePlayer` to `LanguagePlayer3`, so the workspace is
> `ios/LanguagePlayer3.xcworkspace` and the scheme is `LanguagePlayer3`.
> Env vars alone (`DEVELOPMENT_TEAM=9CS9PCBX32 CODE_SIGN_STYLE=Automatic
> CODE_SIGN_IDENTITY="Apple Development"` on the command line) were **not**
> sufficient on the original Xcode 26 — the archive still failed the team
> check. **Updated 2026-08-25:** on Xcode 26.6 the command-line
> `DEVELOPMENT_TEAM=9CS9PCBX32` alone (with `-allowProvisioningUpdates`) is
> enough — the archive signs with `Apple Development` and exports cleanly. If a
> future Xcode regresses and rejects the env var again, after every prebuild
> also write these two settings into
> `ios/LanguagePlayer3.xcodeproj/project.pbxproj` (both the Debug and Release
> build configurations, next to `CODE_SIGN_IDENTITY[sdk=iphoneos*]`):

```text
CODE_SIGN_STYLE = Automatic;
DEVELOPMENT_TEAM = 9CS9PCBX32;
```

> Keep the env vars on the archive command too — they are harmless and cover
> the identity; the pbxproj entries are what satisfy the team check. The
> embedded app is `Products/Applications/LanguagePlayer3.app` (not
> `LanguagePlayer.app`).

### 3.2 Verify the archive + embedded bundle

```bash
ARCHIVE=~/Desktop/LanguagePlayer.xcarchive
plutil -p "$ARCHIVE/Info.plist"   # CreationDate, CFBundleShortVersionString, CFBundleVersion, SigningIdentity
ls -la "$ARCHIVE/Products/Applications/LanguagePlayer3.app"

BUNDLE="$ARCHIVE/Products/Applications/LanguagePlayer3.app/main.jsbundle"
grep -c 'pythonvps.zerotohero.ca' "$BUNDLE"   # expect ≥ 1
grep -c 'localhost:5001'          "$BUNDLE"   # expect 0
grep -c '127.0.0.1:5001'          "$BUNDLE"   # expect 0
```

The bundle is Hermes bytecode, but URL strings are plain text in the string
table, so `grep` works. If `localhost:5001` appears, the bundle is stale/wrong
— see [Problem #2](#2-stale-bundle-embedded-localhost5001).

### 3.3 Upload to App Store Connect

- **Browserless (recommended, no EAS):** `scripts/upload.mjs` wraps Apple's
  Transporter CLI (`xcrun iTMSTransporter`, ships with Xcode):

  ```bash
  export LP_APPLE_ID="you@example.com"
  # App-specific password: appleid.apple.com → Sign-In & Security → App-Specific Passwords
  export LP_APPLE_APP_SPECIFIC_PASS="xxxx-xxxx-xxxx-xxxx"

  node scripts/upload.mjs ios ~/Desktop/LanguagePlayer3-3.1.0.ipa --dry-run  # validates version/build first
  node scripts/upload.mjs ios ~/Desktop/LanguagePlayer3-3.1.0.ipa
  ```

  The script reads the IPA's `Info.plist` and aborts on a version/build
  mismatch with `packages/shared/src/version.json`. It expects an `.ipa`, not
  the `.xcarchive` — export one from the archive (Xcode Organizer → Distribute
  App → App Store Connect → export the IPA, or `xcodebuild -exportArchive`).

  > **Xcode 26 note:** Xcode ships only a Transporter shim. If upload fails
  > with OSStatus error `-10661`, install the free **Transporter** app from
  > the Mac App Store; the script prefers
  > `/Applications/Transporter.app/Contents/itms/bin/iTMSTransporter`
  > automatically. If the Apple ID belongs to multiple App Store Connect
  > teams, set `LP_APPLE_ITC_PROVIDER=9CS9PCBX32` (the app's team short
  > name) — otherwise upload fails with "Client configuration failed".

> **Verified 2026-08-14:** 3.1.0 (build 3) was uploaded to App Store Connect
> through this path. Gotchas (first run downloads Transporter's runtime,
> multi-provider `-itc_provider`, password hygiene) are collected in
> [ARCH-029 § 10](../arch/029-production-deployment-runbook.md).
> Version creation + review submission are also automated:
> `node scripts/upload.mjs appstore submit 3.1.0` (ARCH-029 § 4.3), and
> listing copy via `appstore metadata` (`--description`, `--promo-text`,
> `--keywords`).

- **Manual alternative:** `open -a Xcode` → **Window → Organizer** → select the
  `LanguagePlayer` archive → **Distribute App** → **App Store Connect**
  (re-signs with the Distribution certificate during export), or drag the IPA
  into the **Transporter** app.

> **Signing note:** the raw archive is signed with the **Apple Development**
> identity + automatic provisioning (project uses `-allowProvisioningUpdates`).
> For a real submission, export with the **Apple Distribution** certificate —
> either via the project's signing settings or Xcode Organizer's Distribute
> wizard. Because this build replaces the **GO** listing, the Distribution
> profile must be for **`ca.zerotohero.go`** (the new app's production bundle
> ID), not `ca.zerotohero.app`. Confirm the build appears in App Store Connect
> under the GO app record after upload (processing takes a few minutes).

### 3.4 App Store Connect setup

- App name, subtitle, description, keywords, category, and **screenshots**
  (6.7" iPhone + iPad) + app icon.
- **App Privacy / Data Safety** answers (accounts, usage, purchases, etc.).
  The image reader's "Select images" sources add **Photos** — used for app
  functionality (the picked image is sent to `/vision` for OCR, not stored on
  our servers) — plus camera access, with the matching usage strings
  (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, configured in
  `apps/mobile/app.config.js`). Keep the iOS App Privacy answers and the Play
  Data safety form in step with those (SPEC-090 § Entry surfaces).
- **TestFlight** build for beta testers before submitting for review.
- Submit for review with **review notes**: demo account, sample video IDs,
  and a note that the app hits a real backend.

## 4. Google Play Store (Android)

> **Updated by [SPEC-067 — Google Play Release Runbook](067-google-play-release-runbook.md).**
> SPEC-067 is the authoritative step-by-step Android release process (account
> verification, AAB build, signing, Play Console setup, tracks, rollout). This
> section remains as the concise overview.

### 4.1 Use the verified existing Play Developer account

The Play Developer account was **not deleted** — it became **unverified**
after we neglected to renew our business information
([ADR-0013](../adr/0013-app-store-strategy.md)), and it was **re-verified
2026-08-11**. Classic's **"Language Player 2"** remains live on Google Play
under `ca.zerotohero.app`. The account is now in good standing; the remaining
Google Play work is creating the **"Language Player 3"** app and configuring
Play Billing:

1. Go to [play.google.com/console](https://play.google.com/console) and sign
   in with the existing developer account.
2. Confirm the account status is green/verified (no pending verification or
   business-info tasks).
3. Create the **"Language Player 3"** app under `ca.zerotohero.go` (§ 4.2)
   and set up Play Billing (SPEC-054 § 1.5).
4. **Keep the business / developer info current** thereafter — the lapsed
   renewal is what originally left the account unverified.

> ⚠️ Play Console's UI and requirements change; verify exact steps at
> execution time. The account should **not** need the one-time US$25
> registration fee; only register a new account if Play Console ever reports
> the existing one is fully closed (see SPEC-014).

### 4.2 Build the Android release (AAB)

No `android/` native dir or `eas.json` exists in `apps/mobile/` yet — generate
the native project once, then build:

```bash
cd /Users/longjiang/Projects/language-player/apps/mobile

EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca \
  npx expo prebuild --platform android

cd android && ./gradlew bundleRelease
# Output: android/app/build/outputs/bundle/release/app-release.aab
```

- **AAB** (Android App Bundle) is required by Play — Google derives per-device
  APKs from it. (EAS Build is a possible alternative later; the CLI route
  matches the project's manual build style.)
- **Signing:** generate an **upload key** (`keytool`), and enroll in **Play App
  Signing** — Google holds the app-signing key; you keep the upload key.

### 4.3 Play Console — publish

1. **Create app** — name, default language, app-or-game, free/paid, category.
2. **App content** — data safety form, ads declaration, **content rating**
   (IARC questionnaire), target audience, privacy policy URL, government-app
   declaration.
3. **Release management** — upload the `.aab` and roll through tracks:
   **Internal testing** → **Closed testing** (opt-in testers) → **Open
   testing** → **Production**.
4. **Store listing** — short & full description, screenshots (phone + tablet),
   feature graphic, icon, promo text, contact details.
5. **Rollout** — use a staged rollout (e.g., 10% → 100%) for Production.

### 4.4 Caveats for the first Android release

- **Google Play Billing is not implemented** (SPEC-014) — Android IAP is
  blocked until the "Language Player 3" app, its Play Billing product, and
  the Play Billing implementation exist (the account itself is verified).
  Launch with free-tier features + web-based payments; add Play Billing
  later.
- The GO listing's `pro_go` lifetime product exists as **iOS IAP only**
  today, and the new app uses it (Classic's `pro` belongs to
  `ca.zerotohero.app`). Pro grants are backend-driven — an Android user who
  purchased via iOS still gets Pro through the shared subscription grant.

## 5. Post-release

- Watch store crash reports (App Store Connect / Xcode Organizer; Play Console
  → Android Vitals).
- Keep TestFlight and Play testing tracks fresh for the next build.
- **iOS rollback:** upload a previous build or use App Store Connect's release
  controls. **Android rollback:** pause the staged rollout or unpublish the
  version.

## Problems encountered

Several real failures were hit while producing App Store–ready archives.
They are documented so they are not re-diagnosed from scratch.

### 1. RNSVG `RNSVGForeignObjectManager.mm` compile failure under `-jobs 4` (transient)

**Symptom:** on a **cold** DerivedData, `xcodebuild archive -jobs 4` failed with:

```
error: .../react-native-svg/apple/ViewManagers/RNSVGForeignObjectManager.mm
CompileC .../RNSVGForeignObjectManager.o ... (in target 'RNSVG' from project 'Pods')
** ARCHIVE FAILED **
```

**Diagnosis:** not a code bug. Re-running the *exact* clang command for that
single file (extracted from the build's `*-common-args.resp` in DerivedData)
compiled successfully in isolation. The failure is a **parallel-build race**:
with `-fmodules` and a cold module cache, concurrent clang processes contend
writing `ModuleCache.noindex`, producing spurious "file not found" / "unknown
type" errors in random pods (RNSVG here).

**Workarounds (pick one):**
- `-jobs 1` — fully serial, guaranteed to pass (slow: a full rebuild can take
  1–2+ h on an M2).
- Rebuild with `-jobs 4` after the module cache is warm — the race does not
  reappear on incremental/warm-cache builds.

**Do not** edit `react-native-svg` source or bump its version to "fix" this.

### 2. Stale bundle embedded `localhost:5001` (production URL not baked in)

**Symptom:** the first `-jobs 1` archive built without an explicit env var
produced a `.app` whose `main.jsbundle` contained `localhost:5001` and **zero**
occurrences of `pythonvps.zerotohero.ca` — even though
`apps/mobile/.env.production.local` existed with the correct value.

**Diagnosis:** the `.env.production.local` fallback is **not reliably applied**
during `xcodebuild archive` (the bundle phase can reuse a stale/cached bundle or
not load the env file depending on how the build is invoked). The archive
silently shipped the localhost dev URL — exactly what must never reach the
stores.

**Fix (must be done every release):**
1. Set `EXPO_PUBLIC_API_URL` **explicitly** in the build command (above).
2. If re-archiving over a previous build, **delete the stale bundle** in
   DerivedData so the bundle phase is forced to re-run:

   ```bash
   DD=~/Library/Developer/Xcode/DerivedData/LanguagePlayer-*/Build/Intermediates.noindex/ArchiveIntermediates/LanguagePlayer/BuildProductsPath/Release-iphoneos
   rm -f "$DD"/main.jsbundle "$DD"/main.jsbundle.meta
   ```

3. **Always** verify the final bundle with the greps in
   [§ 3.2](#32-verify-the-archive--embedded-bundle) before uploading.

### 3. `.env.production.local` is not a reliable source of truth

The file exists and `@expo/env` *does* load it in a clean `export:embed`
production run (verified: `NODE_ENV=production` → loads `.env.production.local`
→ `EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca`). But because the
`xcodebuild` bundle phase can hit a stale bundle path, the file must be treated
as a **defense-in-depth fallback, never the primary mechanism**. The explicit
command-line env var is the source of truth for release builds.

### 4. Release archive fails at "Bundle React Native code and images": `import()` cannot be compiled by Hermes

**Symptom** (3.11.0 / build 32, 2026-12-04, Xcode 27.2): the archive compiles
every pod, bundles the JS (`iOS Bundled … (4597 modules)`), and then dies in
the `Bundle React Native code and images` phase with:

```text
main.jsbundle:428083:26: error: Invalid expression encountered
          var fs = await import(/* webpackIgnore: true */
                                ^~~~~~~~~~~~~~~~~~~~~~~~
main.jsbundle:428085:32: error: Invalid expression encountered
          var nodePath = await import(/* webpackIgnore: true */
Emitted 2 errors. exiting.
** ARCHIVE FAILED **
```

**Diagnosis:** Hermes' bytecode compiler in this toolchain has **no support for
dynamic `import()`** — `hermesc` rejects it in isolation too
(`printf 'var x = await import("fs")' | hermesc -emit-binary`) — and Babel
leaves a dependency's `import()` untouched because Metro reports that the
runtime supports it, so hermesc is the first tool to complain. The two calls
belong to `kuromoji-ko`'s bundled `dist` (`loadArrayBuffer`'s Node branch:
`await import("fs/promises")`, `await import("path")`). That branch is guarded
by `typeof process !== "undefined" && process.versions?.node`, so it is dead in
React Native and already has a `try/catch` that falls back to `fetch()`.
Debug builds never surface this: they serve JS from Metro and are never
bytecode-compiled, which is why every dev build on the same tree worked.

**Fix (committed, not a node_modules patch):** a Babel plugin in
`apps/mobile/babel.config.js` rewrites `import()` into a rejected promise for
files under `node_modules` only (app code keeps its lazy `import()` semantics),
so the dead branch still throws into the same `catch` and the `fetch()` path is
unchanged. No dependency is forked, and Android's Release bundle gets the same
protection.

**Do not** "fix" this by removing Korean tokenization, by `-jobs 1`, or by
disabling Hermes (`expo.jsEngine` in `ios/Podfile.properties.json` is
`hermes`). If a future dependency's dynamic import is on a live path, rewrite
that call site — a rejected promise would only be correct for a dead branch.

## Release checklist (per release — tick these for each new release)

> The dual-store launch this spec planned is **complete** (Play account
> verified 2026-08-11; both apps live). The list below is the reusable
> per-release gate, not a record of one run, so it starts unticked each time.

- [ ] `packages/shared/src/version.json` bumped (`PRODUCT_VERSION` +
      `PRODUCT_BUILD_NUMBER` via `scripts/next-build.mjs`) — picked up by `apps/mobile/app.config.js`
- [ ] Human QA checklist (§ 1.2) passed on the release build
- [ ] Build command includes `EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca`
- [ ] Stale bundle removed; bundle verified (`pythonvps` ≥ 1, `localhost:5001` = 0)
- [ ] **iOS:** archive verified → uploaded → App Store Connect build appears → submitted
- [ ] **Android:** `.aab` built & signed → Internal → … → Production
- [ ] Store listings complete (screenshots, privacy policy, data safety, content rating)
- [ ] Build recorded with `scripts/record-build.mjs`, tags cut with `scripts/tag-release.mjs`

## Related docs

- [ADR-0027 — Defer Automated E2E — Human QA](../adr/0027-defer-automated-e2e-human-qa.md) — why releases use human QA, not Maestro
- [ADR-0013 — App Store Strategy & Product Naming](../adr/0013-app-store-strategy.md) — *which* app/listing, bundle ID, IAP, Play account status
- [SPEC-023 — Mobile E2E Testing](023-mobile-e2e-testing.md) — deferred; source of the human QA checklist
- [SPEC-014 — Subscription/Payment System](014-subscription-payment-system.md) — IAP + Play Billing caveats
- [SPEC-054 — Subscription & Payment Testing](054-subscription-payment-testing.md) — detailed payment checklist
- [SPEC-067 — Google Play Release Runbook](067-google-play-release-runbook.md) — step-by-step Android release process
- [AGENTS.md](../../AGENTS.md) — dev-server conventions, Node 22 requirement, "never run builds un-prompted"
