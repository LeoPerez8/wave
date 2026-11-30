import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  WEAK_PROFILE,
  affinityMask,
  emulatorArgs,
  hiddenStartCommand,
  parseProfile,
} from "./weakEmulator.ts";

describe("emulatorArgs", () => {
  it("boots a read-only instance on its own port with the profile's cores, memory and GPU", () => {
    const args = emulatorArgs("wave-marquee", 5560, WEAK_PROFILE);
    assert.deepEqual(args.slice(0, 2), ["-avd", "wave-marquee"]);
    for (const flag of ["-read-only", "-no-window", "-no-snapshot", "-no-boot-anim"])
      assert.ok(args.includes(flag), flag);
    const value = (flag: string) => args[args.indexOf(flag) + 1];
    assert.equal(value("-port"), "5560");
    assert.equal(value("-cores"), String(WEAK_PROFILE.cores));
    assert.equal(value("-memory"), String(WEAK_PROFILE.memoryMb));
    assert.equal(value("-gpu"), WEAK_PROFILE.gpu);
  });

  // A run keeps a song playing (#1559): the instance needs an audio output to play to.
  it("keeps audio, unlike T3's -no-audio boots", () => {
    assert.ok(!emulatorArgs("wave-marquee", 5560, WEAK_PROFILE).includes("-no-audio"));
  });
});

describe("hiddenStartCommand", () => {
  it("starts the emulator in a hidden window, each argument quoted", () => {
    assert.equal(
      hiddenStartCommand("C:\\Sdk\\emulator\\emulator", ["-avd", "wave's", "-port", "5560"]),
      "Start-Process -WindowStyle Hidden -FilePath 'C:\\Sdk\\emulator\\emulator' " +
        "-ArgumentList '-avd','wave''s','-port','5560'",
    );
  });
});

describe("affinityMask", () => {
  it("picks one logical CPU per physical core, from the second core on", () => {
    // Core 0 (CPUs 0 and 1) stays free for the PC; then CPU 2, 4, 6…
    assert.equal(affinityMask(1, 16), 0b100);
    assert.equal(affinityMask(2, 16), 0b10100);
    assert.equal(affinityMask(3, 16), 0b1010100);
  });

  it("refuses more CPUs than the PC can spare", () => {
    assert.throws(() => affinityMask(8, 16), /spare/);
    assert.throws(() => affinityMask(0, 16), /at least one/);
  });
});

describe("parseProfile", () => {
  it("takes the weak profile's values unless an option changes one", () => {
    assert.deepEqual(parseProfile({}), WEAK_PROFILE);
    assert.deepEqual(parseProfile({ "host-cpus": "3", gpu: "host" }), {
      ...WEAK_PROFILE,
      hostCpus: 3,
      gpu: "host",
    });
  });

  it("refuses one host CPU, on which the emulator's own System UI stops responding", () => {
    assert.throws(() => parseProfile({ "host-cpus": "1" }), /at least 2 host CPUs/);
    assert.equal(parseProfile({ "host-cpus": "2" }).hostCpus, 2);
  });

  it("rejects a GPU mode the emulator doesn't have", () => {
    assert.throws(() => parseProfile({ gpu: "fast" }), /GPU/);
  });
});
