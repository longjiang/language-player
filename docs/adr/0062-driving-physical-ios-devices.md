# ADR-0062 — A physical iOS device is operated through Appium + XCUITest (WebDriverAgent)

**Date**: 2026-12-11
**Status**: accepted
**See also**: [ADR-0027 (automated E2E deferred, human QA)](0027-defer-automated-e2e-human-qa.md), [SPEC-023 (mobile E2E)](../specs/023-mobile-e2e-testing.md), [SPEC-048 (mobile release plan)](../specs/048-mobile-release-plan.md), [ARCH-028 § Drive the device from the Mac](../arch/028-local-development-runbook.md#drive-the-device-from-the-mac)

## Context

Development and QA on this project happen against **physical** devices:
[SPEC-048](../specs/048-mobile-release-plan.md) records that all simulator
runtimes were removed from the build machine on 2026-08-29, and that physical
iOS testing uses a development build or TestFlight — never Expo Go, which cannot
run this app's SDK 57 native modules.

Install and launch are already covered: `scripts/install-dev-build.mjs` puts a
retained dev build on the iPad and launches it with the current Metro host
([ARCH-028](../arch/028-local-development-runbook.md#install-a-retained-dev-build-onto-the-device-lan-change-proof)).
What was missing is the ability to **observe and operate** a device from the Mac:
screenshot, accessibility tree, tap, type, swipe.

Android has this for free — `adb exec-out screencap -p` and
`adb shell input tap <x> <y>` are documented and verified in
[ARCH-028](../arch/028-local-development-runbook.md#first-install-over-usb-on-a-xiaomihyperos-device).
iOS has no equivalent shell. On 2026-12-11 an attempt to drive an iPad Air
11-inch (M4, `iPad16,8`) on **iPadOS 27.2.1** — app `ca.zerotohero.go` 3.11.0
(build 32), Xcode **27.2** — required choosing a mechanism, so the options were
tested rather than assumed:

| Option | Result on this machine, 2026-12-11 |
|---|---|
| `idb` / `idb_companion` | **Dead for iOS 27.** The installed companion is a 2022-08-12 build (`{"build_date":"Aug 12 2022"}`); `idb list-targets` drops the device (`Failed to describe CompanionInfo … removing it`). |
| **Maestro** (chosen by SPEC-023) | **Cannot run on hardware.** Maestro's docs state "Executing tests on physical iOS devices is not supported yet", and its README says "Physical iOS devices are not yet supported". The 2.13.0 fix — "building the iOS driver for physical devices works again on Xcode 27.1" — is about *building* the driver, not running a flow on a device. |
| Xcode 27 MCP (`xcrun mcpbridge`) | Handshakes (`serverInfo: xcode-tools`, 25464) but `tools/list` returns **0 tools** without an Xcode workspace open. Its "synthesize touch events" feature (Xcode 27 release notes, 175179787) is described alongside booting simulators, not operating a paired iPad. |
| `tapwright` (WDA + `pymobiledevice3`) | Would work via the XCTest runner, but its own docs say computer-level touch injection for iOS 27 "comes with a later release". |
| `ios-mcp`, Swipt | Third-party MCP servers; neither is installed here. Swipt advertises iOS 27 as first-tier, but adopting an external agent runtime is a larger commitment than the problem requires. |
| **Appium 4.1.0 + `appium-xcuitest-driver` 13.9.4 (WebDriverAgent 16.x)** | **Worked.** Built, signed, installed and launched WDA on the iPad in 66 s, then took screenshots, read the accessibility tree (112 elements), tapped by accessibility id, and typed into a `TextInput`. |

## Decision

**Operating a physical iOS device from the Mac goes through Appium with the
XCUITest driver (WebDriverAgent).** The tracked entry point is
`apps/mobile/e2e-device/` — a dependency-free Node CLI that talks to a running
Appium server over HTTP.

Three boundaries make this safe to live next to what already exists:

1. **It is a device-operation tool, not an E2E suite.** ADR-0027 deferred the
   automated Maestro regression suite as a release gate; this ADR does not
   revive it. Nothing here runs on every commit or blocks a release.
2. **Maestro stays simulator-only.** `apps/mobile/e2e/` keeps its Maestro YAML
   for a machine that has simulator runtimes; it is not the physical-device path.
3. **Appium is tooling, not a shipped dependency.** It is installed outside the
   workspace (`/tmp`, or globally) and never enters the app bundle or
   `package.json`.

### Wi-Fi transport clarification (2026-12-12)

On macOS, Xcode can see a paired Wi-Fi device while Appium reports an
unknown UDID because its tunnel registry is empty. A dedicated local port
alone cannot resolve discovery. For CoreDevice `localNetwork` connections,
use the selected UDID's current IPv6 tunnel and supply the running WDA
endpoint as `appium:webDriverAgentUrl`. This skips Appium's device discovery.
Appium still owns the WebDriver session and all UI commands. Only readiness
checks go directly to WDA.

Reuse a matching runner or start a cached signed device test with
`xcodebuild test-without-building`. Never silently rebuild on this path.
Keep normal Appium discovery for wired devices. See ARCH-028 for lifecycle
and troubleshooting.

## What the session looks like

The capabilities that worked against the iPad (values verified 2026-12-11):

```json
{
  "platformName": "iOS",
  "appium:automationName": "XCUITest",
  "appium:udid": "<device-udid>",
  "appium:bundleId": "ca.zerotohero.go",
  "appium:xcodeOrgId": "9CS9PCBX32",
  "appium:xcodeSigningId": "Apple Development",
  "appium:updatedWDABundleId": "ca.zerotohero.wda.runner",
  "appium:derivedDataPath": "/tmp/lp-ios-driver/DerivedData",
  "appium:noReset": true,
  "appium:allowProvisioningDeviceRegistration": true
}
```

`appium:noReset` keeps the installed app's data, so the session attaches to the
dev build already on the device instead of reinstalling it.
`appium:updatedWDABundleId` is what keeps the WDA runner from colliding with the
app's own bundle id.

**Selectors are `testID`s.** React Native forwards `testID` to
`accessibilityIdentifier`, and the XCUITest tree exposes it as the element
`name`, so the `screen-element-purpose` convention that SPEC-023 defines for
Maestro is the same vocabulary here — the live tree contained
`level-filter-3`, `video-card-first`, `search-input`, `header-search-button`.

## Why the obvious setups fail (do not re-debug these)

These three errors cost the most time and all come from the same root:

1. `error: No Accounts: Add a new account in Accounts settings` and
   `Provisioning profile "iOS Team Provisioning Profile: *" doesn't include the
   currently selected device` — `xcodebuild` could not see Xcode's developer
   account because `$HOME` had been redirected.
2. `CoreDevice was unable to create bookmark data … denied by this process'
   sandbox` — the install step could not reach the build products for the same
   reason.
3. `EPERM … mkdir '/Users/<user>/.cache/appium'` — Appium cannot create its
   cache under a sandboxed home.

**The fix is to give the tooling the real `$HOME`.** Appium writes
`~/.cache/appium`, and `xcodebuild` reads the account, provisioning profiles and
keychain from `~/Library`; a redirected or sandboxed home breaks signing even
though `codesign` itself succeeds. Do not "fix" this by copying profiles around.

A fourth failure belongs to a different cause and is easy to misread as the
first three: `Timed out while enabling automation mode` means the device's
**fingerprint/Face ID prompt was not approved** before XCTest gave up. The
device, not the toolchain, was waiting on a human.

A fifth looks exactly like a device-authorization failure and is not one.
Appium caches a WDA instance per port and reuses it across sessions, so a
session for device B attaches to the WDA that device A's finished session left
on `8100` and fails with `XCTDaemonErrorDomain Code=41 "Not authorized for
performing UI testing actions"` within seconds of `Will reuse previously cached
WDA instance at 'http://127.0.0.1:8100/'`. The device named in the session is
fine; the runner answering it is the other device's. Pin a port per device
(`LP_DEVICE_WDA_PORT`, i.e. the `appium:wdaLocalPort` capability) rather than
restarting the server, which drops every warm connection. Found on 2026-12-11
when the iPad 10 session reused the Air M4's WDA.

## Consequences

**Good**

- Every device interaction an agent or developer needs is available: screenshot,
  accessibility tree, tap by selector or point, text entry, swipe, app
  launch/terminate.
- No signing gymnastics: WebDriverAgent is built with the same team and
  `Apple Development` identity the dev builds already use, and automatic
  provisioning registers the device.
- One vocabulary — `testID` — drives both Maestro (simulator) and Appium
  (device), so `lib/e2e.ts` ids stay the single source of truth.

**Costs and limits**

- **A human has to approve automation, once per session.** Every session makes
  the device prompt for Touch ID / Face ID ("enable UI automation"); approving
  it is what starts the session. Miss the prompt and it fails with `Timed out
  while enabling automation mode`, and the retry needs a fresh session (and a
  fresh prompt). This is why an agent cannot start a session unattended: budget
  one human touch per session, not per command.
- **A WDA runner app stays installed on the device** as
  `ca.zerotohero.wda.runner`. It is harmless, but it is a second app on the
  iPad; uninstall it when the device is only being used for manual QA.
- The first wired session **builds WDA** (~66 s here, and several minutes on a cold
  DerivedData). Later sessions reuse the build.
- A session is **stateful and long-lived** (`newCommandTimeout`), unlike the
  one-shot Android `adb` commands. A stale session must be quit before a new
  one is created.
- It needs **Xcode's account to be signed in** on the machine; CI with no
  developer account cannot use this path.
- **`idb` must not be reintroduced** for device work: its companion is
  unmaintained and drops iOS 27 devices.
- Driving the device changes its visible state. A scripted run that taps around
  leaves the app wherever it stopped, so say so when handing the device back.

## Revision

- **2026-12-11** — accepted after the first successful device session on the
  iPad Air M4 (iPadOS 27.2.1). Maestro's hardware limitation and the dead `idb`
  companion are the reasons the existing SPEC-023 tooling could not be reused.
- **2026-12-11** — added the biometric gate: a second session in the same hour
  failed with `Timed out while enabling automation mode` until the device's
  Touch ID prompt was approved, which is the constraint that makes this a
  human-in-the-loop path rather than an unattended one.
- **2026-12-11** — verified on a second device, the iPad (10th generation,
  `iPad13,18`, iPadOS 27.2.1). Screenshot, tree, tap-by-`testID`, typing,
  swipe and `find` all worked against the app's own `testID`s
  (`level-filter-5`, `search-input`, `search-button`, `header-logo`). The
  session needed `appium:wdaLocalPort` because the Air M4's cached WDA was
  still on `8100`; `lp-device.mjs` now exposes it as `LP_DEVICE_WDA_PORT`.
