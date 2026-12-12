#!/usr/bin/env node
/**
 * lp-device — operate a physical iOS device through Appium + XCUITest.
 *
 * See README.md in this directory, and ADR-0062 for why this path exists.
 * Dependency-free on purpose: it speaks HTTP to an Appium server, so it needs
 * nothing installed in the workspace and never enters the app bundle.
 *
 * Usage:
 *   node apps/mobile/e2e-device/lp-device.mjs <command> [args]
 *
 *   session [--udid <udid>] [--bundle <id>]   create a session (wired setup may build WDA)
 *   quit                                      end the session
 *   shot   [file]                             screenshot (default /tmp/lp-device-shot.png)
 *   tree   [file]                             dump the accessibility tree, print a summary
 *   tap    <accessibility-id>                 tap an element by testID
 *   tapxy  <x> <y>                            tap a point (device points, not pixels)
 *   type   <accessibility-id> <text>          focus an element and type into it
 *   swipe  <x1> <y1> <x2> <y2> [ms]           swipe between two points
 *   activate                                  bring the app to the foreground
 *   relaunch                                  relaunch with the Metro host argument
 *   find   <accessibility-id>                 report whether an element exists
 *
 * Environment:
 *   LP_DEVICE_SERVER   Appium URL            (default http://127.0.0.1:4723)
 *   LP_DEVICE_UDID     device udid           (or pass --udid to `session`)
 *   LP_DEVICE_STATE    session state file    (default <tmp>/lp-device-session.json)
 *   LP_DEVICE_WDA_PORT pin the WebDriverAgent port — use it when Appium reuses
 *                      a WDA cached from a different device (see README)
 *   LP_DEVICE_LOG      0 off, 1 error, 2 warn, 3 info (default 2)
 */

import { prepareWifi, stopRunner } from "./wifi-wda.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// ── logging ────────────────────────────────────────────────────────────────
// Gated by LP_DEVICE_LOG so a scripted run can be silent. Command *results*
// are written with `out()` and are not logging, so they are never suppressed.
const LOG_LEVEL = Number(process.env.LP_DEVICE_LOG ?? 2);

function log(...args) {
  if (LOG_LEVEL >= 3) console.log("[LP Mobile] [e2e-device]", ...args);
}
function logerr(...args) {
  if (LOG_LEVEL >= 1) console.error("[LP Mobile] [e2e-device]", ...args);
}
function out(...args) {
  console.log(...args);
}

// ── config ─────────────────────────────────────────────────────────────────
const SERVER = (process.env.LP_DEVICE_SERVER ?? "http://127.0.0.1:4723").replace(/\/$/, "");
const STATE_PATH =
  process.env.LP_DEVICE_STATE ?? path.join(os.tmpdir(), "lp-device-session.json");
const DEFAULT_BUNDLE = "ca.zerotohero.go";
// Same team the app and the dev builds are signed with (apps/mobile/ios/project.pbxproj).
const DEFAULT_TEAM = process.env.LP_DEVICE_TEAM ?? "9CS9PCBX32";
const TIME_OUT_FIELD = "element-6066-11e4-a52e-4f735466cecf";

// ── http ───────────────────────────────────────────────────────────────────
async function http(method, url, body) {
  log(method, url, body ? JSON.stringify(body).slice(0, 200) : "");
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(180000),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${method} ${url} → non-JSON response (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok || (json.value && json.value.error)) {
    const v = json.value ?? {};
    // The WDA build/install error text is the only diagnostic for a failed
    // session, so surface it rather than a generic status message.
    throw new Error(`${method} ${url} → ${v.error ?? res.status}: ${v.message ?? text.slice(0, 400)}`);
  }
  return json.value;
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  } catch {
    return null;
  }
}

function requireSession() {
  const state = readState();
  if (!state?.sessionId) {
    throw new Error(
      `no live session (${STATE_PATH}). Run: node apps/mobile/e2e-device/lp-device.mjs session --udid <udid>`
    );
  }
  return state;
}

function sessionUrl() {
  return `${SERVER}/session/${requireSession().sessionId}`;
}

async function findByAccessibilityId(selector) {
  const value = await http("POST", `${sessionUrl()}/element`, {
    using: "accessibility id",
    value: selector,
  });
  const id = value?.[TIME_OUT_FIELD] ?? value?.ELEMENT;
  if (!id) throw new Error(`element "${selector}" not found in the accessibility tree`);
  return id;
}

