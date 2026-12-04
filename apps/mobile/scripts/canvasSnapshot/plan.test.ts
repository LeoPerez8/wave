import assert from "node:assert/strict";
import { test } from "node:test";

import { snapshotInfo, snapshotSource } from "./plan.ts";

const windows = {
  platform: "win32",
  env: { APPDATA: "C:\\Users\\owner\\AppData\\Roaming" },
  home: "C:\\Users\\owner",
} as const;

test("on Windows the source is the desktop app's wave.db under %APPDATA%\\Wave", () => {
  assert.equal(
    snapshotSource({ ...windows, args: [] }),
    "C:\\Users\\owner\\AppData\\Roaming\\Wave\\wave.db",
  );
});

test("on Windows without APPDATA the source falls back to the roaming folder under home", () => {
  assert.equal(
    snapshotSource({ ...windows, env: {}, args: [] }),
    "C:\\Users\\owner\\AppData\\Roaming\\Wave\\wave.db",
  );
});

test("on Linux the source follows XDG_CONFIG_HOME, else ~/.config/Wave", () => {
  const linux = { platform: "linux", home: "/home/owner", args: [] } as const;
  assert.equal(snapshotSource({ ...linux, env: {} }), "/home/owner/.config/Wave/wave.db");
  assert.equal(
    snapshotSource({ ...linux, env: { XDG_CONFIG_HOME: "/data/config" } }),
    "/data/config/Wave/wave.db",
  );
});

test("on macOS the source is under Application Support", () => {
  assert.equal(
    snapshotSource({ platform: "darwin", env: {}, home: "/Users/owner", args: [] }),
    "/Users/owner/Library/Application Support/Wave/wave.db",
  );
});

test("WAVE_DATA_DIR moves the desktop app's data, so the source follows it", () => {
  assert.equal(
    snapshotSource({ ...windows, env: { ...windows.env, WAVE_DATA_DIR: "D:\\wave" }, args: [] }),
    "D:\\wave\\wave.db",
  );
});

test("--from <path> wins over the desktop app's path", () => {
  assert.equal(
    snapshotSource({ ...windows, args: ["--from", "D:\\backup\\old.db"] }),
    "D:\\backup\\old.db",
  );
  assert.equal(
    snapshotSource({ ...windows, args: ["--from=D:\\backup\\old.db"] }),
    "D:\\backup\\old.db",
  );
});

test("--from without a path, or an unknown argument, is an error", () => {
  assert.throws(() => snapshotSource({ ...windows, args: ["--from"] }), /--from needs a path/);
  assert.throws(
    () => snapshotSource({ ...windows, args: ["--to", "x"] }),
    /Unknown argument: --to/,
  );
});

test("snapshot.json holds the copy's date and its source", () => {
  const info = snapshotInfo({ copiedAt: new Date("2026-12-03T22:00:00Z"), source: "C:\\w.db" });
  assert.deepEqual(JSON.parse(info), { copiedAt: "2026-12-03T22:00:00.000Z", source: "C:\\w.db" });
  assert.ok(info.endsWith("\n"));
});
