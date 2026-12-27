import assert from "node:assert/strict";
import { it } from "node:test";
import type { UpdatePass } from "@wave/core";
import { createUpdatePassRunner } from "./updatePassRunner.ts";

const NOW = Date.UTC(2026, 10, 18);
const DAY = 86_400_000;
const APK = "https://wave-updates.leonardolp2424.workers.dev/v1/apk?channel=ti";
const passFor = (expiresAt: number): UpdatePass => ({
  pass: `1.${expiresAt / 1000}.${"A".repeat(86)}`,
  expiresAt,
});
const PASS = passFor(NOW + 30 * DAY);
const NO_PASS = { "expo-channel-name": "ti", "wave-update-pass": "none" };

it("clears a previous account's credentials and discards its late pass", async () => {
  const previous = Promise.withResolvers<UpdatePass>();
  let calls = 0;
  let stored: { account: string; pass: UpdatePass } | null = null;
  let expoHeaders: Readonly<Record<string, string>> | null = null;
  const runner = createUpdatePassRunner({
    now: () => NOW,
    requestPass: () => (++calls === 1 ? previous.promise : Promise.resolve(PASS)),
    kept: {
      get: () => stored,
      set: (value) => (stored = value),
    },
    apkChannel: "ti",
    followedChannel: () => "ti",
    passesAccepted: true,
    setExpoHeaders: (headers) => (expoHeaders = headers),
    warn: assert.fail,
  });

  runner.accountChanged("first");
  const first = runner.refresh();
  runner.accountChanged("second");
  previous.resolve(passFor(NOW + 29 * DAY));
  await first;
  assert.equal(stored, null);
  assert.deepEqual(runner.headersFor(APK), {});
  assert.deepEqual(expoHeaders, NO_PASS);
  await runner.refresh();
  assert.deepEqual(runner.headersFor(APK), { "wave-update-pass": PASS.pass });

  await runner.withExpoHeaders(async () => {
    assert.deepEqual(expoHeaders, { "expo-channel-name": "ti", "wave-update-pass": PASS.pass });
    runner.accountChanged(null);
    assert.deepEqual(expoHeaders, NO_PASS);
    assert.equal(stored, null);
    assert.deepEqual(runner.headersFor(APK), {});
  });
});

it("keeps a usable pass through sync failures, then stops sending it at expiration", async () => {
  let now = NOW + 15 * DAY;
  let calls = 0;
  let stored: { account: string; pass: UpdatePass } | null = { account: "first", pass: PASS };
  const runner = createUpdatePassRunner({
    now: () => now,
    requestPass: async () => {
      if (++calls === 1) throw new Error("Sync is unavailable");
      return { pass: null };
    },
    kept: {
      get: () => stored,
      set: (value) => (stored = value),
    },
    apkChannel: "ti",
    followedChannel: () => "ti",
    passesAccepted: true,
    setExpoHeaders: () => {},
    warn: assert.fail,
  });

  runner.accountChanged("first");
  await Promise.all([runner.refresh(), runner.refresh()]);
  assert.equal(calls, 1);
  await runner.refresh();
  assert.equal(calls, 1);
  assert.deepEqual(runner.headersFor(APK), { "wave-update-pass": PASS.pass });
  assert.deepEqual(runner.headersFor(APK.replace("/apk?", "/notes?")), {
    "wave-update-pass": PASS.pass,
  });
  for (const other of [
    APK.replace("https:", "http:"),
    APK.replace(".dev/", ".dev.other.test/"),
    APK.replace("/v1/apk?", "/v1/assets?"),
  ]) {
    assert.deepEqual(runner.headersFor(other), {});
  }
  now = PASS.expiresAt;
  await runner.refresh();
  assert.equal(calls, 2);
  assert.deepEqual(runner.headersFor(APK), {});
  assert.equal(stored, null);
});

it("checks for updates on an older APK without giving Expo or the logs the pass", async () => {
  const warnings: string[] = [];
  const overrides: Readonly<Record<string, string>>[] = [];
  const runner = createUpdatePassRunner({
    now: () => NOW,
    requestPass: async () => PASS,
    kept: { get: () => null, set: () => {} },
    apkChannel: "main",
    followedChannel: () => "main",
    passesAccepted: true,
    setExpoHeaders: (headers) => {
      if (headers === null) return;
      overrides.push(headers);
      throw new Error(`Raw Expo exception: ${PASS.pass}`);
    },
    warn: (message) => warnings.push(message),
  });
  runner.accountChanged("first");
  await runner.refresh();
  assert.equal(await runner.withExpoHeaders(async () => "found"), "found");
  assert.equal(await runner.withExpoHeaders(async () => "downloaded"), "downloaded");
  assert.ok(overrides.every((headers) => headers["wave-update-pass"] === "none"));
  assert.deepEqual(new Set(warnings), new Set(["Could not set Expo update request headers"]));
  assert.deepEqual(runner.headersFor(APK), { "wave-update-pass": PASS.pass });
});

