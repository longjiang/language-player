// ADR-0062: use CoreDevice for transport, Appium for every UI command.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { isIPv6 } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export function wifiTarget(device, udid) {
  if (device.hardwareProperties.udid !== udid) throw new Error("CoreDevice UDID mismatch");
  const { transportType, tunnelIPAddress } = device.connectionProperties;
  if (transportType !== "localNetwork") return null;
  if (!isIPv6(tunnelIPAddress)) throw new Error("No CoreDevice IPv6 tunnel. Unlock and reconnect the device.");
  return { host: tunnelIPAddress, version: device.deviceProperties.osVersionNumber };
}

function discover(udid) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-device-"));
  try {
    const file = path.join(dir, "device.json");
    execFileSync("xcrun", ["devicectl", "device", "info", "details", "--device", udid,
      "--json-output", file], { timeout: 20000 });
    return wifiTarget(JSON.parse(fs.readFileSync(file)).result, udid);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function cachedRunner(port) {
  const root = path.join(os.homedir(), "Library/Developer/Xcode/DerivedData");
  const files = fs.readdirSync(root).filter(name => name.startsWith("WebDriverAgent-")).flatMap(name => {
    const dir = path.join(root, name, "Build/Products");
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => /^WebDriverAgentRunner_iphoneos.*\.xctestrun$/.test(f))
      .map(f => path.join(dir, f));
  });
  for (const file of files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)) {
    const data = execFileSync("plutil", ["-convert", "json", "-o", "-", file]);
    const runner = JSON.parse(data).WebDriverAgentRunner;
    if (runner?.TestHostBundleIdentifier !== "ca.zerotohero.go.wda.runner.xctrunner") continue;
    const actual = Number(runner.EnvironmentVariables?.USE_PORT || 8100);
    if (port && actual !== port) continue;
    if (fs.existsSync(runner.TestHostPath.replace("__TESTROOT__", path.dirname(file)))) {
      return { file, port: actual };
    }
  }
  throw new Error("No matching cached Language Player WDA device runner. Check DerivedData and LP_DEVICE_WDA_PORT. No build started.");
}

export function isReady(status) {
  return status?.ready === true && ["iOS", "iPadOS"].includes(status.os?.name)
    && status.build?.productBundleIdentifier === "ca.zerotohero.go.wda.runner";
}

export function stopRunner(runner) {
  if (!runner) return;
  // State spans CLI invocations. Never signal a recycled PID or another device.
  let command;
  try {
    command = execFileSync("ps", ["-p", String(runner.pid), "-o", "command="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch { return; }
  if (command.includes("xcodebuild test-without-building -xctestrun " + runner.file + " -destination id=" + runner.udid)) {
    process.kill(runner.pid, "SIGINT");
  }
}

export async function prepareWifi(udid, port, log) {
  if (process.platform !== "darwin") return null;
  const target = discover(udid);
  if (!target) return null;
  const cached = cachedRunner(port);
  const url = `http://[${target.host}]:${cached.port}`;
  const capabilities = {
    "appium:webDriverAgentUrl": url,
    "appium:platformVersion": target.version,
    "appium:skipLogCapture": true,
    "appium:autoLaunch": false,
    "appium:shouldTerminateApp": false,
  };
  const ready = async () => {
    try {
      const response = await fetch(url + "/status", { signal: AbortSignal.timeout(1200), redirect: "error" });
      const status = (await response.json()).value;
      return response.ok && isReady(status);
    } catch { return false; }
  };
  if (await ready()) return { capabilities };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-wda-"));
  const logfile = path.join(dir, "runner.log");
  log("Starting cached WDA over CoreDevice", logfile);
  const fd = fs.openSync(logfile, "w");
  const child = spawn("xcodebuild", ["test-without-building", "-xctestrun", cached.file,
    "-destination", "id=" + udid], { detached: true, stdio: ["ignore", fd, fd] });
  fs.closeSync(fd);
  await new Promise((resolve, reject) => child.once("spawn", resolve).once("error", reject));
  child.unref();
  const runner = { pid: child.pid, file: cached.file, udid };
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline && child.exitCode === null && !child.signalCode) {
    await delay(500);
    if (await ready()) return { capabilities, runner };
  }
  stopRunner(runner);
  throw new Error(`WDA unavailable. Check device unlock and UI automation approval. See ${logfile}`);
}
