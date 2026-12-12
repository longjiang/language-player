# AGENTS.md — Instructions for AI Coding Agents

## Project Identity

**Language Player** — A language learning platform using authentic video content with interactive dual subtitles. 18 interface languages (L1) and 110 learning languages (L2). Web + Mobile + Python backend.

## Essential Context

### What This Project Is
A monorepo consolidating three legacy codebases:
1. `zerotohero-nuxt/` (Vue 2/Nuxt 2) — **Classic** full-featured web app. REFERENCE ONLY. Do not edit.
2. `language-player-3/` (React Native/Expo 51) — **GO** mobile app. REFERENCE ONLY. Archived into `apps/mobile-go-legacy/` (Phase 8). Superseded by the fresh React Native port at `apps/mobile/` (see ADR-0010).
   See `docs/arch/002-go-app-architecture.md` for a full analysis of its screens, components, and patterns.
3. `zerotohero-python-server/` or `zerotohero-python/` (Flask) — Backend. REFERENCE + eventual migration source.
   See `docs/arch/003-python-backend-architecture.md` for a full analysis of its routes, utilities, and patterns.

Note that the above three directories are **independent Git repositories**. They are listed in `.gitignore` so the monorepo does not track them yet. If need to commit changes to them, first `cd` into the directory and commit there. Never commit the monorepo unless the these are ignored in `.gitignore`, and never register them as submodules, or Netlify deploy will fail.

The **active development** happens in:
- `apps/web/` — Next.js 16.3 App Router with React 19 (replaces Classic; see ADR-0025)
- `apps/mobile/` — React Native/Expo 57, fresh port from Next.js per ADR-0010 (replaces legacy GO app at `apps/mobile-go-legacy/`)
- `apps/admin/` — Next.js 16 admin console on port 3100 (users, content, analytics, transactions, affiliates; see ADR-0032 and SPEC-060/099/100/101/102)
- `apps/chrome-extension/` — Chrome extension (side panel, page tokenization); no package.json, built with `node apps/chrome-extension/build.mjs`
- `packages/shared/` — Shared types & constants
- `packages/api-client/` — Shared API client
- `packages/utils/` — Shared utilities

### Critical Architecture Rules

1. **Shared packages must be platform-agnostic.** No React, React Native, Next.js, or Node-specific imports in `packages/*`. Use only pure TypeScript and cross-platform libraries (Axios, date-fns, etc.).

2. **UI components are NOT shared** between web and mobile. The rendering models are fundamentally different (React DOM vs React Native). Share logic, not views.

3. **The Nuxt Classic app is the source of truth for features.** When implementing a feature in the Next.js app, FIRST read the corresponding Nuxt page/component/store to understand how it works, THEN implement it in Next.js using the shared packages.

4. **Language state flows L1 → L2.** Every language-specific page lives under `/[l1]/[l2]/...`. The middleware (`apps/web/src/proxy.ts` — Next 16 renamed `middleware.ts` to `proxy.ts`) reads these params, looks up language objects, and provides them via React Context.

5. **The backend is a Flask API** with a local dev URL and a production URL, both noted in `apps/web/src/lib/api-url.ts`. All data goes through it — clients never talk to the database or the auth provider directly. Since the SPEC-039 migration the store is **Supabase Postgres** (content and user data) and auth is **GoTrue**, both proxied through Flask; Directus 8 is legacy and its utilities (`utils_directus.py`) are deleted. Preserve that boundary: add endpoints under `zerotohero-python-server/routes/` rather than calling Supabase from web or mobile.

6. **Use semantic design tokens, not hardcoded colors.** Never use hex values (`#fff`, `#94a3b8`, `#888`) or named colors (`"white"`, `"black"`) in components. Use NativeWind/Tailwind semantic classes like `text-foreground`, `text-muted-foreground`, `text-primary-foreground`, `bg-background`, `bg-card`, `border-border`. For React Native props that don't accept classes (e.g., `placeholderTextColor`, lucide icon `color`), import from `@/lib/theme-colors` which derives hex values from `packages/shared/src/tokens.ts`. Both apps share the same design tokens — colors, typography, spacing — from a single source of truth.

