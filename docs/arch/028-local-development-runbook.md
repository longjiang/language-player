# Local Development Runbook

## Metadata
- **Arch ID**: ARCH-028
- **Feature**: Local development runbook for every app in the monorepo
- **Type**: reference
- **Status**: draft
- **Created**: 2026-08-13
- **Last Updated**: 2026-12-11
- **ROADMAP Phase**: Cross-cutting (all phases)
- **Scope**: Web (active), Admin (active), Mobile (active), Chrome Extension (active), Classic Nuxt (reference), Flask backend
- **See also**:
  - [ARCH-012 — Metro Debugging Process](012-metro-debugging-process.md)
  - [ARCH-019 — Chrome Extension Architecture](019-chrome-extension-architecture.md)
  - [ARCH-001 — Classic App Architecture](001-classic-app-architecture.md)
  - [ARCH-003 — Python Backend Architecture](003-python-backend-architecture.md)
  - [SPEC-048 — Mobile Release Plan](../specs/048-mobile-release-plan.md)
  - [SPEC-064 — iOS Development Build Runbook](../specs/064-ios-development-build-runbook.md)
  - [SPEC-067 — Google Play Release Runbook](../specs/067-google-play-release-runbook.md)
  - [SPEC-060 — Admin Console User Management](../specs/060-admin-console-user-management.md)

---

## Overview

This runbook tells you how to start, verify, and debug every project in the
Language Player monorepo on a local machine. It is the first document to read
when you need to run one of the apps: the exact command, the port it listens
on, what must already be running, and where the logs go.

The repo has six local development targets: three Next.js/Expo apps, one
browser extension with no server, the reference-only Classic Nuxt app, and the
Flask backend that most of the others depend on.

