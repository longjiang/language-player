# Driving a physical iOS device (Appium + XCUITest)

Operate a real iPhone/iPad from the Mac: screenshot, accessibility tree, tap,
type, swipe. This is **not** the E2E suite in `../e2e/` — that one is Maestro and
runs on simulators only. See [ADR-0062](../../../docs/adr/0062-driving-physical-ios-devices.md)
for why this path exists and what was rejected, and
[ARCH-028 § Drive the device from the Mac](../../../docs/arch/028-local-development-runbook.md#drive-the-device-from-the-mac)
for the same procedure in the runbook.

## Prerequisites

1. **A paired device in Developer Mode** with an iOS **development build** of the
   app already installed (`node scripts/install-dev-build.mjs --device <udid>`).
   Never Expo Go.

   ```bash
   xcrun devicectl list devices      # the target must show as "connected"
   ```

2. **The iPad/iPhone must be awake and unlocked — and you must approve the
   fingerprint prompt.** Starting UI automation makes the device ask for
   Touch ID / Face ID ("enable UI automation"); approving it is what actually
   enables the session. Approve it promptly: if the prompt times out, the
   session fails with `Timed out while enabling automation mode` and has to be
   started again. There is one prompt **per session**, not per command. The
   device's own prerequisite is **Settings → Developer → Enable UI
   Automation** (separate from Developer Mode, and it stays on across
   sessions).

3. **An Appium server with the XCUITest driver.** It is tooling, not a project
   dependency; install it somewhere outside the workspace:

   ```bash
   mkdir -p /tmp/lp-ios-driver && cd /tmp/lp-ios-driver
   npm init -y && npm i appium@latest
   APPIUM_HOME=/tmp/lp-ios-driver/.appium ./node_modules/.bin/appium driver install xcuitest

   # run it with the REAL $HOME — xcodebuild reads the developer account and
   # provisioning state from ~/Library, and Appium writes ~/.cache/appium
   APPIUM_HOME=/tmp/lp-ios-driver/.appium ./node_modules/.bin/appium server --port 4723
   ```

   Verified with Appium 4.1.0 + `appium-xcuitest-driver` 13.9.4 (WebDriverAgent
   16.x) on Xcode 27.2.

## Use

```bash
D="node apps/mobile/e2e-device/lp-device.mjs"

$D session --udid <udid>     # Wi-Fi reuses cached WDA. Wired setup may build WDA
$D tree                      # accessibility tree → /tmp/lp-device-tree.xml
$D shot /tmp/shot.png        # screenshot
$D find level-filter-3       # exit 0 = present, 2 = absent, 1 = error
$D tap level-filter-3
$D type search-input hola
$D swipe 400 900 400 300     # x1 y1 x2 y2 [durationMs], device points
$D activate                  # bring the app back to the foreground
$D relaunch                  # relaunch with the Metro host (fixes the redbox)
$D quit                      # end the session
```

| Command | What it does |
|---|---|
| `session [--udid <u>] [--bundle <id>]` | Create a session; writes the state file. Wi-Fi requires cached WDA |
| `quit` | End the session and remove the state file |
| `shot [file]` | Screenshot → PNG (default `/tmp/lp-device-shot.png`) |
| `tree [file]` | XCUITest accessibility tree → XML, prints the named-element count |
| `tap <accessibility-id>` | Tap an element by `testID` |
| `tapxy <x> <y>` | Tap a point (device points, half the screenshot pixels on a 2× iPad) |
| `type <accessibility-id> <text>` | Focus an element and type into it |
| `swipe <x1> <y1> <x2> <y2> [ms]` | Swipe between two points |
| `activate` | Bring the app to the foreground |
| `relaunch` | Relaunch the app with the recorded Metro host — the fix for the `No script URL provided` redbox |
| `find <accessibility-id>` | Report presence; exit code 0 / 2 |

### Wi-Fi on macOS

With Appium running, use the normal `session --udid` command. The CLI
discovers the CoreDevice tunnel, reuses or starts the cached signed WDA
device runner without building, and connects Appium through
`appium:webDriverAgentUrl`. Run `quit` afterward to release the session and
any runner it started. See [ARCH-028](../../../docs/arch/028-local-development-runbook.md#drive-the-device-from-the-mac)
for prerequisites and troubleshooting.

### Selectors are `testID`s

React Native forwards `testID` to `accessibilityIdentifier`, which XCUITest
reports as the element `name`. So the ids SPEC-023 already defines are the
selector vocabulary here too — `login-email-input`, `video-card-first`,
`search-input`. Use `tree` to discover them; a `testID` nested inside a wrapper
that doesn't forward to a native view will not appear.

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `LP_DEVICE_SERVER` | `http://127.0.0.1:4723` | Appium URL |
| `LP_DEVICE_UDID` | — | Device udid for `session` (or use `--udid`) |
| `LP_DEVICE_TEAM` | `9CS9PCBX32` | Signing team |
| `LP_DEVICE_STATE` | `<tmp>/lp-device-session.json` | Where the session id is kept |
| `LP_DEVICE_WDA_PORT` | Wired `8100`, Wi-Fi cached port | Select the cached runner by port on Wi-Fi. On USB, pin the forwarded port. Set it when a WDA cached from another device is being reused — see the `Code=41` row below |
| `LP_DEVICE_LOG` | `2` | `0` off, `1` errors, `2` warnings, `3` info |

The session is **stateful**: every command except `session` reads the state file,
so a stale file (or a device that went to sleep) fails with
`invalid session id` / `not authorized`. `quit` then `session` again.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Timed out while enabling automation mode` | The fingerprint/Face ID prompt that enables automation was not approved in time (or the device is asleep / on the lock screen) | Approve the prompt as soon as it appears, then run `session` again |
| `XCTDaemonErrorDomain Code=41 "Not authorized for performing UI testing actions"` within seconds, after Appium logged `Will reuse previously cached WDA instance at 'http://127.0.0.1:8100/'` | Appium attached to a WDA left behind by an **earlier session on a different device**; the reused instance fails against the device you named. The message is misleading — it is not a device-authorization problem | `LP_DEVICE_WDA_PORT=8101 node apps/mobile/e2e-device/lp-device.mjs session --udid <udid>` gives the session a WDA of its own (this is what the iPad 10 needed on 2026-12-11). Restarting the Appium server also clears the cache |
| The same `Code=41` on the first command of a session for **one** device, with `WDA session startup took` a few ms in the Appium log | A `WebDriverAgentRunner` left on **this** device by a session that never ran `quit` (agent run killed, terminal closed, laptop slept). It still answers `/status`, so it is reused after its automation authorization lapsed. `LP_DEVICE_WDA_PORT` does not help — the stale instance is on the device, not in Appium's cache | `xcrun devicectl device info processes --device <udid> \| grep WebDriverAgentRunner`, then `xcrun devicectl device process terminate --device <udid> --pid <pid>`, then `session` again. See ARCH-028 § *A runner left over from an unfinished session blocks the next one* |
| `Not authorized for performing UI testing actions` | The device slept during an idle session, so its automation authorization lapsed | Wake it, `quit`, then `session` again — and approve the new prompt |
| `error: No Accounts` / profile "doesn't include the currently selected device" / `CoreDevice was unable to create bookmark data` | Appium or `xcodebuild` ran with a redirected or sandboxed `$HOME` | Start the server with the real `$HOME`; do not copy profiles around |
| `no such element` on a `testID` that exists in code | Either the element is not on the current screen, or the `testID` is on a wrapper rather than a native view | `tree` to see the actual screen; if it is on screen, move the id to the innermost native view (or use `tapxy`) |
| `invalid session id` | The session timed out or the server restarted | `quit`, then `session` again |
| `No script URL provided … unsanitizedScriptURLString = (null)` | Appium launched the Debug build itself, and that launch carries no `-RCT_jsLocation` | `relaunch` |

## What was verified, and when

2026-12-11, iPad Air 11-inch (M4, `iPad16,8`), iPadOS 27.2.1, app
`ca.zerotohero.go` 3.11.0 (build 32), Xcode 27.2:

- `session` — including the Touch ID approval that enables automation.
- `tree` (112 named elements on Explore), `shot`, `find` (exit 0 present,
  exit 2 absent, exit 1 for no session).
- `tap` — `search-tag-noticias` wrote `#noticias` into `search-input`, and
  `level-filter-3` switched the feed, whose cards then all read `CEFR A2`.
- `type` — `hola` into `search-input`, read back from the element's value.
- `tapxy`, `swipe`, `activate`, `quit` — accepted by the device, and `quit`
  leaves no session behind (`find` then reports "no live session").

2026-12-11, iPad (10th generation, `iPad13,18`), iPadOS 27.2.1, app
`ca.zerotohero.go` 3.11.0 (build 32), Xcode 27.2 — the second device, reached
from the same Mac and Appium server:

- `session` — only after `LP_DEVICE_WDA_PORT=8101`; without it Appium reused the
  WDA cached from the iPad Air M4 session and reported `Code=41 "Not
  authorized"`.
- `tree` (58 named elements on Explore, 124 on Search), `shot`, `find`
  (exit 0 present, exit 2 absent).
- `tap level-filter-5` switched the Explore feed to CEFR B2 — all 25 visible
  cards re-rendered as `CEFR B2`.
- `type search-input noticias` read back `noticias`; `tap search-button`
  returned 49 results from Flask, proving the device reached the LAN API URL.
- `swipe 400 600 400 250` scrolled the results list; `tap header-logo` returned
  to Explore.
- Coordinates are **device points**: this iPad's screenshots are 1640×2360 px,
  so a y of 1900 lands on the on-screen keyboard and types into it.

2026-12-12, iPad (10th generation, `iPad13,18`), iPadOS 27.2.1, app
`ca.zerotohero.go`, Xcode 27.2, Appium 4.1.0 — same iPad, driven again from a
different agent harness:

- `session` — `activateApp` failed `Code=41` while the `WebDriverAgentRunner`
  left by the 2026-12-11 run was still on the device; after terminating that
  process a fresh runner came up and `activateApp` succeeded.
- `tree` (49 named elements on the open reader), `shot`, `find header-logo`
  (exit 0 present).
- `tapxy` — the 翻译 switch went `1 → 0` and back to `1`.
- `quit` — ended the session, removed the state file, and stopped the runner it
  started: no `WebDriverAgentRunner` process remained on the device.

Left behind on the device: `ca.zerotohero.wda.runner`, the WDA runner app.
Uninstall it when the iPad goes back to plain manual QA.