it("clears Expo headers and keeps a safe error code when a download fails", async () => {
  let expoHeaders: Readonly<Record<string, string>> | null = null;
  const runner = createUpdatePassRunner({
    now: () => NOW,
    requestPass: async () => PASS,
    kept: { get: () => null, set: () => {} },
    apkChannel: "ti",
    followedChannel: () => "ti",
    passesAccepted: true,
    setExpoHeaders: (headers) => (expoHeaders = headers),
    warn: assert.fail,
  });
  runner.accountChanged("first");
  await runner.refresh();
  await assert.rejects(
    runner.withExpoHeaders(async () => {
      assert.deepEqual(expoHeaders, { "expo-channel-name": "ti", "wave-update-pass": PASS.pass });
      throw Object.assign(new Error(PASS.pass), { code: "ERR_DOWNLOAD" });
    }),
    (error: unknown) => {
      assert.equal(
        error instanceof Error ? error.message : null,
        "Expo update request failed (ERR_DOWNLOAD)",
      );
      assert.equal(
        error && typeof error === "object" ? "code" in error && error.code : null,
        "ERR_DOWNLOAD",
      );
      assert.equal(error instanceof Error && error.message.includes(PASS.pass), false);
      return true;
    },
  );
  assert.deepEqual(expoHeaders, NO_PASS);
});

/** A signed-out phone on a `main` APK, and the headers in Expo's override, null for the APK's own. */
const onMainApk = ({ overridable = true } = {}) => {
  const phone = {
    follows: "main" as "ti" | "main" | null,
    expoHeaders: null as Readonly<Record<string, string>> | null,
  };
  const runner = createUpdatePassRunner({
    now: () => NOW,
    requestPass: async () => PASS,
    kept: { get: () => null, set: () => {} },
    apkChannel: "main",
    followedChannel: () => phone.follows,
    passesAccepted: true,
    setExpoHeaders: (headers) => {
      if (headers !== null && !overridable) throw new Error("Invalid override");
      phone.expoHeaders = headers;
    },
    warn: () => {},
  });
  return { phone, runner };
};

it("never lets Expo fall back to its saved ti override when the channel is unknown", async () => {
  const { phone, runner } = onMainApk();
  phone.follows = "ti";
  runner.channelChanged();
  phone.follows = null;
  await assert.rejects(
    runner.withExpoHeaders(async () => phone.expoHeaders),
    /channel/,
  );
});

const TI = NO_PASS;
const MAIN = { ...TI, "expo-channel-name": "main" };

it("asks the followed channel with no pass, and goes on naming it after the request", async () => {
  const { phone, runner } = onMainApk();
  await runner.withExpoHeaders(async () => assert.deepEqual(phone.expoHeaders, MAIN));
  phone.follows = "ti";
  runner.channelChanged();
  // The next cold start reads it to pick which downloaded bundle may open.
  assert.deepEqual(phone.expoHeaders, TI);
  await runner.withExpoHeaders(async () => assert.deepEqual(phone.expoHeaders, TI));
  assert.deepEqual(phone.expoHeaders, TI);

  runner.accountChanged("first");
  await runner.refresh();
  await runner.withExpoHeaders(async () =>
    assert.deepEqual(phone.expoHeaders, { ...TI, "wave-update-pass": PASS.pass }),
  );
  assert.deepEqual(phone.expoHeaders, TI, "the pass isn't left behind");

  phone.follows = "main";
  runner.channelChanged();
  assert.deepEqual(phone.expoHeaders, MAIN);
});

it("names the followed channel even when it is the APK's, as the other channel's APK may replace it", async () => {
  const { phone, runner } = onMainApk();
  runner.channelChanged();
  assert.deepEqual(phone.expoHeaders, MAIN);
  await runner.withExpoHeaders(async () => {});
  assert.deepEqual(phone.expoHeaders, MAIN);
});

it("leaves the new channel in place when a request of the old one ends after the change", async () => {
  const { phone, runner } = onMainApk();
  runner.accountChanged("first");
  await runner.refresh();
  await runner.withExpoHeaders(async () => {
    phone.follows = "ti";
    runner.channelChanged();
  });
  assert.deepEqual(phone.expoHeaders, TI);
});

it("fails a request rather than ask the APK's channel when it can't name the followed one", async () => {
  const { phone, runner } = onMainApk({ overridable: false });
  phone.follows = "ti";
  runner.channelChanged();
  await assert.rejects(runner.withExpoHeaders(async () => assert.fail("asked the wrong channel")));
  phone.follows = "main";
  runner.channelChanged();
  assert.equal(await runner.withExpoHeaders(async () => "asked"), "asked");
});

it("sends a service that isn't Wave's the followed channel and no pass", async () => {
  const seen: unknown[] = [];
  const runner = createUpdatePassRunner({
    now: () => NOW,
    requestPass: async () => PASS,
    kept: { get: () => null, set: () => {} },
    apkChannel: "main",
    followedChannel: () => "ti",
    passesAccepted: false,
    setExpoHeaders: (headers) => seen.push(headers),
    warn: assert.fail,
  });
  runner.accountChanged("first");
  await runner.refresh();
  await runner.withExpoHeaders(async () => {});
  for (const headers of seen) assert.deepEqual(headers, TI);
});
