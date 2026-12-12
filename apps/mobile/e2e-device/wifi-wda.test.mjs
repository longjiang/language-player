import test from "node:test";
import assert from "node:assert/strict";
import { isReady, wifiTarget } from "./wifi-wda.mjs";

const device = {
  hardwareProperties: { udid: "target" },
  deviceProperties: { osVersionNumber: "27.2" },
  connectionProperties: { transportType: "localNetwork", tunnelIPAddress: "fd00::1" },
};

test("uses the selected device tunnel, never another UDID or a missing address", () => {
  assert.deepEqual(wifiTarget(device, "target"), { host: "fd00::1", version: "27.2" });
  assert.throws(() => wifiTarget(device, "other"), /mismatch/);
  assert.throws(() => wifiTarget({ ...device, connectionProperties: { transportType: "localNetwork" } }, "target"), /tunnel/);
});

test("leaves USB discovery to Appium", () => {
  assert.equal(wifiTarget({ ...device, connectionProperties: { transportType: "wired" } }, "target"), null);
});

test("recognizes ready Language Player runners on iPadOS and iOS", () => {
  const status = { ready: true, build: { productBundleIdentifier: "ca.zerotohero.go.wda.runner" } };
  for (const name of ["iPadOS", "iOS"]) {
    const response = { ...status, os: { name } };
    assert.ok(isReady(response));
    assert.ok(!isReady({ ...response, ready: false }));
    assert.ok(!isReady({ ...response, build: {} }));
  }
});
