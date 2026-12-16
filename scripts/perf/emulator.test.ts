import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FAST_PROFILE,
  WEAK_PROFILE,
  affinityMask,
  emulatorArgs,
  hiddenStartCommand,
  muteCommand,
  muteStep,
  parseProfile,
} from "./emulator.ts";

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

  // A run keeps a song playing (#1559): the instance needs an audio output to play to. The
  // host mutes it in the Windows mixer instead (muteStep).
  it("keeps audio, unlike T3's -no-audio boots", () => {
    assert.ok(!emulatorArgs("wave-marquee", 5560, WEAK_PROFILE).includes("-no-audio"));
  });

  it("drops the audio device when asked, for runs that play nothing", () => {
    assert.ok(
      emulatorArgs("wave-marquee", 5560, WEAK_PROFILE, { audio: false }).includes("-no-audio"),
    );
  });
});

describe("muteCommand", () => {
  it("runs the mixer mute in a hidden PowerShell that reads no profile", () => {
    assert.deepEqual(muteCommand("C:\\wave\\scripts\\perf\\mute-emulators.ps1"), [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      "C:\\wave\\scripts\\perf\\mute-emulators.ps1",
    ]);
  });
});

describe("muteStep", () => {
  const muted = "muted: qemu-system-x86_64 (4321)\r\n";

  it("stops once this instance's qemu session is muted, and says so", () => {
    const step = muteStep(4321, 3, 30, { output: muted });
    assert.equal(step.kind, "muted");
    assert.match(step.kind === "muted" ? step.log : "", /qemu 4321 muted in the Windows mixer/);
  });

  it("tries again while qemu has no audio session yet", () => {
    assert.deepEqual(muteStep(4321, 1, 30, { output: "no emulator audio session found\n" }), {
      kind: "retry",
    });
  });

  // Another session's emulator is muted too, but this one's session isn't there yet.
  it("tries again when only another emulator's session was muted", () => {
    const other = "muted: qemu-system-x86_64 (1234)\n";
    assert.deepEqual(muteStep(4321, 1, 30, { output: other }), { kind: "retry" });
    assert.deepEqual(muteStep(43210, 1, 30, { output: muted }), { kind: "retry" });
  });

  it("tries again after the script fails", () => {
    assert.deepEqual(muteStep(4321, 2, 30, { error: "Add-Type failed" }), { kind: "retry" });
  });

  it("gives up after the last try, saying what the last one found", () => {
    const empty = muteStep(4321, 30, 30, { output: "no emulator audio session found" });
    assert.equal(empty.kind, "gave up");
    assert.match(
      empty.kind === "gave up" ? empty.log : "",
      /qemu 4321 .*not muted after 30 tries.*no emulator audio session found/,
    );
    const failed = muteStep(4321, 30, 30, { error: "Add-Type failed" });
    assert.match(failed.kind === "gave up" ? failed.log : "", /Add-Type failed/);
  });

  it("still takes a mute on the last try", () => {
    assert.equal(muteStep(4321, 30, 30, { output: muted }).kind, "muted");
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

  // The fast profile takes the top cores, so a weak instance beside it shares none.
  it("takes the last cores down for the fast profile", () => {
    assert.equal(affinityMask(4, 16, "high"), 0b0101010100000000);
    assert.equal(affinityMask(4, 16, "high") & affinityMask(2, 16, "low"), 0);
  });

  it("refuses more CPUs than the PC can spare", () => {
    assert.throws(() => affinityMask(8, 16), /spare/);
    assert.throws(() => affinityMask(0, 16), /at least one/);
  });
});

describe("parseProfile", () => {
  it("takes the fast profile unless one is named", () => {
    assert.deepEqual(parseProfile({}), FAST_PROFILE);
    assert.equal(FAST_PROFILE.gpu, "host");
    assert.throws(() => parseProfile({ profile: "slow" }), /Not a profile/);
  });

  it("takes the named profile's values unless an option changes one", () => {
    assert.deepEqual(parseProfile({ profile: "weak" }), WEAK_PROFILE);
    assert.deepEqual(parseProfile({ profile: "weak", "host-cpus": "3", gpu: "host" }), {
      ...WEAK_PROFILE,
      hostCpus: 3,
      gpu: "host",
    });
  });

  it("refuses one host CPU, on which the emulator's own System UI stops responding", () => {
    assert.throws(() => parseProfile({ "host-cpus": "1" }), /at least 2 host CPUs/);
    assert.equal(parseProfile({ profile: "weak", "host-cpus": "2" }).hostCpus, 2);
  });

  it("rejects a GPU mode the emulator doesn't have", () => {
    assert.throws(() => parseProfile({ gpu: "fast" }), /GPU/);
  });
});
