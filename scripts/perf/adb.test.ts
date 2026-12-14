import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adbDevice, listDevices } from "./adb.ts";

// Use a real child and pipe on both platforms. A shell script named adb on PATH
// can fall through to the installed adb.exe on Windows.
const fake = (source: string) => [process.execPath, "-e", source, "--"] as const;
const listing = fake('console.log("List of devices attached\\nemulator-5554\\tdevice")');

describe("adb", () => {
  it("reads the answer of an adb that exits before its input is written", async () => {
    for (let i = 0; i < 20; i++)
      assert.deepEqual(await listDevices(listing), [{ serial: "emulator-5554", state: "device" }]);
  });

  it("stops on a phone that refuses injected touches, naming the setting (MIUI, #1550)", async () => {
    const refusing = fake(
      'console.error("java.lang.SecurityException: Injecting input events requires INJECT_EVENTS permission.");process.exitCode=255',
    );
    await assert.rejects(
      adbDevice("test-device", refusing).shell("input tap 1 2"),
      /USB debugging \(Security settings\)/,
    );
  });

  it("reads it when the input is too big to write before adb exits", async () => {
    const output = await adbDevice("emulator-5554", listing).shell(
      "true",
      "x".repeat(4 * 1024 * 1024),
    );
    assert.match(output, /emulator-5554/);
  });
});
