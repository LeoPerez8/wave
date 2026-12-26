import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A setting that waits before it writes (the Home mix's artist profiles wait up to a minute,
// #1530) still reaches storage when Wave leaves the foreground: Android may then kill Wave
// without a word, and what waited would be lost.

type Phone = {
  stored: Map<string, string>;
  appState: ((state: string) => void)[];
  syncWrites: number;
};
const phone: Phone = { stored: new Map(), appState: [], syncWrites: 0 };
Object.assign(globalThis, { __persistedSettingTest: phone });

const [{ onBeforeSyncedSettingChange, persistedSetting, previewSyncedSetting }] =
  await loadWithStubs<[typeof import("./persistedSetting.ts")]>(
    [import.meta.resolve("./persistedSetting.ts")],
    {
      "expo-sqlite/kv-store": stubModule(
        `const phone = globalThis.__persistedSettingTest;
       export const Storage = {
         getItemSync: key => phone.stored.get(key) ?? null,
         setItemSync: (key, value) => { phone.syncWrites++; phone.stored.set(key, value); },
         removeItemSync: key => { phone.stored.delete(key); },
         setItem: async (key, value) => { phone.stored.set(key, value); },
         removeItem: async key => { phone.stored.delete(key); },
       };`,
      ),
      "react-native": stubModule(
        `const phone = globalThis.__persistedSettingTest;
       export const AppState = {
         addEventListener: (_event, listener) => {
           phone.appState.push(listener);
           return { remove: () => {} };
         },
       };`,
      ),
    },
  );

const leaveWave = () => {
  for (const listener of phone.appState) listener("background");
};

test("a write waiting for its delay is made when Wave goes to the background", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const profiles = persistedSetting<string>({
    key: "test.profiles",
    read: (stored) => stored ?? "",
    write: (value) => value,
    persistDelayMs: 10_000,
    persistMaxDelayMs: 60_000,
  });
  profiles.set("Amber Ainsley: indie");
  t.mock.timers.tick(5_000);
  assert.equal(phone.stored.get("test.profiles"), undefined);
  leaveWave();
  assert.equal(phone.stored.get("test.profiles"), "Amber Ainsley: indie");
});

test("a write already made isn't made again when Wave leaves", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const profiles = persistedSetting<string>({
    key: "test.written",
    read: (stored) => stored ?? "",
    write: (value) => value,
    persistDelayMs: 10_000,
  });
  profiles.set("first");
  t.mock.timers.tick(10_000);
  assert.equal(phone.stored.get("test.written"), "first");
  phone.stored.set("test.written", "changed elsewhere");
  leaveWave();
  assert.equal(phone.stored.get("test.written"), "changed elsewhere");
});

test("a setting written off the thread is shown at once and stored after, never with a synchronous write", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const syncWrites = phone.syncWrites;
  let stringified = 0;
  const mixes = persistedSetting<string>({
    key: "test.mixes",
    read: (stored) => stored ?? "",
    write: (value) => {
      stringified++;
      return value;
    },
    asyncWrite: true,
  });
  let told = 0;
  mixes.subscribe(() => told++);
  mixes.set("first");
  mixes.set("second");
  assert.equal(mixes.get(), "second");
  assert.equal(told, 2);
  assert.equal(stringified, 0, "set doesn't stringify on the caller's turn");
  assert.equal(phone.stored.get("test.mixes"), undefined);
  t.mock.timers.tick(0);
  await Promise.resolve();
  assert.equal(stringified, 1, "changes in one turn are written once");
  assert.equal(phone.stored.get("test.mixes"), "second");
  assert.equal(phone.syncWrites, syncWrites);
});

test("a change made here during a preview ends it and is kept", () => {
  const gradient = persistedSetting<string>({
    key: "test.gradient",
    synced: true,
    read: (stored) => stored ?? "off",
    write: (value) => value,
  });
  previewSyncedSetting("test.gradient", "primary");
  assert.equal(gradient.get(), "primary");
  assert.equal(phone.stored.get("test.gradient"), undefined);
  gradient.set("on");
  assert.equal(gradient.get(), "on");
  assert.equal(phone.stored.get("test.gradient"), "on");
  previewSyncedSetting("test.gradient", undefined);
  assert.equal(gradient.get(), "on");
});

test("setting the value a preview already shows changes nothing and keeps the preview", () => {
  const glow = persistedSetting<string>({
    key: "test.glow",
    synced: true,
    read: (stored) => stored ?? "off",
    write: (value) => value,
  });
  const before: string[] = [];
  onBeforeSyncedSettingChange((key) => before.push(key));
  previewSyncedSetting("test.glow", "on");
  glow.set("on");
  assert.deepEqual(before, [], "no option changed, so the previewed Look isn't kept");
  assert.equal(phone.stored.get("test.glow"), undefined);
  previewSyncedSetting("test.glow", undefined);
  assert.equal(glow.get(), "off");
  glow.set("on");
  assert.deepEqual(before, ["test.glow"]);
});

test("a write waiting for its delay is made when asked, once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const files = persistedSetting<string>({
    key: "test.files",
    read: (stored) => stored ?? "",
    write: (value) => value,
    asyncWrite: true,
    persistDelayMs: 1_500,
  });
  files.set("one.mp3");
  await files.flush();
  assert.equal(phone.stored.get("test.files"), "one.mp3");
  phone.stored.delete("test.files");
  t.mock.timers.tick(10_000);
  await files.flush();
  assert.equal(phone.stored.get("test.files"), undefined);
});