7. **Always import `PYTHON_API_URL` from `@/lib/api-url`**, never from `process.env`. The shared module is the single source of truth — it reads `NEXT_PUBLIC_API_URL` with a localhost fallback. Using `process.env.PYTHON_API_URL` directly in server code will silently fall back to `http://127.0.0.1:5001` in production if only `NEXT_PUBLIC_API_URL` is set in the deployment environment, breaking login, video/channel APIs, and subtitle fetching.

   **Classic (Nuxt) backend URL** — `zerotohero-nuxt/lib/utils/servers.js` exports `PYTHON_SERVER` with the **production URL as the default** (`https://python.zerotohero.ca/`). Override it per-environment with a `PYTHON_SERVER` env var — never by editing the committed default. Local dev: put `PYTHON_SERVER=http://127.0.0.1:5001/` in `zerotohero-nuxt/.env` (gitignored) or prefix the dev command. `nuxt.config.js` bakes the same resolved value into the client bundle, so the nuxt-auth URLs stay in sync. Committing a localhost value to `servers.js` breaks production (all user-data calls hit the user's machine); this happened in SPEC-039 5.8 and is tracked in commit `382e935f`.

   **Classic authenticated calls must use `$axios`, not plain `axios`.** The `@nuxtjs/auth-next` refresh scheme attaches the token and auto-refreshes expired access tokens only on the Nuxt `$axios` instance. Plain `axios` calls (with a manually-attached `Authorization` header) bypass that and 401 once the 1-hour access token expires (the "auto-logged-in but request errors" storm). All stores and `plugins/directus.js` were converted in commit `94ff3350` — keep new Flask calls on `$nuxt.$axios`/`this.$axios` and don't reintroduce `import axios from "axios"` for authenticated endpoints.

8. **Browser and mobile uploads to Flask must be multipart.** The production API sits behind a WAF that answers `418` to any raw request body containing a NUL byte (every image, EPUB and audio/video part does) and `413`/`502` to multipart bodies above roughly 2.4 MB. Send bytes as `multipart/form-data` with a `file` part, keep parts ≤2 MiB, and never set `Content-Type` manually on web. A `401` means the request reached Flask; a `418` or a CORS error on an upload means the gate blocked it. See [SPEC-113 § Client uploads and the production gate](docs/specs/113-user-file-store.md#client-uploads-and-the-production-gate-waf-418-401) and ARCH-029 § 3.2.

### Before Implementing Any Feature

1. Check if `@langplayer/shared` already has the types you need
2. Read `docs/specs/` for existing feature specifications
3. Read `docs/adr/` for relevant architecture decisions
4. Read `docs/arch/` for relevant as-built architectural description
5. Check if the Flask server already has the endpoint you need in `zerotohero-python-server/routes`
6. If working on `apps/web`, also check if `@langplayer/api-client` already has the Next.js endpoint you need. Note that `@langplayer/api-client` is largely a wrapper around the Flask server

### File Naming & Organization

```
apps/web/src/
├── app/                    ← Next.js App Router pages
│   ├── [l1]/[l2]/         ← Language-pair scoped routes
│   ├── api/                ← Route handlers (videos, channels, auth, glyph-font, affiliate)
│   └── login/ register/ auth/ …  ← Auth pages, top-level (no language context)
├── components/
│   ├── ui/                 ← shadcn/ui primitives (Button, Input, etc.)
│   ├── video/              ← Video player components
│   ├── dictionary/         ← Dictionary components
│   ├── reader/ settings/ textbook/  ← Reader, settings, textbook components
│   └── layout/             ← Header, sidebar, navigation
├── hooks/                  ← React hooks (useVideo, useDictionary, etc.)
├── lib/                    ← Next.js-specific utilities
└── providers/              ← React Context providers
```

### Key Terms

- **L1** = Native language (UI language, e.g., `en`)
- **L2** = Target language being learned (e.g., `zh`, `ja`)
- **Directus** = legacy headless CMS from before the Supabase migration; still visible in old table and route names, but no longer in the live data path
- **Lemma** = Base/dictionary form of a word
- **Token** = A word or punctuation unit after tokenization
- **CEFR** = Common European Framework of Reference (A1–C2)
- **HSK** = Chinese proficiency test levels (1–6)
- **JLPT** = Japanese proficiency test levels (N5–N1)

### Commands

```bash
nvm use 22                    # Required Node version
npm install                   # Install all workspace deps
npx turbo dev                 # Start all dev servers
npm run dev -w apps/admin     # Admin console only (port 3100)
npx turbo build               # Build all apps (⚠️ deletes .next, conflicts with dev)
npx turbo build --filter=@langplayer/web  # Build only web (⚠️ same, conflicts with dev)
npx turbo lint                # Lint all
npx turbo typecheck           # Type-check all (safe with dev running)
npm run build:check -w apps/web  # Safe build check (uses isolated .next-check/, safe with dev running)
```

#### Pre-commit verification

- **Run fast checks automatically before every commit, without asking for confirmation.** Run `npx turbo typecheck` from the root, ESLint on changed lintable files using their workspace config, relevant unit tests, and `git diff --check`. Check staged changes with `git diff --cached --check` before committing. Run independent checks concurrently where practical. For documentation changes also run `npm run check:docs`.
- **Skip the isolated web build for routine changes** such as UI feedback, translations, and review logic. Do not request build approval for these changes.
- **Require `npm run build:check -w apps/web`** for web release preparation, an explicit request, or changes affecting Next.js configuration, web dependencies or build tooling, routing or middleware, server/client boundaries, static generation, server rendering, global CSS, or bundling. Assess the effect of the change, including shared code. Editing a page component alone does not change routing.
- The isolated check runs a production build. When required, obtain explicit consent unless already granted. Report which checks ran and any gaps. Resolve failures before committing.

#### Build consent

**Production and native builds require explicit consent. Reuse a suitable existing build whenever possible.**

- **Never build or rebuild unless the user explicitly asks.** Builds take 15–20+ minutes and block the user's machine. This includes `npx expo run:ios`, `npx expo run:android`, `npx expo prebuild`, `npx turbo build`, `npm run build`, `npx next build`, and any other command that triggers a native or production build. When a build is needed, tell the user the command to run and wait for them to confirm it succeeded.
- **Before building for iOS, confirm the target explicitly.** Ask whether the user wants a simulator build (`Debug-iphonesimulator`) or a device build (`Debug-iphoneos`), and which device if physical. One binary cannot serve both: a simulator build cannot be installed on a device, and a device build cannot run in the simulator. Never build until the user clarifies.
- **The dev-build pipeline is ARCH-028 / SPEC-076 — use it, don't improvise.** Mobile dev (Debug) builds are built, recorded, and retained through the **unified build ledger** (`docs/versioning/build-ledger.md`, one row per commit, artifacts under the gitignored `.dev-builds/`). Use:
  - `node scripts/dev-build.mjs <ios-sim|ios-device|android>` — the tracked way to make a Debug build (Metro-connected, Debug config only, refuses a dirty git tree, bakes `ip.txt` on device builds, records a ledger row, retains only the 3 most recent dev builds, `--keep N`/`--allow-dirty`/`--dry-run`).
  - `node scripts/verify-dev-build.mjs <N|latest>` — prove what a build mirrors (re-hash vs ledger, `ip.txt`, embedded commit, commit exists in git).
  - `node scripts/install-dev-build.mjs --device <udid>` — the tracked way to put a retained dev build on a physical iOS device, **LAN-change-proof**: derives the current Metro host at run time, refuses to launch when Metro isn't reachable, installs, and launches with `-RCT_jsLocation <host>:<port>` so a stale `ip.txt` (baked at build time) can't leave the app on the "No script URL provided" redbox. It prefers the session recorded by `start-metro.sh` (so a tunnel host works too), then **verifies the device actually connected** and diagnoses an isolating network. `--dry-run`/`--no-launch`/`--artifact`/`--metro-host`/`--metro-scheme`/`--verify-timeout` available. Docs: ARCH-028 § "Install a retained dev build onto the device (LAN-change-proof)".
  - `node scripts/start-metro.sh` — the tracked way to start Metro for a **physical device** (simulator still uses `npx expo start --ios`): derives the host from the interface that can actually reach the device (not just `en0`), exports the matching `EXPO_PUBLIC_API_URL`, refuses a second instance on `8081`, never starts Flask, and records the session in `.dev-builds/metro-runtime.json` for `install-dev-build.mjs`. `--check` is preflight-only; `--tunnel` + `--api-url` is the escape hatch when public Wi-Fi isolates clients. Docs: ARCH-028 § "Networking conditions — how the Metro host is chosen".
  - Release/archive + number assignment are SEPARATE: `scripts/next-build.mjs` assigns the next build number (`ios.buildNumber` = `android.versionCode` = `N`, written to `packages/shared/src/version.json`), `scripts/record-build.mjs` records a consumed store build, `scripts/tag-release.mjs`, `scripts/verify-version.mjs` gates pre-upload, `scripts/bump-product-version.mjs` bumps the product version. **Never reuse a build number.** Full flow, archive-to-IPA/AAB exports, and ledger upkeep live in `docs/arch/028-local-development-runbook.md`, `docs/specs/076-versioning-strategy.md`, `docs/specs/048-mobile-release-plan.md`, and `docs/specs/067-google-play-release-runbook.md`.
- **Always check for pre-existing builds before building — ledger first, then manual searches.** Search order (per ARCH-028 §"Check for an existing build first"):
  1. **The unified build ledger** (`docs/versioning/build-ledger.md`) → the 3 most recent dev builds are at `.dev-builds/`; prove what one mirrors with `node scripts/verify-dev-build.mjs latest`.
  2. Then `.app`/`.ipa`/`.xcarchive` under `apps/mobile/ios/build`, `apps/mobile/build/devbuild` (dev-build outputs), `~/Desktop`, and Xcode DerivedData/Archives.
  3. Then CoreDevice's app-install cache: `~/Library/Containers/com.apple.CoreDevice.CoreDeviceService/Data/Library/Caches/AppInstallationBinaryDeltas/<bundle-id>/.../Stashed/*.app` — e.g. a verified `ca.zerotohero.go` debug device build from 2026-08-11 was found there after the repo/Desktop check came back empty.
  Before treating a cached build as usable, verify its embedded provisioning profile includes the target device's UDID and that it does not predate native/config changes. Keep relevant archives in the expected locations and update the ledger row/artifact when a build is consumed, so future builds/mirror checks stay accurate.

**⚠️ Always use `python3.10` for Python commands.** The Flask backend and all Python scripts require Python 3.10. Never use bare `python`, `python3`, or a different version. Example: `python3.10 app.py`, `python3.10 -c "..."`, `python3.10 script.py`.

**⚠️ All console.log must identify the app with a bracketed prefix.** Every `console.log` / `console.warn` / `console.error` call must start with one of these prefixes so developers can filter logs by app in a shared console:

| App | Prefix | Example |
|---|---|---|
| Chrome Extension | `[LP Extension]` | `console.log('[LP Extension] Panel created')` |
| Web (Next.js) | `[LP Web]` | `console.log('[LP Web] Video loaded')` |
| Mobile (Expo/RN) | `[LP Mobile]` | `console.log('[LP Mobile] Subtitle fetched')` |
| Admin (Next.js) | `[LP Admin]` | `console.log('[LP Admin] Transactions loaded')` |

This applies to all source files in `apps/chrome-extension/`, `apps/web/`, `apps/mobile/`, and `apps/admin/`. Do not use bare prefixes like `[LanguagePlayer]`, `[LPV]`, or no prefix at all — the bracketed app identifier is mandatory and must come first.

**⚠️ All logging must be gated by an app-wide switch.** Every app must have a single flag that controls whether logging is enabled or disabled, so all logs can be turned off in production or turned on for debugging without modifying individual callsites.

| App | Where |
|---|---|
| Chrome Extension | `src/i18n.js` — `LOG_LEVEL` (0=off, 1=errors, 2=warnings, 3=verbose), injected at build time: `build.mjs` = 3, `build.mjs --store` = 1 (store builds are also minified); override per install with `chrome.storage.local.set({ logLevel: 3 })` or `setLogLevel()` |
| Web (Next.js) | `src/lib/logger.ts` (wraps shared `packages/utils/src/logger.ts`) — `LOG_LEVEL` (0=off, 1=errors, 2=warnings, 3=verbose); set via `NEXT_PUBLIC_LOG_LEVEL` env or `setLogLevel()` at runtime |
| Mobile (Expo/RN) | `lib/logger.ts` (wraps shared `packages/utils/src/logger.ts`) — same `LOG_LEVEL`; set via `EXPO_PUBLIC_LOG_LEVEL` env or `setLogLevel()` at runtime |
| Admin (Next.js) | `src/lib/logger.ts` (wraps shared `packages/utils/src/logger.ts`) — same `LOG_LEVEL`; set via `NEXT_PUBLIC_LOG_LEVEL` |

Use a simple pattern — export `log()`, `logwarn()`, `logerr()` helpers that check the flag internally. Never call `console.log` directly in application code.

**⚠️ Logging defaults to INFO — use `log()`, not `logwarn()`.** `log()` is the verbose/info channel (`LOG_LEVEL=3`) and is the default for *all* application and debugging logs: state changes, request/response values, branch decisions, timings, and instrumentation. `logwarn()` (`LOG_LEVEL=2`) and `logerr()` (`LOG_LEVEL=1`) are reserved for the cases where a **stack trace is genuinely required** — an actual error/caught exception, or a real warning condition you can only diagnose with a backtrace. A debugging trace is **not** a warning, and emitting it on the warning channel pollutes the warning level (and hides it from info-level filters).

**If a log is not info-level, it must be clearly flagged as such.** Any `logwarn()`/`logerr()` call that isn't a true error-with-stacktrace must carry a visible marker explaining why a stack trace is needed — e.g. a trailing comment `// non-info-level: <reason — stack trace needed>` on the call site. Treat an unflagged non-info log as a bug and demote it to `log()`. When you add one, say so in the commit message so reviewers and future readers know it's deliberate, not a mistake.

**⚠️ Never start or stop the Flask server.** The Flask server (`zerotohero-python-server/`) is the user's responsibility to manage — starting, stopping, restarting, and checking its status. If you need the server running for a test or endpoint call, ask the user to start it. If it appears to be down, tell the user rather than trying to restart it yourself. You may query the Flask API endpoints with `curl` or `fetch` to test behavior, but never manage the server process.

**⚠️ Always rebuild the Chrome extension after editing source.** The extension at `apps/chrome-extension/` uses esbuild to bundle `src/content-entry.js` (plus React, shared packages) into `dist/content.js`. After any edit to `apps/chrome-extension/src/`, run:
```bash
node apps/chrome-extension/build.mjs
```
Then go to `chrome://extensions` → refresh Language Player → reload the video page. The build auto-bumps the patch version in `manifest.json`. Note that `content.css`, `popup.html`, `popup.css`, `_locales/`, and `icons/` are NOT bundled — they are loaded directly by the extension runtime, so changes to those files only need a Chrome extension refresh (no build step).

**⚠️ Build vs dev**: `npx turbo build` and `npm run build` both run `rm -rf .next` which kills the dev server. Use `npm run build:check -w apps/web` instead — it builds into an isolated `.next-check/` directory (created and cleaned up automatically).

**⚠️ Always use `npx turbo` from the repo root** — it handles working directories automatically. If you must run a package script directly (e.g., `npx next build`), `cd` into that package's directory first. Running `npx next build apps/web` from the root will fail with misleading CSS/webpack errors because Next.js interprets the path argument as the project root, not a subdirectory.

**⚠️ Typechecking and documentation-verification rules live in
[Debugging & Verification](#debugging--verification)** — including the
`npx tsc` silent-failure warning, the root-tsconfig heap-OOM warning, and
the always-verify-against-current-docs rule.

### Test Credentials

Use these to log in during local development:

| | |
|---|---|
| **Mary** | `tester.mary@zerotohero.ca` |
| **Bob** | `tester.bob@zerotohero.ca` |

The passwords live in the gitignored `.env.e2e` (`E2E_MARY_PASS`,
`E2E_BOB_PASS`), never here: this file is in a public repository, and both
accounts are live and confirmed on production.

### Pricing Tiers

**Free Account:**
- Access 600,000+ videos across 110+ languages
- See collocations, example sentences, verb inflections, and Chinese character decomposition in the dictionary
- See only first 10 lines of interactive transcripts with English translation
- See only 5 examples of words in videos
- Keep up to 3 books and 3 images per language on your shelf (synced across devices)
- 14-day money-back guarantee

**Pro Account:**
- Access 600,000+ videos across 110+ languages
- See collocations, example sentences, verb inflections, and Chinese character decomposition in the dictionary
- See complete interactive transcripts with English translation
- See hundreds of examples of words in videos, or in particular TV shows
- Keep up to 50 books and 50 images per language on your shelf (synced across devices)

**Pricing Plans:**

| Plan | Price |
|---|---|
| Monthly | US$10/mo |
| Annual | US$90/yr (billed annually) |
| Lifetime | US$169 (one-time payment, lifetime access) |

Contact: [jon.long@zerotohero.ca](mailto:jon.long@zerotohero.ca)

> ✅ **Copy and gate agree:** the free word-example limit is **5** (`FREE_SUBS_SEARCH_HITS` in `apps/web/src/components/video/subs-search-results.tsx`, per ADR-0034 D2), and `pricing.free_word_examples` renders "5 per word" in all 18 locales (corrected 2026-10-18). If you ever change the constant, change the CSV key with it.

### Internationalization (i18n)

**Never hardcode English strings in the UI.** Always use the `t()` function from `useT()`:

```tsx
import { useT } from '@/hooks/use-t';
const t = useT();
// ...
<p>{t('msg.loading')}</p>
```

**Translation workflow** — `translations.csv` is the **source of truth**. Never edit locale JSONs directly.

To add a new translatable key:

1. Create a JSON payload file with the key + English text + all 18 locale translations. All locales **must** be present (all-or-nothing — the script rejects partial data). **Use your own multilingual knowledge to supply the translations — do NOT call external translation APIs for this step.**

```json
{
  "key": "msg.my_new_key",
  "en": "English text here",
  "zh-Hans": "...",
  "zh-Hant": "...",
  "ar": "...",
  "de": "...",
  "es": "...",
  "fr": "...",
  "id": "...",
  "it": "...",
  "ja": "...",
  "ko": "...",
  "nl": "...",
  "pl": "...",
  "pt": "...",
  "ru": "...",
  "th": "...",
  "tr": "...",
  "vi": "..."
}
```

Do not create more than one payload one at a time.

2. Add the key to the CSV (the locale order above matches the CSV columns):

```bash
node scripts/add-translation-key.mjs path/to/payload.json
# or via stdin:
echo '{"key":"msg.foo","en":"...",...}' | node scripts/add-translation-key.mjs --stdin
```

Repeat steps 1 and 2 for each new key you want to add.

3. **Regenerate locale JSONs from the CSV:**

```bash
node scripts/sync-translations.mjs csv-to-json
```

> **Dev reload.** The locale JSONs live outside `apps/web`, so the web dev
> bundler does not watch them; `apps/web/src/i18n.ts` reads them from disk in
> development (cached by file mtime), so **reload the page** and new or changed
> keys appear — no web dev-server restart. Metro is different: the locale JSONs
> are part of the mobile JS bundle, so the mobile app needs a Metro restart.
> Production keeps bundled imports.

4. For bulk translation of empty cells, use `batch-translate.mjs` (skips ICU plural strings to avoid syntax corruption):

```bash
node scripts/batch-translate.mjs --locale=fr
```

**ICU MessageFormat** — Strings with `{n, plural, one {...} other {...}}` must preserve ICU keywords (`one`, `other`, `plural`, `#`) exactly. Do NOT translate these keywords. Use `scripts/translate-icu.mjs` as a reference for manual ICU translations.

**Full locale list** (18 locales, CSV column order):
`en`, `zh-Hans`, `zh-Hant`, `ar`, `de`, `es`, `fr`, `id`, `it`, `ja`, `ko`, `nl`, `pl`, `pt`, `ru`, `th`, `tr`, `vi`

This matches `SUPPORTED_L1S` in `packages/shared/src/constants.ts` exactly, in the same order — 18 interface languages, not 31. Verify with a payload before adding a key: `translations.csv` rows are exactly 19 columns (1 key + 18 locales).

Before translating, always check if `translations.csv` already has the same or very similar key that can do the same job. If so, modify your key new key to reuse it instead of creating a new key.

#### Chrome Extension i18n — Special Rules

The Chrome extension uses `chrome.i18n.getMessage()` which has two critical constraints not present in the web/mobile apps:

**⚠️ Rule 1: Message keys MUST NOT contain dots (`.`)**

`chrome.i18n.getMessage('action.close')` silently returns `""` — dots are not allowed in Chrome message keys. The extension uses **flat, dot-free keys** (e.g., `closePanel`, `actions`, `translating`) and a build-time `CSV_LOOKUP` dictionary maps them to CSV keys with dots:

```
Source code:            t('translating')
                           │
_en/locales/en/messages.json:  "translating"  ← flat key, NO dots
                           │
generate-locales.js CSV_LOOKUP:  'translating': 'subtitle.translating'
                           │
translations.csv:        subtitle.translating → "Translating…" (18 locales)
```

**When adding a new string to the extension, you MUST use a flat key name. Never use a dotted CSV key directly in `t()` or `chrome.i18n.getMessage()`.**

**⚠️ Rule 2: Named placeholders (`$word$`) require a `placeholders` definition**

Chrome messages use `$PLACEHOLDER$` syntax. CSV uses `{placeholder}`. The generator auto-converts `{name}` → `$name$`. But any message with a `$name$` placeholder MUST have a `placeholders` config in `en/messages.json`:

```json
{
  "lookingUpWord": {
    "message": "Looking up $word$…",
    "placeholders": {
      "word": { "content": "$1", "example": "你好" }
    }
  }
}
```

Without this, Chrome **rejects the entire extension** at load time: `"Variable $word$ used but not defined"`.

**Adding a new UI string to the extension — workflow:**

1. **Check if CSV already has the string** → Map it via CSV_LOOKUP (no new MANUAL entry needed)
2. **Check if CSV has a close-enough string** → Use CSV_LOOKUP with the closest match (e.g., `actions` → `action.more`)
3. **Extension-specific string?** → Add to `en/messages.json` (flat key) + `MANUAL` object in `generate-locales.js` (all 17 non-English locales)
4. **Can it be a visual indicator?** → Use CSS spinner/icon, eliminate the key entirely

```bash
# After any _locales/ or generate-locales.js change:
node apps/chrome-extension/scripts/generate-locales.js
node apps/chrome-extension/build.mjs
# Then: chrome://extensions → refresh Language Player → reload video page
```

See `docs/arch/019-chrome-extension-architecture.md#i18n--translation-pipeline` for the full pipeline documentation.

### Writing User-Facing Documentation

When writing or editing markdown documentation in `apps/web/content/docs/`, follow these guidelines:

**Tone & Voice**
- **Informal and friendly** — write like you're explaining to a friend, not writing a textbook
- **Second person ("you")** — address the reader directly; never use third person or passive voice
- **Short sentences** — break up long sentences; aim for one idea per sentence
- **Active voice** — "Click any word to see its definition" not "Words can be clicked to view definitions"

**Structure**
- Each doc starts with an `# H1` title (used as the page title and sidebar label)
- Use `## H2` for main sections and `### H3` for subsections (these appear in the "On this page" sidebar)
- Keep paragraphs short (2-4 sentences max)
- Use bullet lists for features and tips; tables for reference data
- Every doc ends with a **Tips** section

**Content Guidelines**
- **Lead with "what" and "why"** — explain what the feature does and why it's useful before diving into how
- **Show don't tell** — describe actual use cases, not abstract capabilities
- **Assume zero prior knowledge** — explain terminology; don't assume the reader knows what "L1/L2" or "tokenization" means
- **Be concise** — cut filler words; every sentence should add value
- **Cross-link** — reference other docs when mentioning related features (e.g., "See [Dictionary](/docs/vocab/dictionary) for details")

**What to Cut**
- **Filler clauses** — drop "— useful for X", "so you can Y", "making it easy to Z". If the feature's value isn't self-evident from what it does, you haven't described it well enough.
- **Implementation details** — don't mention APIs, storage mechanisms, sync intervals, batch sizes, or other internals. Describe what the user sees and does, not how the code works under the hood.
- **Meta advice** — don't justify features with generic learning theory ("builds listening comprehension", "for languages with fast speech"). If a tip doesn't reference a specific button, shortcut, or workflow in the app, it doesn't belong in the docs.
- **"Automatically" + "in the background"** — pick one. If something happens without user action, "automatically" is enough.

**Verify Before Writing**
- **Read the code** — before describing how a feature works, read the actual implementation. Don't guess. Incorrect descriptions (e.g., "overlays subtitles on top" when they're in a separate panel) are worse than no description.
- **Open the page** — verify the doc renders correctly and appears in the sidebar after creating it.

**Example (good):**
> Click any word in the subtitles to see its definition and save it to your vocabulary list.

**Example (avoid):**
> The interactive subtitle feature enables users to select lexical items, which triggers the display of dictionary entries including definitions and audio pronunciation, with the option to persist selections to a personalized vocabulary collection.

#### Using Translation Keys in Docs

Docs support `{$key}` syntax to reference CSV translation keys. When the page renders in a non-English locale, these keys are resolved to the locale's translation.

##### Where to Use Keys

- **UI labels** — button names, tab titles, menu items (e.g., `{$action.search}`, `{$title.dictionary}`, `{$label.show_translation}`)
- **Language names** — always use `{$lang.zh}`, `{$lang.ja}`, etc. (never hardcode "Chinese", "Japanese")
- **Proficiency levels** — `{$level.exam_cefr}`, `{$level.exam_hsk}`, `{$level.exam_jlpt}`

##### Where NOT to Use Keys

- **Doc H1 titles** — if no exact key exists, use plain English. A hybrid like "Popup {$title.dictionary}" produces "Popup 词典" in zh-Hans. Use a single pure key (e.g., `# {$title.explore}`) or plain text (e.g., `# Popup Dictionary`).
- **Common English words** — "video", "watch", "min", "new" are not UI labels. Programmatic replacement can match these by accident — always manually verify.
- **Descriptive phrases** — "See [Dictionary](/docs/vocab/dictionary) for details" does not need a key unless referring to the UI element.

##### Workflow

1. Read the doc and identify UI labels, language names, and level names that have CSV keys
2. Replace them with `{$key}` syntax (case-sensitive — match the CSV English value exactly)
3. Manually verify — check for false positives like `{$action.translation}s` (partial word matches)
4. Regenerate translations:

```bash
nvm use 22 && node scripts/translate-doc.mjs packages/docs/content/<path>.md
```

This resolves `{$key}` and machine-translates the body via the Python `/translate` server (if running), merging into **`packages/docs/i18n/{locale}.json`**. That directory is the only docs-i18n output location — `apps/web/src/data/docs-i18n/` exists but is an **empty directory** and is not a merge target. Docs i18n currently covers **18 locales** (`packages/docs/i18n/*.json`: en, zh-Hans, zh-Hant, ar, de, es, fr, id, it, ja, ko, nl, pl, pt, ru, th, tr, vi) — the same 18 as `SUPPORTED_L1S` and `translations.csv`, not a subset of a larger set. Requires Node ≥ 20 for translation; falls back to key-only resolution on older Node.

Mobile does not read `packages/docs/i18n/` at runtime — `scripts/build-docs-data.cjs` inlines every locale into `packages/shared/src/docs.ts` (a ~2.1 MB generated file) which mobile imports via the `@langplayer/shared` barrel. Web instead reads `packages/docs/i18n/*.json` from disk at request time. Regenerating that blob after editing docs is a separate manual step: the docs scripts have no npm-script wiring.

##### Dynamic Category Titles

Sidebar category names (Media, Reading, Vocab, etc.) are translated via `title.{folderName}` keys. Adding a new doc folder (e.g., `grammar/`) automatically looks up `title.grammar` — just create the CSV key and it works.

### When You Make Changes

- **Docs are public — never include real user data.** `docs/` is tracked in a
  public GitHub repository. Describe support cases, customer records, and
  testimonials with synthetic identifiers (`user@example.com`,
  `student@university.example`, `<uuid>`); never paste a real user's name,
  address, id, or subscription details. Project test accounts
  (`tester.mary@zerotohero.ca`, `tester.bob@zerotohero.ca`) are fine.
- **Run `npm run check:docs` before committing docs.**
  It fails on real addresses, device ids, key formats, and credential rows;
  add a commented allowlist entry for a genuine false positive.
- Update `docs/specs/` if you implement a new feature or change behavior
- Update `ROADMAP.md` if you complete a planned task
- Add ADRs in `docs/adr/` for significant architectural decisions
- **⚠️ The textbook content version controls what saved student work is adopted — read
  [ADR-0057](docs/adr/0057-content-version-gate-compatibility.md) before you touch it.**
  `TBLT_HSK4_CONTENT_VERSION` (`packages/textbooks/src/content/tblt-hsk4/book.ts`) is
  stamped onto every saved response and attempt. Since ADR-0057 rev. 2 a bump does **not** discard
  the device copy's answers — each save also stamps per-blank **signatures**, so only a question
  that actually changed loses its answer (and the task's verdict). The version still decides how
  **pre-signature state** and the **server's `/tasks/state` rows** are read, and it is what
  `packages/textbooks/src/content-version.test.ts` pins.
  - **Adding tasks or lessons: do not bump it.** Nothing is stale, and the signatures already
    handle it.
  - **Changing a blank's id, kind or answer: bump it, and do not add the new version to the old
    one's compatibility group.** The bump is what keeps the server rows of the old revision from
    being adopted for the changed blank.
  - **Bumped by mistake?** Add the pair to `COMPATIBLE_CONTENT_VERSIONS` and keep the
    number — reverting discards whatever was saved under the new one, which is a second wipe.
    Procedure: ADR-0057 § *If it happens again*.
  - `packages/textbooks/src/content-version.test.ts` fails when the number changes without that
    decision being recorded, so a bump cannot be accidental and unnoticed.
- `package-lock.json` must keep cross-platform optional binaries. npm 10 prunes
  non-current-platform native packages (`@parcel/watcher-*`, `@next/swc-*`,
  `@img/sharp-*`, `@turbo/*`, etc.) when the lockfile is regenerated from
  scratch on macOS. If you regenerate it, verify entries like
  `node_modules/@parcel/watcher-linux-x64-glibc`,
  `node_modules/@next/swc-linux-x64-gnu`, and `node_modules/@turbo/linux-64`
  are still present before committing, or Netlify's Linux build will fail.
- Never edit files in `zerotohero-nuxt/`, `language-player-3/`, or `apps/mobile-go-legacy/` — they are reference-only
- Follow [Pre-commit verification](#pre-commit-verification) for every task item. Never push.

### Debugging & Verification

**Core practices:**

- **Never make the user your diagnostic instrument** unless you cannot
  observe or operate it yourself — no access, it needs their credentials, or
  it requires their approval — and even then, ask only for that single step,
  never a procedure, and never ask them to verify something you can verify
  yourself. Anything reachable (device state, saved config, logs, endpoints,
  screenshots) is yours to inspect and fix; the user only confirms the result.
- **Add logging first — confirm from logs, then fix.** Before debugging a
  reported problem, add or enable logging on the code path involved: the
  actual values loaded and received, and every branch taken (including skips,
  no-ops, and fallbacks). Reproduce, confirm the problem from the logs, then
  make the fix and re-check the same logs. Never change code based on a
  hypothesis the logs have not confirmed.
- **Verify what is actually running before debugging behavior.** Is the
  running bundle/build the same as the code on disk? Check bundle/build
  timestamps, reload markers, and cache state. A large share of reported
  bugs are stale bundles, old sessions, or cached state — but prove it, do
  not assume it. Logs only count as evidence if they come from the build the
  user is actually running.
- **Reason from the user's context, not ambient signals.** Screenshots, the
  user's last actions, and the actual screen/app being tested are the
  evidence. Ambient metadata (e.g. an open browser tab) does not tell you
  which environment the user means. When in doubt, the user's description
  wins.
- **If you can't see an attached image, OCR it.** Never guess what a
  screenshot or clipboard image says from partial context. Extract the text
  with OCR (e.g. macOS Vision via a short Swift snippet) and treat the
  extracted text as evidence before answering.
- **Log the actual value, don't guess it.** If you need to know what error
  code, response body, or state arrives, add a log line and observe it.
  One log line beats any number of hypotheses.
- **Log persistently.** Live terminal buffers scroll away and the one line
  you need is gone. When debugging a long-running server or device session,
  tee output to a file (e.g. `/tmp/metro.log`) so history can be grepped
  later.
- **Small steps, verify each.** Change one thing, observe it, move on.
  Fixing several suspected causes at once makes it impossible to know which
  change actually mattered. After a fix, re-check the same logs that
  confirmed the bug before calling it done.

**Logging conventions:** all `console.log` / `console.warn` / `console.error`
calls must start with the app's bracketed prefix (`[LP Extension]`,
`[LP Web]`, `[LP Mobile]`, `[LP Admin]`) so logs can be filtered by app, and all logging
must be gated by the app-wide `LOG_LEVEL` switch. Use the exported `log()`,
`logwarn()`, `logerr()` helpers — never call `console.log` directly in
application code. **Logging is info-level (`log()`) by default** — including
all debugging traces. Reach for `logwarn()`/`logerr()` only when a stack trace
is genuinely required, and flag any non-info-level log with a trailing
`// non-info-level: <reason — stack trace needed>` comment so the deviation is
visible (see [Logging defaults to INFO](#logging-defaults-to-info)). To see
`log()` output, set the level to 3
(`NEXT_PUBLIC_LOG_LEVEL=3`/`EXPO_PUBLIC_LOG_LEVEL=3`, or `setLogLevel(3)`),
and set the browser console filter to Verbose/All. (Detailed prefix/switch
table is in [Commands](#commands).)

**Typechecking:**

- **Never use `npx tsc` in the sandboxed VS Code terminal.** `npx` fails
  silently (exit code 255, no output), making it look like typecheck passed
  when it didn't. Always invoke the local TypeScript binary directly:
  ```bash
  cd apps/mobile && ./node_modules/.bin/tsc --noEmit
  cd apps/web && ./node_modules/.bin/tsc --noEmit
  ```
- **Never run `tsc` against the root `tsconfig.json`.** The root config is a
  shared base config with no `include`; a bare `tsc --noEmit` from the repo
  root tries to typecheck the entire tree (including ~3.4 GB of legacy
  repos) and dies with a heap OOM. Use `npx turbo typecheck` from the root;
  for a single package, `cd` into it and run its local binary.

**Documentation & verification:** never answer from memory alone — check the
official docs for syntax, parameters, return types, UI paths, and OS
behavior (e.g. iOS 26 moved the sandbox-account setting out of
Settings → App Store). If the user is on a newer release or a step feels
off, look it up first. When a response looks wrong, log the actual shape
before changing access paths — one
`console.log(Object.keys(res), JSON.stringify(res).slice(0, 200))` beats
multiple wrong commits.

**Web search before telling the user where to click.** Any instruction that
sends someone through a third-party UI (Google Play Console, App Store
Connect, Netlify, Expo/EAS, a vendor dashboard) must be preceded by a search
for the current path. These consoles rename and regroup pages without notice —
Play Console's 2026 redesign moved *App content* to **Monitor and improve →
Policy and programs** and turned "App integrity" into "Protected with Play", so
a remembered path sends the user hunting through menus for minutes. Prefer the
vendor's own help page, then a recent first-hand report; if only stale sources
exist, say so instead of presenting the path as certain.

Operational guidance lives near the relevant workflows:
[Terminal & Server Start Conventions](#terminal--server-start-conventions)
(Metro escalation) and the [API Client Precautions](#api-client-precautions-for-mobile-porting)
section (response-shape validation rules).

### Terminal & Server Start Conventions

**One server instance only.** Before starting `npx expo start` (or similar commands to start Next.js, Nuxt, or Python servers), check if an instance of the server is already running: `lsof -ti:8081` (and other similar ports, and potential alternate ports, e.g. 8082 for Metro). If the user says "it's running," trust them — don't open another.

**Always check you are in the right directory.** For the Classic Nuxt app, `cd` into zerotohero-nuxt/ before running `npm run dev`. For the mobile app, `cd` into apps/mobile/ before running `npx expo start`. For the Python backend, `cd` into zerotohero-python-server/ before running `python3.10 app.py`.

**Always use Node 22 for the mobile app.** Expo SDK 57 requires Node ≥20.19.4; Node 18 fails with `toReversed is not a function`. Before any Expo command:
```bash
cd apps/mobile && source ~/.nvm/nvm.sh && nvm use 22 && npx expo start --ios
```
The `nvm use 22` is **not optional** — the shell loses nvm context between terminal sessions, and `npx expo start` run from the repo root will pick up the wrong project config.

**Expo Go is SIMULATOR-ONLY for this project (Expo SDK 57 / RN 0.86).** Physical devices (iPad/iPhone) require a development build (`npx expo run:ios --device`) or TestFlight/Ad Hoc. Never suggest Expo Go for physical-device testing — SDK 57 native modules (incl. IAP) are missing from Expo Go, and the bundle id is `ca.zerotohero.go`, not `host.exp.Exponent`. See SPEC-048 § 1.4.

**Never use `--clear` unless proven necessary.** It wipes the bundle cache, forcing a full rebuild of 2000+ modules. Use `r` in the Metro terminal to reload instead.

**Escalation for Metro issues:**
1. Verify the file on disk is correct → press `r` in Metro (~1s), or similar commands for other servers
2. Restart Metro without `--clear`: `npx expo start --ios` (~10s), or similar restarts for other servers
3. `--clear` only as last resort (~minutes)
4. If unclear, check with the user

**For Metro, `npx expo run:ios`** does a full native build (needs CocoaPods). Prefer `npx expo start --ios` for development, which uses Expo Go (**simulator only**). If you must use `run:ios`, the RVM Ruby has an x86_64 nkf gem on ARM Macs — work around it with:
```bash
EXPO_NO_POD_INSTALL=1 npx expo prebuild --platform ios && \
/usr/bin/ruby -S pod install --project-directory=ios && \
npx expo run:ios --no-install

### Mobile Porting Rules

**What "port" means**: Take the Next.js source file, translate EVERY line, EVERY component, EVERY toggle, EVERY control to React Native. Nothing skipped. Nothing simplified. Nothing "deferred." If Next.js has a feature, the mobile app must have it too.

**Porting Checklist (follow in order):**
1. Read the Next.js file completely first
2. Map NEXT component/API → MOBILE equivalent (see table below)
3. Use NativeWind className for styling (same tokens: `bg-background`, `text-foreground`, `border-border`, `bg-card`, etc.)
4. Use `useT()` / `t('key')` for ALL user-facing strings — never hardcode English
5. Use `ICON_MUTED`, `ICON_PRIMARY`, etc. from `@/lib/theme-colors` — never hardcode hex colors
6. Check SettingsContext API before calling — it has `updateDisplay()`, `updatePlayback()`, `updateTokenizedText()`, `updateReview()`, `getL2()`, `updateL2()`, `ensureL2()` — NEVER `set()`
7. Check DictionaryContext API — `doSearch()`, `saveRecent()`, `clearSearch()`, etc.
8. Check hooks (`useSavedWords`, `useLanguage`, `useSettingsContext`, `useDictionaryContext`, `useInflection`, `useStreamingExplanation`, `useDictionary`) for available methods

**Component Mapping Table:**

| Next.js | Mobile |
|---|---|
| `<div className="...">` | `<View className="...">` |
| `<span>`, `<p>`, `<h1>` | `<Text>` |
| `<button>` | `<Pressable>` |
| `<input type="checkbox">` + `<label>` | `<Switch>` |
| `<input type="range">` | Stepper buttons (+/−) with `<Pressable>` |
| `<select>` | Segmented `<Pressable>` row |
| `onClick` | `onPress` |
| `onChange` (text input) | `onChangeText` |
| `e.target.checked` | direct `value` from Switch `onValueChange` |
| `e.target.value` (range) | direct `number` from stepper |
| `cursor-pointer` | Remove (RN handles touches) |
| `hover:`, `focus:`, `active:` | Remove (web-only pseudo-classes) |
| `<TabbedPanel>` | `<TabbedPanel>` (already ported, same API) |
| `<TokenizedText>` | Skip if causes NativeWind interop crash; use plain `<Text>` |
| `useSettingsContext()` | `useSettingsContext()` (same API, different file) |
| `useLanguage()` → `{ l1, l2 }` | `useLanguage()` → `{ l1Lang, l2Lang }` (`.code` equivalent) |
| `useSession()` / `useAuth()` | `useAuth()` (same shape: `user`, `logout`) |
| `fetch(PYTHON_API_URL + ...)` | Same `fetch(PYTHON_API_URL + ...)` |
| `import { Button } from '@/components/ui/button'` | Skip (not ported) |
| `import Link from 'next/link'` | `useRouter()` from `expo-router` |
| `router.push(url)` | `router.push(path as any)` |
| `searchParams.get('key')` | `useLocalSearchParams<{ key: string }>()` |

**GOLDEN RULE**: Port, don't invent. Every time you think "I'll simplify this" or "I'll skip this for now" or "this is too complex for mobile" — STOP. You're wrong. Port it exactly. If something crashes (like NativeWind interop), use inline styles as fallback, but KEEP the feature.

#### API Client Precautions for Mobile Porting

The `@langplayer/api-client` package is shared between web and mobile. Its `apiClient` wrapper **already unwraps Axios `.data`** — every method (`get`, `post`, `put`, `delete`) does `.then(r => r.data)`. See `packages/api-client/src/client.ts` (65 lines, read it once).

**Critical rules when calling `@langplayer/api-client` methods from mobile:**

1. **Never use `as any` on apiClient responses.** The return types are fully typed. `dict.getEntry()` returns `Promise<{ entry: DictionaryEntry }>`, so `res.entry` is type-checked. Using `as any` and accessing `res.data.entry` is a double-unwrap bug that TypeScript would catch if you kept the types.

2. **Read the return type of the method you're calling.** Open the source in `packages/api-client/src/` — it tells you the exact response shape. `apiClient.get<T>(url)` returns `Promise<T>`, not `Promise<AxiosResponse<T>>`.

3. **When a response looks wrong, log the actual shape before changing access paths.** One `console.log(Object.keys(res), JSON.stringify(res).slice(0, 200))` beats multiple wrong commits. Never guess whether it's `res.entry`, `res.data.entry`, or `res.data.data.entry` — log it.

4. **Check if the web app has the same API call pattern.** Search `apps/web/src` for the same hook or apiClient method. If the web app uses it, the response shape is identical — copy the access pattern exactly. If the web app doesn't have an equivalent (e.g., saved-words enrichment is mobile-only), add a comment noting that so future readers don't waste time looking for a web reference.

5. **Validate new API integrations with a throwaway one-liner before building UI around them:**

   ```ts
   // Confirm response shape before wiring up state/UI
   const res = await dict.getEntry('zh', 'cedict', '1');
   console.log('keys:', Object.keys(res)); // → ['entry']
   ```

6. **Use the shared types from `@langplayer/shared`.** `DictionaryEntry`, `LlmGeneratedEntry`, `LemmatizeResponse`, etc. are already imported in most mobile hooks. Annotate variables with these types instead of relying on inference through `as any` casts.