| App | Directory | Local port | Start command (repo root unless noted) |
|---|---|---|---|
| **Web** | `apps/web` | `3000` | `npm run dev -w apps/web` |
| **Admin** | `apps/admin` | `3100` | `npm run dev -w apps/admin` |
| **Mobile (Metro)** | `apps/mobile` | `8081` | `scripts/start-metro.sh` (physical device) · `npx expo start --ios` (simulator) — see [Mobile](#mobile--appsmobile) |
| **Chrome Extension** | `apps/chrome-extension` | — (no server) | `node apps/chrome-extension/build.mjs`, then load unpacked (see [Chrome Extension](#chrome-extension--appschrome-extension)) |
| **Classic (Nuxt)** | `zerotohero-nuxt` | `3001` | `cd zerotohero-nuxt && npm run dev -- --port 3001` |
| **Flask backend** | `zerotohero-python-server` | `5001` | `cd zerotohero-python-server && FLASK_ENV=development python3.10 app.py` |

---

## Shared Rules

### One server instance per port

Before starting anything, check whether it is already running. If the user
says a server is already running, trust them — do not open a second one.

```bash
lsof -ti:3000   # web
lsof -ti:3001   # classic
lsof -ti:3100   # admin
lsof -ti:8081   # metro
lsof -i:5001    # flask (grep for python)
```

**Never use port 5000 for Flask.** On macOS, port 5000 is occupied by
`ControlCenter` (AirPlay Receiver). The backend is configured for **5001**.

### Node 22 everywhere

All apps require Node 22. The shell loses nvm context between terminal
sessions, so load it explicitly before any Node command:

```bash
source ~/.nvm/nvm.sh && nvm use 22
```

Expo SDK 57 fails on Node 18 with `toReversed is not a function`.

### Install once at the root

```bash
npm install   # installs all workspace deps (apps/*, packages/*)
```

### Never run build commands without the user's go-ahead

`npx turbo build`, `npm run build`, `npx next build`, `npx expo run:ios`, and
`npx expo run:android` are all builds: they take 15–20+ minutes, block the
machine, and `turbo build`/`next build` delete `.next` and kill the dev server.
Use the safe alternatives:

```bash
npm run build:check -w apps/web    # isolated .next-check/ build
npx turbo typecheck                 # type-check everything
```

For a single package, `cd` into it and run its local TypeScript binary:

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
cd apps/mobile && ./node_modules/.bin/tsc --noEmit
```

Never run `npx tsc` from the sandboxed terminal (it can fail silently), and
never run bare `tsc` against the root `tsconfig.json` (it type-checks the
entire tree and dies with a heap OOM).

### Log conventions

Every `console.log` / `console.warn` / `console.error` in application code
must start with the app's bracketed prefix and be gated by the app-wide
`LOG_LEVEL` switch:

| App | Prefix | Logging module |
|---|---|---|
| Web | `[LP Web]` | `apps/web/src/lib/logger.ts` (`NEXT_PUBLIC_LOG_LEVEL`) |
| Admin | `[LP Admin]` | `apps/admin/src/lib/logger.ts` (`NEXT_PUBLIC_LOG_LEVEL`) |
| Mobile | `[LP Mobile]` | `apps/mobile/lib/logger.ts` (`EXPO_PUBLIC_LOG_LEVEL`) |
| Chrome Extension | `[LP Extension]` | `apps/chrome-extension/src/i18n.js` (`LOG_LEVEL`) |

Use the exported `log()`, `logwarn()`, `logerr()` helpers — never call
`console.log` directly.

**Logging is info-level (`log()`) by default** for all application and
debugging logs. Use `logwarn()` / `logerr()` only when a stack trace is
genuinely required (a real error/exception, or a warning you can only diagnose
with a backtrace), and flag any non-info-level log with a trailing
`// non-info-level: <reason — stack trace needed>` comment. To see `log()`
output, set the level to 3
(`NEXT_PUBLIC_LOG_LEVEL=3` / `EXPO_PUBLIC_LOG_LEVEL=3`, or `setLogLevel(3)`)
and set the browser console filter to Verbose/All.

---

## Web — `apps/web`

The main user-facing Next.js app (Next.js 16, App Router, Tailwind + shadcn/ui,
next-intl, NextAuth v5). Runs on **port 3000**.

### Environment

Copy the example env file once:

```bash
cp apps/web/.env.local.example apps/web/.env.local
```

Key values:

- `NEXT_PUBLIC_API_URL=http://localhost:5001` — local Flask backend
- `AUTH_URL=http://localhost:3000` — must match the app port for NextAuth
- `AUTH_SECRET` — at least 32 chars, change from the placeholder
- `NEXT_PUBLIC_DIRECTUS_URL` — Directus base URL (auth + CMS)

Always import `PYTHON_API_URL` from `@/lib/api-url`, never `process.env`
directly.

### Start

```bash
npm run dev -w apps/web          # or: npx turbo dev --filter=@langplayer/web
```

The script is `next dev --port 3000`. The app needs Flask running on 5001 for
login, video/channel APIs, and subtitle fetching.

### Verify

- `lsof -ti:3000` returns a PID
- Open http://localhost:3000
- Log in with the test credentials (Mary: `tester.mary@zerotohero.ca`, password
  in `.env.e2e` as `E2E_MARY_PASS`)

### Testing from a phone or tablet on the LAN

Open the dev server from another device at `http://<mac-lan-ip>:3000`
(`ipconfig getifaddr en0` prints the address). Three separate things have to
line up, and each fails with its own error:

| Symptom | Cause | Fix |
|---|---|---|
| `⚠ Blocked cross-origin request to Next.js dev resource /_next/… from "192.168.1.70"` in the dev terminal; the page loads but unstyled/unscripted, and HMR never connects | `next dev` blocks dev-only assets and the HMR socket unless the `Origin` **hostname** is allowed | nothing — `apps/web/next.config.js` derives `allowedDevOrigins` from the machine's current LAN addresses when the config loads. Only needed for an address that is not a local interface (a tunnel, a `.local` name): `ALLOWED_DEV_ORIGINS=dev.example.com npm run dev -w apps/web`. **Restart the dev server** after a network change. |
| API calls fail with a browser CORS error while the page itself loads | Flask's allowlist has no LAN origin — the browser's origin is `http://<mac-lan-ip>:3000`, not `localhost:3000` | nothing when Flask runs with `FLASK_ENV=development`: `app.py` appends `http://<lan-ip>:{3000,3001,3100}` (see `extra_origins()`). **Restart Flask** after a network change. |
| Every API call fails with `ERR_CONNECTION_REFUSED` to `127.0.0.1:5001` (visible in the browser console; the page itself renders, and `curl 127.0.0.1:5001` **on the dev machine** works) | the bundle carries `NEXT_PUBLIC_API_URL=http://127.0.0.1:5001`, which on any *other* device means that device — the page was loaded from the dev machine's LAN address, so the browser is not on the dev machine | nothing: `apps/web/src/lib/api-url.ts` rewrites a **loopback** API URL to the page's own host when the page itself was opened from a local-network host (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`, `169.254.x.x`, `*.local`). Reload the page — no dev-server restart. A non-loopback configuration, or a public page host, is never rewritten, so production cannot reach that branch. Set `NEXT_PUBLIC_API_URL` explicitly to override (it is inlined into the client bundle, so that needs a dev-server restart). |

`AUTH_URL` must also match how the device reaches the app
(`AUTH_URL=http://<mac-lan-ip>:3000`), or NextAuth's redirect/callback breaks
when signing in from that device.

Consequences of the LAN origin being plain **http** (not a secure context):
`navigator.clipboard.read()` is unavailable, so the image reader's Paste button
falls back to its paste-target dialog (SPEC-090) — expected there, not a bug —
and service workers / `crypto.subtle` are unavailable too. Browser
`crypto.randomUUID()` may also be absent. Saved-source open intents (SPEC-153)
must use the same cryptographically secure UUID contract over local LAN HTTP:
prefer the native method when available, otherwise use `crypto.getRandomValues`
with correct UUID version/variant bits, never `Math.random`. Fail closed if
secure randomness is unavailable. This is a local-browser API compatibility
requirement, not an exception to owner-bound authorization, expiry or one-time
intent consumption, and does not alter production HTTPS or native mobile. A
local source click must not fail merely because the secure-context-only UUID
method is absent. The SPEC-153 implementation passed 27 focused web
regressions and full TypeScript locally; post-fix LAN-browser acceptance is
still pending (automated missing-UUID fixtures are not a live LAN click).

Both allowlists are dev-only and cannot leak into production:
`allowedDevOrigins` is read by `next dev` alone (a production build never serves
dev resources), and Flask's LAN origins are added only when
`FLASK_ENV=development`, the same switch that binds `0.0.0.0` and enables the
debugger. The production Flask allowlist in `ALLOWED_ORIGINS` is matched as
**exact strings** (no wildcards, no suffix matching), so `languageplayer.io`
cannot be spoofed by `languageplayer.io.example.com`.

### Logs

Next.js prints to the terminal running the dev server. App logs use the
`[LP Web]` prefix and are gated by `NEXT_PUBLIC_LOG_LEVEL`
(0=off, 1=errors, 2=warnings, 3=verbose). Logging is info-level (`log()`)
by default, so to see `log()` output set `NEXT_PUBLIC_LOG_LEVEL=3` (or
`setLogLevel(3)` in the console) and set the console filter to Verbose/All.

### Stop / restart

Stop with Ctrl+C in the dev terminal. Restart the same command. `npm run
build` or `npx turbo build` deletes `.next` and will kill a running dev
server — use `npm run build:check -w apps/web` instead.

---

## Admin — `apps/admin`

Internal admin console (Next.js 16) for user search and plan/subscription
management (SPEC-060). Only admin accounts can sign in — NextAuth v5 calls the
Flask `/auth/login` endpoint and rejects non-admin users. Runs on **port
3100**.

### Environment

```bash
cp apps/admin/.env.local.example apps/admin/.env.local
```

Key values:

- `NEXT_PUBLIC_API_URL=http://127.0.0.1:5001` — local Flask backend
- `AUTH_URL=http://localhost:3100` — must match the app port
- `AUTH_SECRET` — at least 32 chars
- `NEXT_PUBLIC_LOG_LEVEL=3` — optional, enables verbose logs

Flask CORS already allows `http://localhost:3100` and `http://127.0.0.1:3100`.

### Start

```bash
npm run dev -w apps/admin
```

The script is `next dev --port 3100`. Requires Flask on 5001.

### Verify

- `lsof -ti:3100` returns a PID
- Open http://localhost:3100
- Sign in with an admin account; non-admins get rejected at login
- You stay signed in to web on :3000 and admin on :3100 at the same time
  (see "Session cookies" below)

### Session cookies

Cookies are scoped by host, not port, so `localhost:3000` and
`localhost:3100` share one cookie jar. Web and admin both use Auth.js, whose
default session cookie is `authjs.session-token`; with the defaults, signing
into one app overwrote the other's cookie and silently signed it out (the
admin log showed `JWTSessionError: no matching decryption secret`).

Admin now sets its own `lp-admin.session-token`, `lp-admin.csrf-token`, and
`lp-admin.callback-url` cookies (`apps/admin/src/auth.ts`), so the two apps can
be signed in simultaneously. Web keeps the `authjs.*` defaults. If you change
the cookie config, **restart the admin dev server** — HMR does not reload the
Auth.js module and the terminal keeps serving the old cookie names until then.

If you signed into admin before this change, your browser still has an
admin-issued `authjs.session-token`. Web's proxy only checks that the cookie
exists, so it treats it as a web session and bounces `/login` back into the
app. Visit http://localhost:3000/logout once (or clear localhost cookies) to
remove it.

### Logs

Same conventions as web: `[LP Admin]` prefix,
`apps/admin/src/lib/logger.ts`, gated by `NEXT_PUBLIC_LOG_LEVEL`. Verbose
user-action logs use the `[LP Admin] action=<name> <details>` format.

---

## Mobile — `apps/mobile`

Expo SDK 57 / React Native 0.86 app (Expo Router, NativeWind). There is no
single "dev server" — Metro runs on **port 8081** and serves the JS bundle to
the app. There are two local workflows:

1. **Metro + Expo Go in the iOS Simulator** — fastest, no native build
2. **Metro + development build on a physical device** — native binary on iOS
   and Android

> ⚠️ **Status note (2026-08-29, machine-specific): this machine has no iOS
> Simulator runtimes installed.** On a machine that does have one, Workflow 1
> (Metro + Expo Go in the simulator, started with `npx expo start --ios`) still
> works — Expo Go is simulator-only for this project, never for a physical
> device. Physical-device debug builds (`node scripts/dev-build.mjs
> ios-device|android`) and TestFlight/store builds are the paths used here
> because no simulator is available.

### Prerequisites for both

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22   # mandatory — Expo SDK 57 needs Node >= 20.19.4
```

Check Metro isn't already running: `lsof -ti:8081`. Only one Metro instance
may run at a time.

The mobile API URL resolution is in `apps/mobile/lib/api-url.ts`:

| Target | API URL |
|---|---|
| iOS Simulator (dev) | `http://localhost:5001` (default) |
| Android emulator (dev) | `http://10.0.2.2:5001` (default) |
| Physical device (dev) | `http://<mac-lan-ip>:5001` — set `EXPO_PUBLIC_API_URL` |
| Release builds | `https://pythonvps.zerotohero.ca` (never localhost) |

`EXPO_PUBLIC_API_URL` is inlined by Metro at bundle time — changing it after
the bundle is built requires a reload or restart, not just hot reload.

### Workflow 1 — Metro + Expo Go (iOS Simulator)

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22
npx expo start --ios
```

`--ios` opens the iOS Simulator and launches Expo Go, which connects to Metro
and loads the bundle.

**Expo Go is simulator-only for this project.** SDK 57 native modules
(including IAP) are missing from Expo Go, and the bundle id is
`ca.zerotohero.go`, not `host.exp.Exponent`. Never suggest Expo Go for a
physical device.

Verify: the Metro terminal shows `iOS Bundled … node_modules/expo-router/entry.js
(N modules)` and `lsof -ti:8081` returns a PID.

### Workflow 2 — Metro + development build (physical device, iOS and Android)

The development build is a native binary with all SDK 57 modules. It still
needs Metro running to load its JS bundle. This workflow is for **physical
devices only** — for the iOS Simulator use Workflow 1 (Expo Go).

> **Routine path — don't build if you don't have to.** When a dev build is
> already retained in `.dev-builds/`, don't build: run
> `node scripts/install-dev-build.mjs --device <udid>` — see
> [Install a retained dev build onto the device](#install-a-retained-dev-build-onto-the-device-lan-change-proof).
> That section installs and launches the existing artifact using the Mac's
> *current* LAN IP, so it keeps working when the network changes — the build
> steps below are only needed when no retained build suits.

#### Any Wi-Fi network — the travel checklist

A retained dev build is **not tied to a network**: the only network-dependent
inputs are `ip.txt` (baked at build time), the device's persisted
`RCT_jsLocation`, and `EXPO_PUBLIC_API_URL` (which Metro derives when it
starts). The installer overrides the first two at launch, so travelling never
requires a rebuild. On each new network:

```bash
# 1. Metro, with the host and API URL derived for this network
scripts/start-metro.sh

# 2. Install + launch the retained build (overrides the baked ip.txt)
node scripts/install-dev-build.mjs --device <ipad-udid>
```

If Metro is already running from the previous network, stop it first: it keeps
the host and the inlined `EXPO_PUBLIC_API_URL` it started with, so step 1 would
otherwise refuse to start a second instance — and the app would load with a
dead API URL.

Then, once per network, make **home-screen launches** work too: with the app
running, shake → dev menu → **Configure Bundler** → `<mac-lan-ip>:8081`.

The installer's closing line — `✓ Device connected to Metro from <ip>` — is the
end-to-end proof: the bundle loaded and the API URL Metro inlined is reachable.
If it reports *"No device reached Metro"*, the Wi-Fi is isolating the two
devices; see
[Networking conditions](#networking-conditions--how-the-metro-host-is-chosen).

**Why the last step is separate:** `-RCT_jsLocation` is a launch argument, and
iOS honours it for that one launch. Once the app has been backgrounded long
enough for iOS to terminate it, the next tap on the icon cold-launches with only
the persisted `RCT_jsLocation` / `ip.txt` — and a value from the old network
shows the "No script URL provided … (null)" redbox. That is exactly what "it
worked, then stopped after a while" looks like. Details and the programmatic
escape hatch:
[The persisted Metro host and cold launches](#the-persisted-metro-host-and-cold-launches).

Rebuild (`node scripts/dev-build.mjs ios-device`) only when native code or
config changed — a rebuild does not make a build network-proof, because
`ip.txt` is baked in and goes stale the same way.

#### Check for an existing build first

A dev build may already exist on this machine — don't rebuild if a usable one
is found. Check in this order:

1. **The unified build ledger** (authoritative since 2026-08-16, SPEC-076
   § 4.8): `docs/versioning/build-ledger.md` lists every tracked dev build
   (and store upload), one row per commit, with artifact name and SHA-256.
   The **3 most recent dev builds** (current + 2 previous) are recoverable
   at the repo-local, gitignored `.dev-builds/` (e.g.
   `lp-dev-3-ios-device-88135bde47af.zip`).
   Prove what a build mirrors with:
   `node scripts/verify-dev-build.mjs latest` (re-hashes the artifact,
   checks `ip.txt` on device builds, confirms the commit exists in git).
   An `active` row does not prove the file is still on disk — dev 52's zip
   was missing while older builds remained (2026-12-11), which the re-hash
   catches before you plan an install. Only build via `scripts/dev-build.mjs`
   when none of the retained builds suits (or when native code changed since
   the last one).
2. Then fall back to the older searches: `.app`/`.ipa`/`.xcarchive` under
   `apps/mobile/ios/build`, `apps/mobile/build/devbuild` (dev-build outputs),
   `tmp/release/` (release artifacts — usually gone, they are deleted after a
   successful upload per ARCH-029), and Xcode DerivedData/Archives.
3. Then check CoreDevice's app-install cache:
   `~/Library/Containers/com.apple.CoreDevice.CoreDeviceService/Data/Library/Caches/AppInstallationBinaryDeltas/<bundle-id>/.../Stashed/*.app`
   — e.g. a verified `ca.zerotohero.go` debug device build from 2026-08-11 was
   found there after the repo/tmp check came back empty.

**Sideload a cached build (step by step, verified 2026-08-14):**

1. List connected devices — `devicectl` talks to CoreDeviceService, so run
   these outside a restricted sandbox:
   `xcrun devicectl list devices`
2. Get each device's **hardware UDID**: the `Identifier` printed by
   `devicectl` is a CoreDevice UUID (e.g. `<devicectl-uuid>`), which is **not** the
   UDID stored in provisioning profiles. Use:
   `xcrun devicectl list devices --json-output /tmp/devices.json`
   and read `hardwareProperties.udid` (e.g. `<ipad-udid>`).
3. Find cached builds:
   `find ~/Library/Containers/com.apple.CoreDevice.CoreDeviceService/Data/Library/Caches/AppInstallationBinaryDeltas/<bundle-id> -name '*.app' -type d`
4. Check the build's version/date (`Info.plist`) and its provisioning
   profile:
   `security cms -D -i App.app/embedded.mobileprovision > /tmp/profile.plist`
   then inspect `ProvisionedDevices` (hardware UDIDs) and `ExpirationDate`.
   `security` also fails inside a restricted sandbox.
5. Install **only if the target device's hardware UDID is in the profile**:
   `xcrun devicectl device install app --device <udid|identifier> /path/to/App.app`
   — prefer the hardware UDID; see
   [Install a retained dev build onto the device](#install-a-retained-dev-build-onto-the-device-lan-change-proof)

**Worked example (2026-08-14):** the cached 3.0.0 build was provisioned for 6
devices, including the iPad Air 11-inch M4 (`<ipad-udid>`) and
the iPhone 15 Pro Max (`<iphone-udid>`). It was installed to the
iPad with:
`xcrun devicectl device install app --device <ipad-devicectl-id> .../Stashed/LanguagePlayer.app`

**Caveats when reusing a cached build:**
- It can be stale — the 2026-08-11 cache is **3.0.0**, not the current 3.1.2.
- Debug builds have **no embedded JS bundle**; they load it from Metro. Metro
  must be running and `EXPO_PUBLIC_API_URL` must point at the Mac's LAN IP
  (never `127.0.0.1`) or the app cannot reach the Flask backend from the
  device. (For builds made by `dev-build.mjs`, `ip.txt` is baked in and the
  app finds Metro at `http://<mac-lan-ip>:8081` **automatically — but only for
  the IP that was current at build time**. If the LAN changed since the build,
  the app opens to a redbox instead; see
  [Install a retained dev build onto the device](#install-a-retained-dev-build-onto-the-device-lan-change-proof).)
- Installing a dev build replaces any installed app with the same bundle ID
  (TestFlight/App Store included) — they cannot coexist on one device.

Only run the build commands below if no usable build exists.

#### Start Metro

For a **physical device**, use the tracked launcher. It derives the host from
the interface that can actually reach the device, exports a matching
`EXPO_PUBLIC_API_URL`, proves the prerequisites before starting, and records the
session for the installer:

```bash
scripts/start-metro.sh                        # auto-detect host + API URL
scripts/start-metro.sh --check                # preflight only, starts nothing
scripts/start-metro.sh --device <udid>        # also prints the install command
scripts/start-metro.sh --host bridge100       # force an interface name or IP
scripts/start-metro.sh --tunnel --api-url https://<flask-tunnel>
```

For the **simulator** (Expo Go), the manual recipe still applies:

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22
ulimit -n 65536 && npx expo start --ios   # ulimit avoids EMFILE watcher crashes
```

Start Metro before building/installing so the app can connect as soon as it
opens. The script refuses to start a second instance when `8081` is taken, and
warns — never starts — when Flask is not answering on `5001`, because Flask is
user-managed.

#### Networking conditions — how the Metro host is chosen

The device must reach Metro at *some* address, and the right address changes
with the network. `ipconfig getifaddr en0` is the wrong answer in two common
cases: when the Mac is tethered to an iPhone (the route lives on another
interface) and when Internet Sharing is on (the device is on a `bridge*`
interface while `en0` still holds the venue Wi-Fi address).

`scripts/network-lib.mjs` is the single source of truth for this; the launcher,
the installer and `dev-build.mjs` all call it. It ranks candidates as:

1. **The device's last-seen address**, when the device is on a local subnet —
   the only candidate *known* to work. It is remembered in the session record
   (below) and observed live from Metro's open sockets.
2. **A `bridge*` interface** — macOS Internet Sharing, a link created for the
   device on purpose.
3. **The default-route interface** — venue Wi-Fi, or a tethered iPhone.
4. Any other routable physical interface; link-local (`169.254.x.x`) last.

Override the choice with `--host <ip|iface>`, and inspect it with:

```bash
node scripts/network-lib.mjs pick                # the choice, and why
node scripts/network-lib.mjs candidates          # every candidate interface
node scripts/network-lib.mjs device-local <ip>   # is the device on my subnet?
```

**The isolating-network case — the one thing no detection can fix.** Public,
hotel and guest Wi-Fi commonly isolate clients from one another (AP isolation),
so the device has no route to the Mac at *any* address. The symptom is an app
that opens to the redbox "No script URL provided … unsanitizedScriptURLString =
(null)" while Metro is running happily. `install-dev-build.mjs` detects this
after launching and says so (see below). Workable links, most preferred first:

| Condition | What carries the traffic | What to do |
|---|---|---|
| Home/office Wi-Fi, no isolation | the LAN | nothing — auto-detected |
| Venue Wi-Fi, the Mac's address changed | the LAN | nothing — the host is derived at run time, never baked in |
| Mac tethered to an iPhone (USB or Wi-Fi) | the tethered interface | nothing — it is the default route |
| macOS Internet Sharing | the Mac's own `bridge*` link | nothing — bridges are preferred |
| **Public Wi-Fi with client isolation** | nothing on the LAN | put **both** devices on your iPhone's Personal Hotspot, then re-run `scripts/start-metro.sh`; or tunnel (below) |
| Device asleep / CoreDevice tunnel down | — | wake and unlock; `error 4000` is a transport failure, not a signing one. USB-C gives the most reliable tunnel, and it is what the `usbmuxd` tools (`idevicescreenshot`, `idevicesyslog`) need — they saw nothing over a Wi-Fi-only `localNetwork` tunnel in this setup |

**Tunnel mode** (`--tunnel`) serves Metro through ngrok, so the device needs
internet access rather than a shared network. It requires `@expo/ngrok` (Expo
offers to install it on first run), and the app is pointed at the tunnel with
`-RCT_jsLocation <tunnel-host>:443 -RCT_packager_scheme https`. React Native
honours that scheme key (`RCTBundleURLProvider.mm`, `packagerScheme`), which is
the only way an https bundle URL is expressible at all. Two caveats:

- **Tunnel Metro only tunnels Metro.** The app still calls Flask for its data,
  so that URL has to be reachable too: tunnel Flask separately and pass
  `--api-url https://<flask-tunnel>`. Otherwise the app loads and every API
  call fails.
- Device reachability **cannot be verified** in tunnel mode — the tunnel agent
  dials Metro over loopback, so the device is indistinguishable from any other
  local client. Confirm on the device itself.

**The session record.** `start-metro.sh` writes
`.dev-builds/metro-runtime.json` (gitignored) describing the Metro it started:
`host`, `port` (what the device dials), `localPort` (what Metro listens on —
`8081` even when the device dials `443`), `scheme`, `mode`, `apiUrl`, the
recording `pid`, and the device's last-seen address. The installer trusts it
**only while it is fresh** — recording process still alive *and* the port still
listening — so a record left behind by a killed session can never point the app
at a dead host.

#### Prepare a new iOS device — Developer Mode

A device can be paired, trusted and plugged in and still refuse everything.
`xcrun devicectl list devices` lists it as `available (paired)`, but installing a
build fails, and the reason is buried:

```
system: Installing cryptex com.apple.MobileAsset.DDI is disallowed
        because developer mode is not enabled.
```

(`xcrun devicectl device info apps` says the same thing as "the developer disk
image could not be mounted", error 12052.)

**The toggle is not there yet.** Developer Mode is hidden until the device has
been prepared for development. Apple's documentation: "Developer Mode only
appears in Settings **if you initiate pairing or if you previously paired the
device to a Mac**"; and Apple DTS, on exactly this symptom, adds that you "need
to connect the device to Xcode first so that Xcode can prepare the device for
development, including making Developer Mode available". A freshly restored or
newly updated device has nothing to tap, so "open Settings and turn it on"
fails before it starts.

**Prepare it from the Mac.** Xcode 27 calls this **Device Hub** — the old
Devices window is gone. Either command below makes Xcode prepare the device;
the build-system one is enough and needs no GUI:

```bash
# the device must be unlocked and trusted first
xcrun devicectl list devices

cd apps/mobile/ios
xcodebuild -showdestinations -project LanguagePlayer3.xcodeproj -scheme LanguagePlayer3 | grep -i ipad

# or, for the GUI route, then select the device in the sidebar:
open -a /Applications/Xcode.app/Contents/Applications/DeviceHub.app
```

**Then on the device:** Settings → **Privacy & Security → Security → Developer
Mode** → on → **Restart** → after it boots, unlock it, tap **Turn On** on the
confirmation alert and enter the passcode.

**Verify from the Mac** before trying to install anything:

```bash
xcrun devicectl device info details --device <udid> --json-output - | grep -i developerMode
#   "developerModeStatus" : "enabled"

xcrun devicectl device info ddiServices --device <udid>
#   • contentIsCompatible: true
```

Once enabled, `devicectl list devices` reports `connected` instead of
`available (paired)`, and installs proceed. Full walkthrough:
[SPEC-064 § 2.3](../specs/064-ios-development-build-runbook.md#23-developer-mode-ipad--required).

> The install-a-development-build-first route that some guides give (tap the app
> icon, accept the alert) **cannot** bootstrap this: installing needs the
> developer disk image, and the disk image needs Developer Mode. Use Xcode.

Developer Mode is per device and survives reboots. It is a **different** prompt
from the fingerprint one that UI automation needs on every session — see
[Drive the device from the Mac](#drive-the-device-from-the-mac).

#### iOS (iPhone/iPad)

Requires: device connected and unlocked, Developer Mode enabled, and the
device UDID registered in the `ca.zerotohero.go` development provisioning
profile (see [SPEC-064 — iOS Development Build Runbook](../specs/064-ios-development-build-runbook.md)).

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22
ipconfig getifaddr en0   # Mac LAN IP, e.g. 192.168.1.130
EXPO_PUBLIC_API_URL=http://<mac-lan-ip>:5001 npx expo run:ios --device
```

Then open the app on the device — it connects to Metro over the LAN and loads
the bundle.

**Tracked alternative (recommended, SPEC-076 § 4.8):** build the same Debug
app, record it in the dev ledger, and retain the 3-build window in one step:

```bash
node scripts/dev-build.mjs ios-device     # Debug build, ledger row, .dev-builds/
node scripts/verify-dev-build.mjs latest  # prove which commit it mirrors
```

`dev-build.mjs` refuses a dirty git tree (a build must mirror a commit "for
sure"), requires Metro already running (`scripts/start-metro.sh` above), and
bakes `ip.txt` so the device finds Metro at `http://<mac-lan-ip>:8081` — the
build-time address, which the installer replaces at launch when the network
changes. To show the exact commit in the About dialog, start Metro with
`EXPO_PUBLIC_GIT_SHA=$(git rev-parse HEAD) scripts/start-metro.sh` (the script
passes the environment through).

#### Adding a native module — run `pod install` first

`dev-build.mjs` runs `xcodebuild` against the workspace as it is; it does **not**
install pods. So adding a dependency with native code (ADR-0047 added
`react-native-keyboard-controller`) needs CocoaPods to link it before the build,
or the JS import fails at runtime with a missing-native-module error even though
the package is installed:

Use a Ruby **2.7 or newer**. The system Ruby (2.6.10) and the RVM 2.6.3 gem set are
too old: CocoaPods 1.17 calls `Array#filter_map` inside Expo's autolinking scripts
and dies with `undefined method 'filter_map'`, and the RVM binaries are x86_64 under
Rosetta (`pod install` warns and can mix architectures into the ffi extension). This
machine builds pods with Homebrew Ruby and a workspace-local gem home:

```bash
brew install ruby
cd apps/mobile
export GEM_HOME=/Users/longjiang/Projects/language-player/tmp/gems
export GEM_PATH=$GEM_HOME
export PATH=$GEM_HOME/bin:/opt/homebrew/opt/ruby/bin:$PATH
gem install cocoapods --no-document
pod install --project-directory=ios
```

`npx expo prebuild --platform ios` **deletes and regenerates `ios/`** (it prints
"Clearing ios"), so pods must be reinstalled after any prebuild — including one run
just to apply a new config plugin. Android needs no pods, but a dev APK build needs
the SDK and JDK 17; on this machine `ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`
and `JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home`, with
`platform-tools`, `platforms;android-36`, `build-tools;36.0.0`, `ndk;27.1.12297006`
and `cmake;3.22.1` installed via `sdkmanager`, plus `android/local.properties`
pointing at the SDK root.

Then build as usual. Android needs no equivalent step (Gradle autolinking picks
the module up), and a tree that does not yet contain native changes needs
nothing at all — this is only for the commit that introduces or removes one.

#### …and re-check the prebuilt flavors after `pod install`

`pod install` also re-installs two **prebuilt** binaries that must match the
build's flavor. Both mechanisms decide by comparing a `Debug`/`Release` marker
file against the build configuration, and both can be left saying "already
correct" while the wrong binary is installed. Since a Debug app build compiles
every pod with `RN_DEBUG_STRING_CONVERTIBLE=1` (from `REACT_NATIVE_DEBUG`), a
Release-flavored prebuilt is ABI-incompatible with it in two different ways —
and the two failures look nothing alike, which is what makes this expensive:

| Prebuilt | What `pod install` leaves behind | How it fails |
|---|---|---|
| React core (`Pods/React-Core-prebuilt`) | Installs the **Release** `React.xcframework` and deletes `.last_build_configuration`; RN's `replace-rncore-version.js` then assumes "no marker + Debug ⇒ already debug" and skips | **Link failure**: `ld: symbol(s) not found for architecture arm64` for `facebook::react::Props::getDebugProps()`, `typeinfo for facebook::react::BaseViewProps`, `Sealable::ensureUnsealed()` — all Debug-only C++ symbols |
| Expo precompiled modules (`Pods/<Pod>/artifacts`) | Writes the marker as `debug` but leaves the **Release** xcframework in place; Expo's switch phase exits early when marker == configuration, so it never swaps | **Launch crash**: the app links fine and then `EXC_BAD_ACCESS` (SIGSEGV) in `facebook::react::Props::Props()` called from `expo::ExpoViewProps` in the precompiled `ExpoModulesCore` — an ABI mismatch, not a bug in the app's code |

Force both to redo the swap by making the markers disagree with the build
configuration, then rebuild:

```bash
cd apps/mobile/ios/Pods
echo "Release" > React-Core-prebuilt/.last_build_configuration        # RN core → Debug tarball
for f in */artifacts/.last_build_configuration; do echo "release" > "$f"; done   # Expo → debug tarball
```

Each build phase then extracts the flavor it needs
(`ReactNativeCore-artifacts/reactnative-core-<version>-debug.tar.gz`, and
`<Pod>/artifacts/<Product>-debug.tar.gz` — both are copied in at install time, no
network needed) and rewrites its marker.

**Verify the built app, don't trust the build:** both sides must report Debug.
A `0` on the Expo line means the Release-ABI module is embedded and the app will
crash on launch.

```bash
APP=apps/mobile/build/devbuild/Build/Products/Debug-iphoneos/LanguagePlayer3.app
nm -gU "$APP/Frameworks/React.framework/React" | grep -c getDebugPropsDescription                    # expect 11
nm -u  "$APP/Frameworks/ExpoModulesCore.framework/ExpoModulesCore" | grep -c getDebugPropsDescription # expect 1
```

Note this is a side effect of *running* `pod install`, not of the dependency that
prompted it, and it survives until something forces the swap — a Release build
(or `EXPO_PRECOMPILED_FLAVOR=release`) flips the markers back, and the next Debug
build is then fine.

#### `pod install` can silently drop the prebuilt React core (app dies at launch)

`rncore.rb` and `rndependencies.rb` choose prebuilt-vs-source with a **live
`curl` to Maven Central that must return exactly `200`**. A redirect, a timeout
or a blocked host makes `pod install` print

```text
[ReactNativeCore] No prebuilt artifacts found, reverting to building from source.
[ReactNativeCore] Building from source: true
```

…and continue *successfully*. React is then a **static** core while Expo's
`EXPO_USE_PRECOMPILED_MODULES` frameworks stay **dynamic** and still link
`@rpath/React.framework`. The app installs, launches, and dies before any JS
runs:

```text
dyld: Library not loaded: @rpath/React.framework/React
  Referenced from: …/LanguagePlayer3.app/Frameworks/ExpoVideo.framework/ExpoVideo
App terminated due to signal 6.
```

Because nothing ever reaches Metro, `install-dev-build.mjs` reports *"No device
reached Metro … the device has no route"* — misleading here; the network is
fine. Get the real reason from the app's own console:

```bash
xcrun devicectl device process launch --device <udid> --terminate-existing --console \
  ca.zerotohero.go -- -RCT_jsLocation <lan-ip>:8081
```

**Always read the two `Building from source:` lines** in the `pod install`
output (both must be `false`), and confirm the staged artifact contains
`Frameworks/React.framework` **before** installing it (`unzip -l <zip> | grep -c
'Frameworks/React.framework'`) — a build without it is broken no matter what
else succeeded.

The check is flaky from some networks (the same core URL answered `200` and then
`301` minutes apart). The deterministic fix needs no network at all: serve the
already-cached tarballs as a local Maven mirror and point RN at it with
`ENTERPRISE_REPOSITORY` (honoured by exactly those two files):

```bash
V=0.86.0                       # react-native version
M=/tmp/maven-mirror/com/facebook/react/react-native-artifacts/$V
mkdir -p "$M"
P=apps/mobile/ios/Pods
ln "$P/ReactNativeCore-artifacts/reactnative-core-$V-debug.tar.gz"               "$M/react-native-artifacts-$V-reactnative-core-debug.tar.gz"
ln "$P/ReactNativeCore-artifacts/reactnative-core-$V-release.tar.gz"             "$M/react-native-artifacts-$V-reactnative-core-release.tar.gz"
ln "$P/ReactNativeDependencies-artifacts/reactnative-dependencies-$V-debug.tar.gz"   "$M/react-native-artifacts-$V-reactnative-dependencies-debug.tar.gz"
ln "$P/ReactNativeDependencies-artifacts/reactnative-dependencies-$V-release.tar.gz" "$M/react-native-artifacts-$V-reactnative-dependencies-release.tar.gz"
(cd /tmp/maven-mirror && python3.10 -m http.server 8099 --bind 127.0.0.1 &)
cd apps/mobile/ios && ENTERPRISE_REPOSITORY=http://127.0.0.1:8099 pod install
```

Both pods then log `Building from source: false`, and the pods reuse the cached
tarballs (`Tarball … already exists in Pods. Skipping download.`). Re-check the
flavors afterwards as described above — the run that fixes the prebuilt path can
also leave an Expo artifact in the Release flavor with a `debug` marker.

#### Install a retained dev build onto the device (LAN-change-proof)

This is the routine path: the artifact already exists in `.dev-builds/`, so
there is nothing to build. Every command below derives the current LAN IP at
run time, so the procedure keeps working after the network changes — which is
exactly what breaks the "just open the app" flow.

**One command does steps 1–4 for you:**

```bash
node scripts/install-dev-build.mjs --device <ipad-udid>
```

It picks the newest retained artifact, verifies it against the ledger,
resolves the device, derives the current LAN IP, refuses to launch when Metro
isn't reachable, warns when `apps/mobile/.env` points at a stale API host,
installs, and launches with the `-RCT_jsLocation` override — retrying once if
the CoreDevice tunnel drops. `--dry-run` prints the plan without touching the
device, `--no-launch` installs only, and `--device` is required whenever more
than one iOS device is reachable (the script lists the candidates by UDID when
you omit it). The steps below are the same procedure by hand — read them to
understand or debug what the script does.

**Which host it launches against.** The installer prefers the session recorded
by `scripts/start-metro.sh` (`.dev-builds/metro-runtime.json`) while that record
is fresh, and otherwise detects the host itself, biased by the device's
last-seen address. The recorded session wins because it is the only source that
knows whether Metro is on the LAN or behind a tunnel, and on which port. Force
it with `--metro-host <ip>` or `--metro-scheme <http|https>`.

**It then verifies the device actually connected.** After launching, it waits up
to 60 s (`--verify-timeout <s>`) for a non-loopback peer on the Metro port — the
dev client holds sockets open for HMR, so a peer means the bundle loaded. If
none appears, the device has no route to this host and the redbox is on screen;
the script says so and lists the ways out instead of reporting a clean install.
In tunnel mode the check is skipped, for the reason given in
[Networking conditions](#networking-conditions--how-the-metro-host-is-chosen).

**The values that go stale when the LAN changes**

| Value | Set when | Stale symptom | Fix without a rebuild |
|---|---|---|---|
| Metro host for the device (`ip.txt` inside the `.app`) | build time — `react-native-xcode.sh` runs `ipconfig getifaddr en0` | redbox **"No script URL provided … unsanitizedScriptURLString = (null)"** | `-RCT_jsLocation <lan-ip>:8081` launch argument (step 4), or dev menu → Configure Bundler |
| Persisted Metro host (`RCT_jsLocation` in the app's preferences) | dev menu → Configure Bundler | the same redbox on a **cold launch**, even right after a successful installer run | update it — dev menu, or [the cfprefsd procedure](#the-persisted-metro-host-and-cold-launches) |
| Backend URL (`EXPO_PUBLIC_API_URL`) | Metro start — inlined into the bundle at serve time | JS loads, but every Flask call fails | restart Metro with the current IP (step 2) |

Android's equivalent of `ip.txt` is the `debug_http_host` preference; the same
"the host is stored, not derived" problem applies (see the Android section).

**1. Find the device's hardware UDID**

```bash
xcrun devicectl list devices --json-output /tmp/devices.json
python3.10 -c "import json;[print(d['deviceProperties']['name'], d['hardwareProperties']['udid']) for d in json.load(open('/tmp/devices.json'))['result']['devices']]"
```

Address devices by **hardware UDID**: it is stable across re-pairing and
network changes, unlike the CoreDevice UUID that `list devices` prints as
`Identifier` (and that UUID is *not* the UDID stored in provisioning
profiles). Known devices:

| Device | Hardware UDID |
|---|---|
| iPad Air 11-inch M4 | `<ipad-udid>` |
| iPhone 15 Pro Max | `<iphone-udid>` |

The real UDIDs are device identifiers and are deliberately not committed.
Read them with
`xcrun devicectl list devices --json-output /tmp/devices.json`
(`hardwareProperties.udid`, per step 2 above).
Android devices are listed under
[Known Android devices](#known-android-devices).

**2. Start Metro with the current IP** (check `lsof -ti:8081` first — one
instance only)

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22
export EXPO_PUBLIC_API_URL=http://$(ipconfig getifaddr en0):5001
ulimit -n 65536 && npx expo start
```

The exported value wins over `apps/mobile/.env` — Expo never overwrites a key
that is already defined in the shell environment — so you don't have to edit
`.env` when the LAN changes. `EXPO_PUBLIC_*` is inlined at **serve** time:
after changing it, restart Metro rather than just reloading the app.

**3. Unzip the newest retained dev build**

```bash
node scripts/verify-dev-build.mjs latest        # prove which commit it mirrors
unzip -q "$(ls -t .dev-builds/lp-dev-*.zip | head -1)" -d /tmp/lp-dev
```

Check which Metro host the build was made with, before installing:

```bash
unzip -p "$(ls -t .dev-builds/lp-dev-*.zip | head -1)" 'LanguagePlayer3.app/ip.txt'
ipconfig getifaddr en0                          # compare with the current LAN IP
```

If both match, the app will find Metro on launch and you can skip the
`-RCT_jsLocation` override in step 4. If they differ (the usual case after any
network change), keep step 4 as written.

**4. Install and launch, pointed at the current Metro**

```bash
LAN_IP=$(ipconfig getifaddr en0)
UDID=<ipad-udid>        # iPad Air M4

xcrun devicectl device install app --device $UDID /tmp/lp-dev/LanguagePlayer3.app

xcrun devicectl device process launch --device $UDID --terminate-existing \
  ca.zerotohero.go -- -RCT_jsLocation "$LAN_IP:8081"
```

⚠️ The `--` is required. Without it `devicectl` parses `-RCT_jsLocation` as one
of its own flags and fails with `Missing value for '-t <seconds>'`.

Why this beats a rebuild: `RCTBundleURLProvider` resolves the packager host as
`jsLocation` first — the `NSUserDefaults` key `RCT_jsLocation`, which is stored
in the highest-priority *argument* domain when passed on the command line —
and only then falls back to the `ip.txt` baked into the bundle
(`node_modules/react-native/React/Base/RCTBundleURLProvider.mm`,
`packagerServerHostPort`). So the launch argument overrides a stale `ip.txt`
with no rebuild. (`jsLocation` is honored only while the packager is actually
reachable, which is why step 2 comes first.)

**5. Make it stick.** With the app running, shake → dev menu →
**Configure Bundler** → `<lan-ip>:8081`. That persists `RCT_jsLocation`, so
ordinary launches from the home screen work from then on — including after iOS
terminates the app in the background, when the launch argument is gone. This
matters: a successful installer launch says nothing about the *next* cold
launch. Until the LAN changes again, at which point this section takes a minute
to redo — see
[The persisted Metro host and cold launches](#the-persisted-metro-host-and-cold-launches).

#### The persisted Metro host and cold launches

`RCTBundleURLProvider` resolves the packager in two steps
(`packagerServerHostPort` in
`node_modules/react-native/React/Base/RCTBundleURLProvider.mm`):

1. the `RCT_jsLocation` `NSUserDefaults` key — the installer sets it **for one
   launch** through the argument domain (`-RCT_jsLocation host:port`);
2. `ip.txt`, baked into the app at build time.

Both are reachability-checked (`isPackagerRunning`); an unreachable value is
discarded. That is why a **stopped Metro produces the same redbox** even when
the settings are right — start Metro before launching the app.

The dev menu persists the host properly: shake → **Configure Bundler** →
`<lan-ip>:8081`. It lives in the app's
`Library/Preferences/ca.zerotohero.go.plist`; inspect it with:

```bash
xcrun devicectl device copy from --device <udid> \
  --domain-type appDataContainer --domain-identifier ca.zerotohero.go \
  --source Library/Preferences/ca.zerotohero.go.plist --destination /tmp/lp-prefs.plist
plutil -p /tmp/lp-prefs.plist | grep RCT_jsLocation
```

**A direct plist edit does not stick on its own.** `cfprefsd` caches the
domain: writing the file with `devicectl device copy to` reads back correctly,
but the app keeps using the cached value and the daemon rewrites the old value
over the file later (observed 2026-10-18: `192.168.1.67:8081` written and read
back, then `192.168.0.104:8081` again after launch). To force an external write,
stop the app, restart the preference daemons, write, then launch:

```bash
UDID=<ipad-udid>
HOST=<mac-lan-ip>:8081
# pids from: xcrun devicectl device info processes --device "$UDID" --json-output /tmp/p.json
xcrun devicectl device process terminate --device "$UDID" --pid <app-pid>
xcrun devicectl device process terminate --device "$UDID" --pid <cfprefsd-pid-1>
xcrun devicectl device process terminate --device "$UDID" --pid <cfprefsd-pid-2>

xcrun devicectl device copy from --device "$UDID" \
  --domain-type appDataContainer --domain-identifier ca.zerotohero.go \
  --source Library/Preferences/ca.zerotohero.go.plist --destination /tmp/lp-prefs.plist
/usr/libexec/PlistBuddy -c "Set :RCT_jsLocation $HOST" /tmp/lp-prefs.plist
xcrun devicectl device copy to --device "$UDID" \
  --domain-type appDataContainer --domain-identifier ca.zerotohero.go \
  --source /tmp/lp-prefs.plist --destination Library/Preferences/ca.zerotohero.go.plist

xcrun devicectl device process launch --device "$UDID" ca.zerotohero.go
lsof -nP -iTCP:8081 | grep ESTABLISHED   # the device's IP appears when it connected
```

Treat that as the automation/emergency route; **Configure Bundler is the
supported one** (no daemon restart). Either way the value is per-network — redo
it after the next LAN change.

**Troubleshooting**

- **Redbox "No script URL provided … unsanitizedScriptURLString = (null)"** —
  RN found no usable packager host. In order of likelihood: (1) the build's
  `ip.txt` points at an IP this Mac no longer has; (2) the **persisted**
  `RCT_jsLocation` points at an old network — this is what a cold launch uses,
  even right after the installer launched the app successfully; (3) Metro is
  not reachable, in which case even a correct host is discarded. Fix with
  step 4, and for (2) update the persisted value (see
  [The persisted Metro host and cold launches](#the-persisted-metro-host-and-cold-launches)).
  **Shake will not open the dev menu in this state** — `RCTDevMenu`'s
  `showOnShake` only presents the menu when the window hierarchy already
  contains an `RCTView` (`React/CoreModules/RCTDevMenu.mm:234-248`), which
  requires a rendered bundle. So with no bundle there is no way in from the
  UI; the launch argument is the fix, not the menu.
- **It worked, then redboxed "after a while"** — the app was terminated in the
  background (jetsam) and the next launch had no `-RCT_jsLocation` argument, so
  it fell back to the stale persisted host. Relaunch through
  `install-dev-build.mjs`, then persist the current host (dev menu → Configure
  Bundler) so the next cold launch works.
- **A direct plist edit seems to work but the app still uses the old host** —
  `cfprefsd` served its cache and rewrote the file. Restart the preference
  daemons before writing (procedure above), or just use Configure Bundler.
- **Installer reports "No device reached Metro"** — the device has no route to
  the Metro host, usually AP isolation on public/guest Wi-Fi. Metro itself is
  fine; the link is not. See
  [Networking conditions](#networking-conditions--how-the-metro-host-is-chosen).
- **Never edit `ip.txt` inside the `.app`** — it is covered by the code
  signature (`_CodeSignature/CodeResources`), so the install is rejected.
- **`A connection to this device could not be established`
  (`CoreDeviceError error 4000`)**, especially right after the device has been
  idle — the CoreDevice tunnel was down; this is a transport failure, not a
  signing or build problem. Wake and unlock the device and re-run the command;
  probing with `xcrun devicectl device info details --device <udid>` usually
  brings the tunnel up on its own. In `list devices --json-output`, a device
  showing `transportType: localNetwork` with `tunnelState: disconnected` is
  reached over Wi-Fi — a USB-C cable gives a far more reliable wired tunnel.
- **`devicectl` and `security cms -D` fail inside a restricted sandbox** —
  they talk to CoreDeviceService; run them from a normal terminal.

#### Android (physical device)

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22
ipconfig getifaddr en0   # Mac LAN IP, e.g. 192.168.1.130
EXPO_PUBLIC_API_URL=http://<mac-lan-ip>:5001 npx expo run:android
```

Then open the app on the device — it connects to Metro over the LAN and loads
the bundle.

> ⚠️ `npx expo run:ios` / `npx expo run:android` are native builds (15–20+
> minutes, run CocoaPods/Gradle). Never run them without the user's go-ahead.
> See [SPEC-064 — iOS Development Build Runbook](../specs/064-ios-development-build-runbook.md)
> for the full physical-device procedure.

#### Known Android devices

| Device | Model | Android | ABI | Install notes |
|---|---|---|---|---|
| Xiaomi REDMI Pad 2 | `25040RP0AC` (codename `taiko`, HyperOS `V816`) | 16 (SDK 36) | arm64-v8a | Needs “USB 安装” (Install via USB) on, and the on-tablet confirmation dialog accepted on every `adb install` — see below. First installed 2026-12-09 with dev 48. |

Hardware serials are deliberately not committed (this document is public); read
a connected device's serial with `adb devices -l`.

#### First install over USB on a Xiaomi/HyperOS device

`adb install` fails immediately with

```text
Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]
```

even though USB debugging is on. Two device-side settings are involved:

1. **Developer options → USB 安装 (“Install via USB”) must be on.** While it is
   off, every adb install is rejected, however the APK is pushed.
2. **Accept the confirmation dialog on the tablet.** Each install then shows
   “USB 安装提示 … 正在通过USB安装此应用，是否继续?” with a nine-second
   countdown on the *Reject* button; ignoring it cancels the install and returns
   the same error. Tap **继续安装 (“Continue install”)**.

Both can be driven from the Mac: `adb shell input tap <x> <y>` works with
`USB调试（安全设置）` (USB debugging security settings) **off** — that toggle is
needed to change permissions and simulate clicks *inside apps*, not for the
system Settings switch or the install dialog. Screenshot to find the
coordinates, then tap the centre of the switch / button:

```bash
adb exec-out screencap -p > /tmp/tablet.png
adb shell input tap <x> <y>
```

Verified on the REDMI Pad 2, 2026-12-09: dev 48 installed this way, then loaded
its bundle and probed the API
(`[LP Mobile] [connectivity] API probe {"online": true, "status": 200}`).

#### Point an Android device at the current Metro host

A Debug build loads JS from Metro, and it reads the dev-server host from
`debug_http_host` (a stale value is the usual “Unable to load script” cause).
Two equivalent ways:

- **Dev menu** → *Settings → Debug server host & port for device* →
  `<mac-lan-ip>:8081`, or
- **write the preference directly.** The build is debuggable, so `run-as` works.
  Read the file first — it is the app's whole React Native preferences map:

  ```bash
  adb shell run-as ca.zerotohero.go cat shared_prefs/ca.zerotohero.go_preferences.xml
  LAN_IP=$(node -p "require('./.dev-builds/metro-runtime.json').host")   # or ipconfig getifaddr en0
  printf '%s' "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\" ?><map><string name=\"debug_http_host\">${LAN_IP}:8081</string></map>" > /tmp/lp-prefs.xml
  adb push /tmp/lp-prefs.xml /data/local/tmp/lp-prefs.xml
  adb shell run-as ca.zerotohero.go cp /data/local/tmp/lp-prefs.xml shared_prefs/ca.zerotohero.go_preferences.xml
  adb shell am force-stop ca.zerotohero.go   # the value is read at process start
  ```

While the cable is attached, `adb reverse tcp:8081 tcp:8081` is the
no-preference alternative (the debug default is `localhost:8081`). The stored
LAN host is what keeps working after unplugging, on the same Wi-Fi.

Verified 2026-12-09 on the REDMI Pad 2: with the USB reverse removed, a cold
launch fetched the bundle over Wi-Fi and the API probe answered `200`.

#### Android over Wi-Fi (no cable) — wireless debugging

adb works over TCP/IP, so a physical Android device does **not** need to stay
tethered. Verified 2026-08-15 on a Pixel 5a (barbet).

**Where adb lives (per machine — not on PATH by default):**

- **MacBook Air M2**:
  `/opt/homebrew/share/android-commandlinetools/platform-tools/adb`
  (Homebrew `android-commandlinetools`, platform-tools 37.0.1). The
  authoritative pointer is `apps/mobile/android/local.properties`
  (`sdk.dir=...`), which the Android/Gradle tooling writes.
- On any other machine, locate it the same way: read `sdk.dir` from
  `apps/mobile/android/local.properties` and append `/platform-tools/adb`
  (fallback: `mdfind -name adb`). Then optionally make plain `adb` work:
  ```bash
  export ANDROID_HOME=<sdk.dir-value>
  export PATH="$ANDROID_HOME/platform-tools:$PATH"
  ```

**One-time pairing (Android 11+):**

1. Phone: **Settings → Developer options → Wireless debugging** → on.
2. Tap **Pair device with pairing code** and read the `IP:port` + 6-digit code.
3. Mac: `adb pair <phone-ip>:<port> <code>` → then `adb connect <phone-ip>:<port>`
   (on modern adb the device also auto-connects via mDNS).
4. Confirm: `adb devices -l` shows the device (e.g.
   `adb-19271JEG502854-8QMiDF._adb-tls-connect._tcp device`).

**The dev-server host setting (the usual "Unable to load script" culprit):**

- The debug app loads its JS bundle from a host saved in shared preferences
  (`ca.zerotohero.go_preferences.xml`, key `debug_http_host`). It is **not**
  set by installing the APK.
- Format matters: the React Native dev menu wants **host:port only**
  (`192.168.1.130:8081`) under **Settings → Debug server host & port for
  device**. The `exp://192.168.1.130:8081` format is only for an Expo
  "Enter URL manually" menu (expo-dev-client builds).
- **A plain reload does NOT re-read the setting.** After changing it (or after
  a fresh install), the app must be cold-restarted:
  `adb shell am force-stop ca.zerotohero.go && adb shell am start -n ca.zerotohero.go/.MainActivity`
- Quick sanity check from the phone browser:
  `http://<mac-lan-ip>:8081/status` must show `packager-status:running`.
- Do **not** test Metro with `/index.bundle` — that is the RN-CLI path and 404s
  on this Expo Router project. The app requests the manifest's launchAsset URL
  (`http://<mac-lan-ip>:8081/apps/mobile/node_modules/expo-router/entry.bundle?...`).

**Metro must always be started from `apps/mobile`** (never the repo root) —
starting from the root serves a broken bundle and causes the same
"Unable to load script" failure:

```bash
cd apps/mobile
source ~/.nvm/nvm.sh && nvm use 22
ulimit -n 65536 && npx expo start
```

When in doubt, the fix sequence is: (1) confirm `/status` from the phone
browser, (2) cold-restart the app via adb, (3) read `adb logcat` for the real
bundle error instead of guessing.

#### Drive the device from the Mac

Installing and launching is only half of "test it on the device". Operating it —
screenshot, accessibility tree, tap, type — is asymmetric between the platforms,
and the iOS side is the one that needs an extra component. The choice of that
component is [ADR-0062](../adr/0062-driving-physical-ios-devices.md).

| | Android | iOS |
|---|---|---|
| Screenshot | `adb exec-out screencap -p > /tmp/x.png` | Appium `GET /screenshot` |
| Tap | `adb shell input tap <x> <y>` | Appium `POST /element/{id}/click`, or a W3C pointer action at a point |
| Type | `adb shell input text <text>` | Appium `POST /element/{id}/value` |
| Read the UI | `adb shell uiautomator dump` | Appium `GET /source` (XCUITest accessibility tree) |
| Logs | `adb logcat` | Metro terminal; the device console is not exposed through adb |
| Relaunch with the Metro host | `adb shell am force-stop` + `am start` | `lp-device.mjs relaunch` |
| Extra component | none — adb is enough | **Appium + WebDriverAgent** |

**Android** works with the primitives already shown above
([first install](#first-install-over-usb-on-a-xiaomihyperos-device),
[Metro host](#point-an-android-device-at-the-current-metro-host)): screenshot to
find a coordinate, then `input tap`. `adb` is not on `PATH` by default; its
location is in [Android over Wi-Fi](#android-over-wi-fi-no-cable--wireless-debugging).

##### iPad 10 quick start

Use the [tracked Appium CLI](../../apps/mobile/e2e-device/README.md) first.
This path was verified on the physical iPad 10 over Wi-Fi on 2026-12-12.
It keeps UI actions in Appium as required by [ADR-0062](../adr/0062-driving-physical-ios-devices.md).

1. From the repo root, run `xcrun devicectl list devices`. Match the connected
   **iPad 10** by name and model. Copy its hardware UDID, even when another
   iPad is connected. Check that the installed development build and running
   Metro session serve the intended change. Follow the build consent rules
   in AGENTS.md before any build, including a first wired WDA build.
2. Check `curl -fsS http://127.0.0.1:4723/status`. Reuse a healthy local
   Appium server. If absent, use setup step 3 below in a separate terminal.
   Check for the existing installation in `/tmp/lp-ios-driver` before installing.
   If the sandbox blocks device services or localhost, request the necessary
   access and retry before diagnosing a device failure.
3. Ask the user to keep the iPad unlocked and approve the automation prompt
   when it appears. Replace the placeholder and keep the same state path
   across commands, including when running in separate shells.

   ```bash
   D=apps/mobile/e2e-device/lp-device.mjs
   RUN=$(mktemp -d)
   export LP_DEVICE_STATE="$RUN/session.json"
   LP_DEVICE_LOG=3 node "$D" session --udid '<hardware-udid>'
   node "$D" tree "$RUN/tree.xml"
   node "$D" shot "$RUN/screen.png"
   ```

4. Inspect the tree or screenshot for Language Player and the expected screen
   before tapping. Prefer `tap <testID>`. Recheck the UI after each action.
   If Metro is missing from the launch arguments, follow the redbox recovery
   below. Restore temporary settings and test data.
5. Always run `node "$D" quit` after a successful session, even if a test
   fails. Stop only an Appium server you started for this task. Leave shared
   services and installed apps intact.

**If Appium reports an unknown UDID or missing tunnel registry**, check
whether Xcode sees the device. On Wi-Fi, use the current helper's `session`
command. It supplies `appium:webDriverAgentUrl` via CoreDevice automatically.
A raw Appium discovery failure alone does not establish that the iPad is
unavailable. Do not hardcode an old tunnel address, switch to direct WDA
commands, or rebuild to resolve discovery. For a helper failure, check the
runner log and transport-specific troubleshooting in step 4 below. If a Wi-Fi
session dies on its first command with `Code=41 "Not authorized for performing
UI testing actions"`, a runner left by an unfinished earlier session is still on
the device — see step 4 below and terminate it.

##### Physical iOS setup and troubleshooting

1. **Check the device is paired and in Developer Mode** — and that its
   **Settings → Developer → Enable UI Automation** toggle is on. That toggle is
   a *separate* prerequisite from Developer Mode: without it every session dies
   with `Not authorized for performing UI testing actions`. With it on, the
   device still asks for Touch ID / passcode once per session (step 4).
   `xcrun devicectl list devices` must show it as `connected`, and the app must
   already be installed (an iOS dev build — never Expo Go).

   **Trusted is not necessarily paired.** Accepting **Trust** on the device can
   leave `devicectl` showing `available` while `device info details` still has
   `tunnelState: disconnected` and `device info apps` fails with “The device must
   be paired before it can be connected” (error 2). With the device unlocked,
   finish the pairing from the Mac:

   ```bash
   xcrun devicectl manage pair --device <CoreDevice Identifier>
   ```

   In the 2026-12-15 iPad 10 run this completed without another device prompt,
   printed `available (paired)`, and the tunnel connected. An unpaired or
   disconnected device also makes an Appium session fail as
   `Unknown device or simulator UDID`; fix the pairing/tunnel before suspecting
   the UDID.

   **`device info apps` can be empty for a working install.** On the same iPad
   10 / iPadOS 27.2.1 run, `xcrun devicectl device info apps` printed
   `Apps installed:` with no rows while `Language Player 3` was installed and
   running (`device info processes` showed `LanguagePlayer3.app`). Do not
   conclude the app is missing from an empty apps list; use the running process,
   the app's screen, or a successful Appium session instead.

2. **Install the tooling outside the workspace** — it is not a project
   dependency:

   ```bash
   mkdir -p /tmp/lp-ios-driver && cd /tmp/lp-ios-driver
   npm init -y && npm i appium@latest
   APPIUM_HOME=/tmp/lp-ios-driver/.appium ./node_modules/.bin/appium driver install xcuitest
   ```

3. **Start the server from a shell that has the real `$HOME`.** Appium writes
   `~/.cache/appium`, and `xcodebuild` reads the developer account, provisioning
   profiles and keychain from `~/Library`. A redirected or sandboxed `HOME`
   produces `error: No Accounts`, a profile that "doesn't include the currently
   selected device", and `CoreDevice was unable to create bookmark data` — all
   three at once, for this one reason.

   ```bash
   cd /tmp/lp-ios-driver
   APPIUM_HOME=/tmp/lp-ios-driver/.appium ./node_modules/.bin/appium server --address 127.0.0.1 --port 4723 --log /tmp/appium.log
   ```

4. **Use the quick start for session creation.** The following wired
   capabilities are for reference when diagnosing standard discovery:

   ```
   platformName                  iOS
   appium:automationName         XCUITest
   appium:udid                   <device udid>
   appium:bundleId               ca.zerotohero.go
   appium:xcodeOrgId             9CS9PCBX32
   appium:xcodeSigningId         Apple Development
   appium:updatedWDABundleId     ca.zerotohero.wda.runner
   appium:derivedDataPath        /tmp/lp-ios-driver/DerivedData
   appium:noReset                true
   appium:allowProvisioningDeviceRegistration  true
   ```

   **Wi-Fi via CoreDevice (macOS, ADR-0062).** With the local Appium server
   running, use the same CLI for either transport. Use the hardware UDID.

   ```bash
   node apps/mobile/e2e-device/lp-device.mjs session --udid <udid>
   node apps/mobile/e2e-device/lp-device.mjs tree
   node apps/mobile/e2e-device/lp-device.mjs quit
   ```

   For `localNetwork`, the CLI verifies the UDID with `devicectl device info
   details` and discovers the current tunnel address each session. It reads
   the newest matching device runner's `USE_PORT` from the WebDriverAgent
   DerivedData test plan. Set `LP_DEVICE_WDA_PORT` to select a specific cached
   port. The port printed by WDA is useful even when its LAN address is
   unreachable. Pass the tunnel URL as `http://[<IPv6>]:<port>` to Appium via
   `appium:webDriverAgentUrl`. The CLI handles this automatically.

   If WDA is down, the CLI starts the cached test without building and waits
   up to 90 seconds for readiness. Unlock the device and approve automation.
   Missing runner? Check the signed device runner and port in DerivedData.
   Missing tunnel? Reconnect in Xcode and retry. Use `LP_DEVICE_LOG=3` for
   the runner log path. The CLI activates the existing app via Appium.
   Run `quit` when finished. It stops only the runner this session started.
   Use distinct `LP_DEVICE_STATE` paths for simultaneous devices.

   **Standard Appium discovery (wired).** Obtain build consent before a
   session that needs to build WDA.

   The first session builds, signs, installs and launches WDA (~66 s with a warm
   DerivedData, minutes when cold). `noReset` attaches to the dev build already
   on the device rather than reinstalling it.

   **A second device needs its own WDA port.** Appium keeps a WDA instance and
   reuses it whenever the port matches, so a session for device B can attach to
   the WDA that device A's finished session left on `8100` —
   `Will reuse previously cached WDA instance at 'http://127.0.0.1:8100/'` in
   the log — and then fails with `XCTDaemonErrorDomain Code=41 "Not authorized
   for performing UI testing actions"`. That error looks like a missing device
   authorization and is not one; the iPad 10 hit it twice on 2026-12-11 while
   the Air M4's WDA was still cached. Pin the port:

   ```bash
   LP_DEVICE_WDA_PORT=8101 node apps/mobile/e2e-device/lp-device.mjs session --udid <udid>
   ```

   The first session on a new port rebuilds and relaunches WDA on that device,
   which is what makes the port a distinct instance. Restarting the Appium
   server clears the cache too, but loses the warm connection for every device.

   **A runner left over from an unfinished session blocks the next one.** The
   same `Code=41` also happens with a *single* device, and then the port pin
   above does not help. A session that ended without `quit` — an agent run that
   was killed, a closed terminal, a laptop that slept — leaves its
   `WebDriverAgentRunner-Runner.app` alive on the device. That instance keeps
   answering `/status`, so the helper reuses it instead of launching a fresh one,
   and its automation authorization has since lapsed. The Appium log shows reuse
   rather than a launch: `appium:webDriverAgentUrl` pointing at the CoreDevice
   tunnel plus `WDA session startup took 24ms`, where a real launch takes
   seconds. Terminate the device-side runner; the next `session` then launches a
   fresh WDA from the cached test:

   ```bash
   xcrun devicectl device info processes --device <udid> | grep WebDriverAgentRunner
   xcrun devicectl device process terminate --device <udid> --pid <pid>
   node apps/mobile/e2e-device/lp-device.mjs session --udid <udid>
   ```

   Verified on the iPad 10 over Wi-Fi on 2026-12-12: a runner left by a
   2026-12-11 session still answered `/status` with `"ready": true` and failed
   the session's first `activateApp` with `Code=41`; after terminating it, a
   fresh session created normally and `activateApp` succeeded. The durable fix
   is procedural — always run `quit`, including when a harness stops an agent
   mid-task.

   **Approve the fingerprint prompt.** Every session makes the device ask for
   Touch ID / Face ID to enable UI automation, and approving it is what actually
   starts the session. It is one prompt per session, not per command. If it is
   not approved in time the session fails with `Timed out while enabling
   automation mode`, and an idle session whose device slept later reports
   `Not authorized for performing UI testing actions` — wake the device and
   start a new session in both cases.

   **If the app lands on a redbox, relaunch it.** Appium launches the app under
   test itself when the session starts, and that launch carries no arguments — so
   a Debug build, which takes its Metro host from `-RCT_jsLocation` at launch,
   comes up on `No script URL provided … unsanitizedScriptURLString = (null)`.
   The session is healthy; only the app's launch was wrong:

   ```bash
   node apps/mobile/e2e-device/lp-device.mjs relaunch   # uses .dev-builds/metro-runtime.json
   ```

   That relaunches with the recorded Metro host, and `tree` then shows the real
   UI. It is the iOS counterpart of the `adb shell am start` step on Android.

   **A launch without a redbox can still be stale JS.** Appium may open the
   already-installed app with a bundle from before the change; the new screen or
   link then simply does not appear. After a JS-only change, check for the new
   element, and if it is missing run `relaunch` and wait for Metro to finish
   bundling before debugging the code. On 2026-12-15 the new Design Workbench
   About link was absent until this relaunch against the recorded Metro host.

5. **Address elements by `testID`.** React Native forwards `testID` to
   `accessibilityIdentifier`, and XCUITest reports it as the element `name`, so
   the ids SPEC-023 already defines are the selector vocabulary here too —
   `level-filter-3`, `video-card-first`, `search-input`, `header-search-button`.

The signed WDA runner stays installed for reuse. End the session with `quit`.

**What not to reach for:** `idb` / `idb_companion` (the companion here is a
2022 build and drops iOS 27 devices), Maestro (simulator-only — see
[`apps/mobile/e2e/README.md`](../../apps/mobile/e2e/README.md)), and the
Xcode 27 MCP bridge (`xcrun mcpbridge` exposes no tools unless Xcode has a
workspace open). The full comparison is in
[ADR-0062](../adr/0062-driving-physical-ios-devices.md).

### Verify

- Metro: `lsof -ti:8081`, bundle line in the terminal
- Flask reachable from the target: iOS Simulator `curl http://localhost:5001`,
  Android emulator `http://10.0.2.2:5001`, physical device
  `curl http://<mac-lan-ip>:5001`
- Android device → Metro over Wi-Fi: phone browser
  `http://<mac-lan-ip>:8081/status` returns `packager-status:running`

### Logs

- Metro terminal shows all `console.log/warn/error` from the app (`[LP Mobile]`
  prefix, gated by `EXPO_PUBLIC_LOG_LEVEL`)
- If you don't own the Metro terminal, structured JSON logs are written to
  `apps/mobile/.expo/dev/logs/start.log`
- Native crashes can be viewed with `idb log` (iOS Simulator)
- **Native `print()` output (Swift/Kotlin) NEVER reaches Metro** — it goes to
  the app process's stdout. Capture it on a physical device by relaunching
  the app with the console attached (streams until the app exits; run it in
  its own terminal or a background job):

  ```bash
  xcrun devicectl device process launch --console --terminate-existing \
    --device <ipad-devicectl-id> ca.zerotohero.go
  ```

  This is how the ruby-text module's `attach-ruby`/`rebuild` prints are
  inspected. ⚠️ Keep such diagnostics read-only: forcing
  `textView.layoutManager` layout from a debug print broke
  `CTRubyAnnotation` painting on iPadOS 26.6 (see
  [ARCH-030 — Native Ruby Text Rendering](030-ruby-text-native-rendering.md)).

### Reload / restart

- **Fast reload**: press `r` in the Metro terminal (~1 s). Does NOT re-evaluate
  module-level constants (e.g. API URLs).
- **Full restart**: kill Metro, `rm -rf apps/mobile/.expo`, restart WITHOUT
  `--clear`. Needed for module-level constant changes, new dependencies,
  NativeWind/Tailwind config changes, and metro.config.js changes.
- Never use `--clear` unless proven necessary — it forces a full rebuild of
  2000+ modules.

See [ARCH-012 — Metro Debugging Process](012-metro-debugging-process.md) for
the full troubleshooting guide.

---

## Chrome Extension — `apps/chrome-extension`

The Chrome extension has no dev server and no port. The workflow is: build →
load unpacked → refresh → reload the video page.

### Build

```bash
node apps/chrome-extension/build.mjs
```

Run from the repo root. The build:

1. Generates `dist/lang-names.json` from `translations.csv`
2. Bundles `src/content-entry.js` → `dist/content.js` with esbuild
3. Bundles `src/popup-options.js` → `dist/popup-options.js`
4. Bundles `src/popup.js` → `dist/popup.js`
5. Copies `src/content.css` and `src/netflix-main-world.js` into `dist/`
6. Auto-bumps the patch version in `manifest.json`

### Load unpacked

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select `apps/chrome-extension/`

The manifest points at `dist/content.js` and `dist/content.css`, so a rebuild
is required after any source change before refreshing.

### After editing source

```bash
node apps/chrome-extension/build.mjs
```

Then: `chrome://extensions` → click **Refresh** on Language Player → reload the
video page.

### After editing locales

```bash
node apps/chrome-extension/scripts/generate-locales.js
node apps/chrome-extension/build.mjs
```

Then refresh the extension at `chrome://extensions` and reload the video page.
Extension message keys must be flat (no dots) and named placeholders need a
`placeholders` definition — see the i18n rules in
[ARCH-019 — Chrome Extension Architecture](019-chrome-extension-architecture.md).

### Verify

- `dist/content.js` exists and its banner shows a fresh version
- `chrome://extensions` shows the extension enabled (no load errors)
- On a supported site (YouTube, Netflix, Prime Video, Disney+, Hulu, Max) the
  transcript panel appears and console logs use `[LP Extension]`

---

## Classic Nuxt — `zerotohero-nuxt`

The legacy full-featured web app (Nuxt 2 / Vue 2). **Reference only — do not
edit its files.** Runs on **port 3001**.

### Environment

`zerotohero-nuxt/.env` (gitignored) supplies local overrides. For local dev:

```bash
PYTHON_SERVER=http://127.0.0.1:5001/
PAYPAL_ENV=sandbox          # only if the PayPal button must render
PAYPAL_SANDBOX_CLIENT_ID=...
PAYPAL_CLIENT_ID=...
```

Never edit the committed default in `lib/utils/servers.js` — its production
URL (`https://python.zerotohero.ca/`) must stay the default. Committing a
localhost value breaks production.

### Start

Classic always runs on **port 3001** — the `--port 3001` flag is required.
Without it, Nuxt may bind to 3000 (the web app's port) and collide with it:

```bash
cd zerotohero-nuxt && npm run dev -- --port 3001
```

Requires Flask on 5001 for user data, dictionary lookups, and translations.

### Verify

- `lsof -ti:3001` returns a PID
- Open http://localhost:3001

### Gotchas

- All authenticated Flask calls must use `$axios` (Nuxt auth refresh scheme),
  never plain `axios` — plain axios bypasses token refresh and 401s after the
  access token expires.
- The Classic repo is its own Git repository. If changes are ever needed
  there, commit inside `zerotohero-nuxt/`, not in the monorepo.

---

## Flask Backend — `zerotohero-python-server`

The Flask API (Python 3.10) that web, admin, mobile, and Classic all call.
Runs on **port 5001**. In development it runs with `debug=True` and prints
debug logs.

### Start (human-run command)

```bash
cd zerotohero-python-server
FLASK_ENV=development python3.10 app.py
```

`FLASK_ENV=development` switches the app into debug mode:

- `debug=True` — Flask's reloader watches the source and reloads on change
- Serves on `0.0.0.0:5001`
- Python logging level is `DEBUG`
- Flask prints startup lines (`Serving Flask app 'app'`, `Debug mode: on`)
  and per-request lines to the terminal
- `logging.basicConfig` writes logs to `logs/application.log` (created in the
  server directory when the production path is unavailable)

Without `FLASK_ENV=development`, the app runs at `INFO` level, and `app.py`
execs gunicorn (production mode) or falls back to waitress.

> ⚠️ **Never start or stop the Flask server as an AI agent.** The server is
> the user's responsibility to manage. If it is down, tell the user; do not
> restart it yourself. You may query endpoints with `curl` to test behavior.

### Verify

```bash
lsof -i:5001 | grep python          # must show a LISTENing python process
curl -s http://127.0.0.1:5001/python_version
```

Startup takes ~10–15 seconds (MySQL connection pools, large NLP imports).
Requests before it is ready get `Connection refused`. In debug mode Flask
does not print the `* Running on http://...` line — it IS listening even when
the terminal only shows the two startup lines.

### Logs

- Debug request logs: Flask terminal
- Application logs: `logs/application.log` (relative to
  `zerotohero-python-server/`)
- Production (gunicorn): access log to stdout, error log to stderr
  (`gunicorn.conf.py`), Python logs to the server's application log

### Gotchas

- Port 5000 is macOS AirPlay — never check or use it
- Always use `python3.10`, never bare `python` / `python3`
- After killing Flask, the reloader child can keep the port:
  `lsof -ti:5001 | xargs kill -9`

### Lemma corrections (SPEC-139)

The audited lemma-correction layer is server-side and file-backed; there is
**no database migration**. Three files matter:

| File | Role |
|---|---|
| `zerotohero-python-server/lemma_corrections.py` | Loads the data, applies replacements/additions in `_normalize_spacy` |
| `zerotohero-python-server/data/lemmatization-corrections/es.json` | The audited entries (surface → `primary` / `add`) |
| `zerotohero-python-server/data/lemmatization-lists/lemmatization-es.txt` | The lemma column is the validity lexicon (already present) |

Start Flask exactly as above. The first Spanish lemmatization request per
worker loads the JSON and builds the 67,739-lemma set (~0.2 s, once per
process). **The debug reloader watches `.py` files, not JSON/TSV** — after
editing `es.json`, restart Flask (or touch a `.py` file) or the per-process
cache keeps serving the old entries.

Verify (these are the SPEC-139 fixtures):

```bash
curl -s http://127.0.0.1:5001/lemmatize-normalized \
  -H 'Content-Type: application/json' \
  -d '{"text":"las comisarías que omitirán el pago","l2":"es"}' \
  | python3.10 -c "
import json,sys
t=[x for x in json.load(sys.stdin)['tokens'] if x['text']=='omitirán'][0]
print([(l['lemma'], l['part_of_speech']) for l in t['lemmas']])"

curl -s http://127.0.0.1:5001/lemmatize-normalized \
  -H 'Content-Type: application/json' \
  -d '{"text":"Piel disecada de pollo","l2":"es"}' \
  | python3.10 -c "
import json,sys
t=[x for x in json.load(sys.stdin)['tokens'] if x['text']=='disecada'][0]
print([(l['lemma'], l['part_of_speech']) for l in t['lemmas']])"
```

Expected: `[('omitir', 'VERB')]` and
`[('disecado', 'ADJ'), ('disecar', 'VERB')]`. `estampado` behaves the same way
as `disecada` (`estampado` + `estampar`).

Participle index (SPEC-139 root fix; Spanish):

```bash
cd zerotohero-python-server
python3.10 scripts/build_participle_alternatives.py --l2 es
# 29,183 entries -> data/participle-alternatives/es.json
```

Tests (no server start needed):

```bash
cd zerotohero-python-server
python3.10 -m pytest test_lemma_corrections.py -q
```

Offline-export check (the mobile table is built from the same data):

```bash
cd zerotohero-python-server
python3.10 -c "
import lemmatize_export as le
t = le.export_table('es')['table']
print(t['omitirán'], t['estampado'][:2], t['disecada'][:2])"
# ['omitir'] ['estampado', 'estampar'] ['disecado', 'disecar']
```

The mobile app's `LEMMA_TABLE_VERSION` is now `4`; a v2/v3 install re-downloads
the corrected table after the next app build (not on a server deploy alone).
The v2 table stays readable while `isLemmaTableCurrent()` refreshes it, so the
upgrade does not drop offline users to Snowball.

> ⚠️ Starting/stopping Flask remains the user's job — the commands above are
> for you to run or hand to the user; an agent must not start the server.

---

## Start Everything (Quick Reference)

```bash
# 1. Flask (user-managed in this project)
cd zerotohero-python-server && FLASK_ENV=development python3.10 app.py

# 2. Web
npm run dev -w apps/web

# 3. Admin
npm run dev -w apps/admin

# 4. Classic (reference, only when needed)
cd zerotohero-nuxt && npm run dev -- --port 3001

# 5. Mobile — Metro (physical device: scripts/start-metro.sh · simulator: --ios)
scripts/start-metro.sh                 # device: derives host + EXPO_PUBLIC_API_URL
# cd apps/mobile && source ~/.nvm/nvm.sh && nvm use 22 && npx expo start --ios   # simulator

# 6. Chrome extension
node apps/chrome-extension/build.mjs   # then Load unpacked at chrome://extensions
```

---

## Disk cleanup (builds & caches)

When disk space is tight, reclaim it without losing the ability to build
later. Adopted 2026-08-29. Safe to delete (all regenerable):

```bash
# Web / admin build output
rm -rf apps/web/.next apps/web/.next-check apps/admin/.next 2>/dev/null
# Expo / Metro / turbo caches
rm -rf apps/mobile/.expo .turbo apps/mobile/.turbo
# iOS native build output + Xcode DerivedData / Archives
rm -rf apps/mobile/ios/build
rm -rf ~/Library/Developer/Xcode/DerivedData/LanguagePlayer*
rm -rf ~/Library/Developer/Xcode/Archives
# Android build output
rm -rf apps/mobile/android/.gradle apps/mobile/android/app/build
# Transient release artifacts (ARCH-029 deletes these after a successful upload)
rm -rf tmp/release
# Older dev builds beyond the 3-build retention window
rm -rf .dev-builds/archive
```

Do **not** delete (needed to build again): `node_modules`,
`apps/mobile/ios` (+ `Pods`), `apps/mobile/android` (native project,
`key.properties`, `local.properties` — remember to recreate these after any
`expo prebuild`, see SPEC-067 § 3.4), and the 3 most recent dev builds in
`.dev-builds/` (current + 2 previous).

### Python / pytest caches

`.pytest_cache/`, `logs/` and the legacy `hs_err_pid*.log` are safe to remove;
`~/.gradle`, `~/.cocoapods` and Xcode's module cache are large and can be
cleared, but the next build just regenerates them (slower).

### iOS & Android simulators

Simulators are no longer used (removed 2026-08-29). To reclaim their space:

```bash
xcrun simctl delete all
xcrun simctl runtime delete iOS 26.5   # or the installed runtime name
```

See ARCH-012 for the deprecation note.

## Common Issues

| Symptom | Likely cause | Fix |
|---|---|---|
| Web/Admin can't log in or fetch data | Flask not running | Verify `lsof -i:5001`; ask the user to start Flask |
| Mobile app gets network errors | API URL wrong for the target | Simulator: localhost. Android emulator: `10.0.2.2`. Physical device: Mac LAN IP |
| Mobile stale behavior after edits | Hot reload didn't re-evaluate module-level constants | Kill Metro, `rm -rf apps/mobile/.expo`, restart without `--clear` |
| Mobile dev app worked, then shows "No script URL provided … (null)" on a later launch | iOS terminated the app; the cold launch used the stale persisted `RCT_jsLocation` / `ip.txt` | `node scripts/install-dev-build.mjs --device <udid>`, then persist the current host via dev menu → Configure Bundler |
| Mobile dev app can't load after changing Wi-Fi | The host is from the old network (`ip.txt` baked at build time + persisted `RCT_jsLocation`) | Run the [travel checklist](#any-wi-fi-network--the-travel-checklist); no rebuild needed |
| Port already in use | Second dev server | `lsof -ti:<port>` and kill the stale process, or use the running instance |
| Extension changes not visible | dist/ is stale | Run `node apps/chrome-extension/build.mjs`, refresh at `chrome://extensions`, reload the video page |
| `EMFILE: too many open files` (Metro) | macOS file-watcher limit | `ulimit -n 65536 && npx expo start` |
| Flask not reachable from a physical device | Server bound to loopback only / wrong Wi-Fi | `curl http://<mac-lan-ip>:5001/`; device and Mac on the same network |

---

## Consequences

### Pros
- One canonical place to find the start command, port, env file, and log
  location for every project.
- Captures hard-won traps (port 5000 vs 5001, Expo Go simulator-only,
  `--clear` policy, extension rebuild rules) next to the commands they affect.

### Cons / Risks
- Ports and commands drift as apps evolve; this document must be updated when
  a `package.json` script or default port changes.
- Runbooks describe ideal state; a developer's local env (LAN IP, installed
  emulators, provisioned devices) can still differ.

---

## Open Questions

- The extension has no package.json script wrapper; consider adding `build`
  scripts so `npm run build -w apps/chrome-extension` works like the other
  apps.

---

## Related Documents

- [ARCH-012 — Metro Debugging Process](012-metro-debugging-process.md)
- [ARCH-019 — Chrome Extension Architecture](019-chrome-extension-architecture.md)
- [SPEC-048 — Mobile Release Plan](../specs/048-mobile-release-plan.md)
- [SPEC-064 — iOS Development Build Runbook](../specs/064-ios-development-build-runbook.md)
- [SPEC-067 — Google Play Release Runbook](../specs/067-google-play-release-runbook.md)
- [SPEC-060 — Admin Console User Management](../specs/060-admin-console-user-management.md)