// ── commands ───────────────────────────────────────────────────────────────
const commands = {
  async session(args) {
    const udid = argValue(args, "--udid") ?? process.env.LP_DEVICE_UDID;
    const bundle = argValue(args, "--bundle") ?? DEFAULT_BUNDLE;
    const wdaPort = wdaPortFromEnv();
    if (!udid) throw new Error("session needs --udid <udid> (xcrun devicectl list devices)");

    if (readState()?.runner) throw new Error("Quit the existing Wi-Fi session first");
    await http("GET", SERVER + "/status");
    const wifi = await prepareWifi(udid, wdaPort, log);
    let value;
    try {
      value = await http("POST", `${SERVER}/session`, {
        capabilities: {
          alwaysMatch: {
            platformName: "iOS",
            "appium:automationName": "XCUITest",
            "appium:udid": udid,
            "appium:noReset": true,
            "appium:newCommandTimeout": 3600,
            ...(wifi?.capabilities ?? {
              "appium:bundleId": bundle,
              "appium:xcodeOrgId": DEFAULT_TEAM,
              "appium:xcodeSigningId": "Apple Development",
              "appium:updatedWDABundleId": `${bundle}.wda.runner`,
              "appium:allowProvisioningDeviceRegistration": true,
              ...(wdaPort ? { "appium:wdaLocalPort": wdaPort } : {}),
            }),
          },
        },
      });
      if (wifi) {
        await http("POST", `${SERVER}/session/${value.sessionId}/execute/sync`, {
          script: "mobile: activateApp", args: [{ bundleId: bundle }],
        });
      }
      const state = {
        runner: wifi?.runner,
        sessionId: value.sessionId,
        udid,
        bundle,
        platformVersion: value.capabilities?.platformVersion,
        createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
    } catch (error) {
      if (value?.sessionId) await http("DELETE", SERVER + "/session/" + value.sessionId).catch(() => {});
      stopRunner(wifi?.runner);
      throw error;
    }
    const state = requireSession();
    out(`session ${state.sessionId} (iOS ${state.platformVersion ?? "?"}) → ${STATE_PATH}`);
  },

  async quit() {
    const state = requireSession();
    try {
      await http("DELETE", `${SERVER}/session/${state.sessionId}`);
    } catch (error) {
      if (!/invalid session id/i.test(error.message)) throw error;
    }
    stopRunner(state.runner);
    fs.rmSync(STATE_PATH, { force: true });
    out(`session ${state.sessionId} ended`);
  },

  async shot(args) {
    const file = args[0] ?? "/tmp/lp-device-shot.png";
    const b64 = await http("GET", `${sessionUrl()}/screenshot`);
    fs.writeFileSync(file, Buffer.from(b64, "base64"));
    out(file);
  },

  async tree(args) {
    const file = args[0] ?? "/tmp/lp-device-tree.xml";
    const xml = await http("GET", `${sessionUrl()}/source`);
    fs.writeFileSync(file, xml);
    const named = [...xml.matchAll(/<(XCUIElementType\w+)[^>]*\bname="([^"]+)"/g)].length;
    out(`${file} (${named} named elements)`);
  },

  async tap(args) {
    const selector = args[0];
    if (!selector) throw new Error("tap needs an accessibility id");
    const id = await findByAccessibilityId(selector);
    await http("POST", `${sessionUrl()}/element/${id}/click`, {});
    out(`tapped ${selector}`);
  },

  async tapxy(args) {
    const [x, y] = args.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("tapxy needs <x> <y>");
    await http("POST", `${sessionUrl()}/actions`, {
      actions: [
        {
          type: "pointer",
          id: "finger1",
          parameters: { pointerType: "touch" },
          actions: [
            { type: "pointerMove", duration: 0, x, y },
            { type: "pointerDown", button: 0 },
            { type: "pause", duration: 100 },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    out(`tapped ${x},${y}`);
  },

  async type(args) {
    const [selector, ...rest] = args;
    const text = rest.join(" ");
    if (!selector || !text) throw new Error("type needs <accessibility-id> <text>");
    const id = await findByAccessibilityId(selector);
    await http("POST", `${sessionUrl()}/element/${id}/click`, {});
    // XCUITest wants both the string and the key array; the array is what
    // actually reaches the field on RN's TextInput.
    await http("POST", `${sessionUrl()}/element/${id}/value`, {
      text,
      value: [...text],
    });
    out(`typed into ${selector}`);
  },

  async swipe(args) {
    const [x1, y1, x2, y2] = args.slice(0, 4).map(Number);
    const duration = Number(args[4] ?? 600);
    if ([x1, y1, x2, y2].some((n) => !Number.isFinite(n))) {
      throw new Error("swipe needs <x1> <y1> <x2> <y2> [durationMs]");
    }
    await http("POST", `${sessionUrl()}/actions`, {
      actions: [
        {
          type: "pointer",
          id: "finger1",
          parameters: { pointerType: "touch" },
          actions: [
            { type: "pointerMove", duration: 0, x: x1, y: y1 },
            { type: "pointerDown", button: 0 },
            { type: "pointerMove", duration, x: x2, y: y2 },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    out(`swiped ${x1},${y1} → ${x2},${y2}`);
  },

  async activate() {
    const { bundle } = requireSession();
    await http("POST", `${sessionUrl()}/appium/device/activate_app`, { bundleId: bundle });
    out(`activated ${bundle}`);
  },

  /**
   * A Debug build takes its Metro host from `-RCT_jsLocation` at launch. Appium
   * launches the app itself when the session starts, and that launch carries no
   * arguments, so the app comes up on the "No script URL provided" redbox. This
   * relaunches it with the host that `start-metro.sh` recorded.
   */
  async relaunch() {
    const { udid, bundle } = requireSession();
    const runtimePath = fileURLToPath(new URL("../../../.dev-builds/metro-runtime.json", import.meta.url));
    let host = process.env.LP_DEVICE_METRO_HOST;
    let port = process.env.LP_DEVICE_METRO_PORT;
    if (!host) {
      let runtime;
      try {
        runtime = JSON.parse(fs.readFileSync(runtimePath, "utf8"));
      } catch {
        throw new Error(
          `no recorded Metro session at ${runtimePath}. Start it with scripts/start-metro.sh, or set LP_DEVICE_METRO_HOST.`
        );
      }
      host = runtime.host;
      port = port ?? runtime.port;
    }
    const location = `${host}:${port ?? 8081}`;
    // '--' is essential: without it devicectl parses -RCT_jsLocation as its own flag.
    const result = spawnSync(
      "xcrun",
      [
        "devicectl", "device", "process", "launch",
        "--terminate-existing", "--device", udid, bundle,
        "--", "-RCT_jsLocation", location,
      ],
      { encoding: "utf8" }
    );
    if (result.status !== 0) {
      throw new Error(`devicectl launch failed: ${(result.stderr || result.stdout || "").trim().slice(0, 300)}`);
    }
    out(`relaunched ${bundle} against ${location}`);
  },

  async find(args) {
    const selector = args[0];
    if (!selector) throw new Error("find needs an accessibility id");
    try {
      await findByAccessibilityId(selector);
      out(`found ${selector}`);
    } catch (error) {
      // Only "not in the tree" means missing — a dead session or a refused
      // connection must not be reported as a missing element. Appium says
      // "no such element"; our own lookup says "not found in the accessibility tree".
      if (!/no such element|not found in the accessibility tree/.test(error.message)) {
        throw error;
      }
      out(`missing ${selector}`);
      process.exitCode = 2;
    }
  },
};

function argValue(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

/**
 * Appium reuses a cached WDA instance when the port matches — including one a
 * previous session left behind for a *different* device. The reused instance
 * then fails with the device-side `XCTDaemonErrorDomain Code=41 "Not authorized
 * for performing UI testing actions"`, which reads like a missing device
 * authorization but is really the wrong device. Pinning the port gives this
 * session a WDA of its own.
 */
function wdaPortFromEnv() {
  const raw = process.env.LP_DEVICE_WDA_PORT;
  if (!raw) return undefined;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`LP_DEVICE_WDA_PORT must be a TCP port, got "${raw}"`);
  }
  return port;
}

// ── entry ──────────────────────────────────────────────────────────────────
const [, , command, ...args] = process.argv;
const run = commands[command];

if (!run) {
  logerr(`unknown command "${command ?? ""}"`);
  logerr(`commands: ${Object.keys(commands).join(", ")}`);
  process.exitCode = 1;
} else {
  try {
    await run(args);
  } catch (error) {
    logerr(error.message);
    process.exitCode = 1;
  }
}
