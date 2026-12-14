import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, describe, it } from "node:test";

import { adbDevice, listDevices } from "./adb.ts";

// An `adb` that answers and exits without reading its input, as `adb devices` does.
describe("adb", () => {
  const dir = mkdtempSync(join(tmpdir(), "wave-adb-"));
  const path = process.env.PATH;
  before(() => {
    const adb = join(dir, "adb");
    writeFileSync(
      adb,
      '#!/bin/sh\nprintf "List of devices attached\\nemulator-5554\\tdevice\\n"\n',
    );
    chmodSync(adb, 0o755);
    process.env.PATH = `${dir}${delimiter}${path ?? ""}`;
  });
  after(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads the answer of an adb that exits before its input is written", async () => {
    for (let i = 0; i < 20; i++)
      assert.deepEqual(await listDevices(), [{ serial: "emulator-5554", state: "device" }]);
  });

  it("stops on a phone that refuses injected touches, naming the setting (MIUI, #1550)", async () => {
    // What Xiaomi's MIUI answers `input tap` with until "USB debugging (Security settings)" is on.
    const refusing = mkdtempSync(join(tmpdir(), "wave-adb-miui-"));
    writeFileSync(
      join(refusing, "adb"),
      "#!/bin/sh\necho \"Exception occurred while executing 'tap':\" >&2\n" +
        'echo "java.lang.SecurityException: Injecting input events requires the caller (or the source of the instrumentation, if any) to have the INJECT_EVENTS permission." >&2\nexit 255\n',
    );
    chmodSync(join(refusing, "adb"), 0o755);
    process.env.PATH = `${refusing}${delimiter}${path ?? ""}`;
    try {
      await assert.rejects(
        adbDevice("192.168.15.65:39749").shell("input tap 1 2"),
        /USB debugging \(Security settings\)/,
      );
    } finally {
      process.env.PATH = `${dir}${delimiter}${path ?? ""}`;
      rmSync(refusing, { recursive: true, force: true });
    }
  });

  it("reads it when the input is too big to write before adb exits", async () => {
    const output = await adbDevice("emulator-5554").shell("true", "x".repeat(4 * 1024 * 1024));
    assert.match(output, /emulator-5554/);
  });
});
