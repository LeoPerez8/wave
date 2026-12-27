import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  acceptsUpdate,
  apkForChannel,
  followedUpdateChannel,
  goesBackAcrossChannels,
  readBetaTester,
} from "./index.ts";

describe("the update channel a phone follows", () => {
  it("is main until someone turns Beta tester on, on a ti APK too", () => {
    const betaTester = readBetaTester(null);
    assert.equal(followedUpdateChannel({ apkChannel: "ti", betaTester }), "main");
    assert.equal(followedUpdateChannel({ apkChannel: "main", betaTester }), "main");
  });

  it("is the chosen one on an APK from either channel", () => {
    for (const apkChannel of ["ti", "main"]) {
      assert.equal(followedUpdateChannel({ apkChannel, betaTester: readBetaTester("1") }), "ti");
      assert.equal(followedUpdateChannel({ apkChannel, betaTester: readBetaTester("0") }), "main");
    }
  });

  it("is none in a build with no channel, whatever was chosen", () => {
    for (const apkChannel of [null, "", "none"]) {
      assert.equal(followedUpdateChannel({ apkChannel, betaTester: true }), null);
    }
  });

  it("takes an unreadable choice as off", () => {
    assert.equal(readBetaTester("yes"), false);
  });
});

it("only accepts identifiable releases of the followed channel, even on a ti APK", () => {
  const accepts = (offeredVersion: string | null, channel = "main") =>
    acceptsUpdate({ runningVersion: "2.52.0-ti", channel, offeredVersion });
  assert.equal(accepts("2.53.0-ti"), false);
  assert.equal(accepts("2.53.0-ti", "ti"), true);
  assert.equal(accepts("2.53.0"), true);
  assert.equal(accepts("2.34.0"), false);
  assert.equal(accepts(null), false);
  assert.equal(accepts("unknown"), false);
  assert.equal(accepts("2.51.0-ti", "ti"), true);
});

describe("an offer that would take a phone back after it changed channel", () => {
  const left = (offeredVersion: string | null) =>
    goesBackAcrossChannels({ runningVersion: "2.38.0-ti", channel: "main", offeredVersion });

  it("is a stable version below the beta it runs", () => {
    assert.equal(left("2.34.0"), true);
    assert.equal(left("2.38.0"), false);
    assert.equal(left("2.39.0"), false);
  });

  it("leaves no APK to download or offer", () => {
    const apk = (version: string) => ({
      version,
      runtimeVersion: "native-b",
      url: "https://example.test/wave.apk",
      size: 1,
      channel: "main",
      sha256: "0".repeat(64),
    });
    const kept = (latest: ReturnType<typeof apk> | null) =>
      apkForChannel({ runningVersion: "2.38.0-ti", channel: "main", latest });
    assert.equal(kept(apk("2.34.0")), null);
    assert.equal(kept(null), null);
    assert.equal(kept(apk("2.53.0-ti")), null);
    assert.equal(kept({ ...apk("2.53.0-ti"), channel: "ti" }), null);
    const newer = apk("2.39.0");
    assert.equal(kept(newer), newer);
  });

  it("is not a rollback on the channel it already runs", () => {
    assert.equal(
      goesBackAcrossChannels({
        runningVersion: "2.38.0-ti",
        channel: "ti",
        offeredVersion: "2.37.0-ti",
      }),
      false,
    );
  });

  it("isn't guessed from a version it can't read", () => {
    assert.equal(left(null), false);
    assert.equal(
      goesBackAcrossChannels({ runningVersion: null, channel: "main", offeredVersion: "2.34.0" }),
      false,
    );
  });
});
