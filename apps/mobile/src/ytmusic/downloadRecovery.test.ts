import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { LibraryChange } from "@wave/core";
import { stubModule } from "../perf/reactCompilerBuilds.ts";
import { createDownloadRecovery } from "./downloadRecovery.ts";

const done = (id: string, generation = 1) => ({
  id,
  generation,
  phase: "completed",
  acknowledged: true,
});

test("a finished run cleans up once, with no reads for each landed song or repeated poll", async () => {
  let version = 0;
  let reads = 0;
  const recovery = createDownloadRecovery({
    version: () => String(version),
    edits: () => "0",
    read: async () => {
      reads++;
      return ["gone"];
    },
    forget: async () => true,
  });
  for (let i = 1; i <= 50; i++) {
    version++;
    await recovery([done("gone"), done(String(i))], true);
  }
  assert.equal(reads, 0);
  const jobs = [done("gone"), done("kept")];
  assert.deepEqual(await recovery(jobs, false), [done("kept")]);
  await recovery(jobs, false);
  assert.equal(reads, 1);
  version++;
  await recovery(jobs, false);
  assert.equal(reads, 2, "a later Library deletion is checked");
});

test("a Library change during recovery discards the old read and a failed read can retry", async () => {
  let version = 1;
  let fail = true;
  let forgets = 0;
  const recovery = createDownloadRecovery({
    version: () => String(version),
    edits: () => "0",
    read: async () => {
      if (fail) throw new Error("read failed");
      if (version === 1) version++;
      return ["gone"];
    },
    forget: async (_id: string, generation: number) => {
      assert.equal(generation, 7);
      forgets++;
      return true;
    },
  });
  const jobs = [done("gone", 7)];
  await assert.rejects(recovery(jobs, false), /read failed/);
  fail = false;
  assert.deepEqual(await recovery(jobs, false), jobs);
  assert.equal(forgets, 0, "a stale answer cannot remove the download");
  assert.deepEqual(await recovery(jobs, false), []);
  assert.equal(forgets, 1);
});

test("a Library edit during a run cleans up at once; the run's own landings wait for its end", async () => {
  let version = 0;
  let edits = 0;
  let reads = 0;
  const recovery = createDownloadRecovery({
    version: () => String(version),
    edits: () => String(edits),
    read: async () => {
      reads++;
      return ["deleted"];
    },
    forget: async () => true,
  });
  const jobs = [done("deleted"), done("kept")];
  // A held queue (waiting for Wi-Fi) keeps the run going; songs land meanwhile.
  version++;
  await recovery(jobs, true);
  assert.equal(reads, 0);
  // The owner deletes a downloaded song from the Library.
  version++;
  edits++;
  assert.deepEqual(await recovery(jobs, true), [done("kept")]);
  assert.equal(reads, 1);
  // More landings don't read again until the run ends.
  version++;
  await recovery(jobs, true);
  assert.equal(reads, 1);
});

test("an edit with nothing to clean up still leaves the run's later landings alone", async () => {
  let version = 0;
  let edits = 0;
  let reads = 0;
  const recovery = createDownloadRecovery({
    version: () => String(version),
    edits: () => String(edits),
    read: async () => {
      reads++;
      return [];
    },
    forget: async () => true,
  });
  edits++;
  await recovery([], true);
  version++;
  await recovery([done("landed")], true);
  assert.equal(reads, 0);
});

const loadLibraryScan = async () => {
  const changes: LibraryChange[] = [];
  const stubs: Record<string, string> = {
    "@/lib/timing": stubModule(
      "export const registerTimingBackground = () => {}; export const timingBackgroundChanged = () => {};",
    ),
    "@/lib/stepped": stubModule(
      "export const namedWork = () => (x) => x; export const runSteps = () => {};",
    ),
    "@/lib/backgroundWork": stubModule(
      "export const inSlice = (_name, fn) => fn(); export const startupTurnEffect = null; export const scanTurnEffect = null;",
    ),
    "@/log/appLog": stubModule("export const appLog = () => {};"),
    "@/native/waveNative": stubModule("export const argbToHex = () => '#000000';"),
    "@/settings/skipVoiceNotes": stubModule("export const skipVoiceNotes = () => false;"),
    "@/updates/runningVersion": stubModule("export const RUNNING_VERSION = '1.0.0';"),
    "./downloadPolicy": stubModule("export const refreshDownloadPolicy = null;"),
    "./fileDeletions": stubModule("export const finishFileDeletions = () => null;"),
    "./startupJobs": stubModule(
      "export const readScanIndex = () => null; export const saveScanBatch = () => null; export const scanSaveSlice = () => 1; export const meterScan = () => null; export const finishScanIndex = () => null; export const forgetSkippedFiles = () => null; export const skipVoiceNoteFiles = () => null;",
    ),
    "./libraryChanges": stubModule(
      `export const publishLibraryChange = (change) => globalThis.__downloadRecoveryTestChanges.push(change);
       export const publishSavedStars = () => {};
       export const publishScanFinished = () => {};`,
    ),
    "./LibraryStore": stubModule("export const LibraryStore = {};"),
    "./NativeScanner": stubModule("export const NativeScanner = {};"),
    "./scanChanges": stubModule(
      "export const scanBatchChange = () => ({ kind: 'tracks' }); export const scanAddedChanges = () => [scanBatchChange()];",
    ),
  };
  Object.assign(globalThis, { __downloadRecoveryTestChanges: changes });
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const stub = stubs[specifier];
      if (stub !== undefined) return { url: stub, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  try {
    const scan = (await import(
      `${new URL("../library/LibraryScan.ts", import.meta.url).href}?t=${Date.now()}`
    )) as typeof import("../library/LibraryScan.ts");
    return { scan, changes };
  } finally {
    hooks.deregister();
  }
};

test("linking downloaded playlist entries coalesces recovery until run end while user edits trigger mid-run", async () => {
  const { scan, changes } = await loadLibraryScan();
  let reads = 0;
  const recovery = createDownloadRecovery({
    version: () => String(scan.libraryVersion.get()),
    edits: () => String(scan.libraryEditsVersion()),
    read: async () => {
      reads++;
      return ["gone"];
    },
    forget: async () => true,
  });

  const startEdits = scan.libraryEditsVersion();
  const startVersion = scan.libraryVersion.get();

  // Landing and linking a batch of downloaded songs during an active run must not bump editsVersion.
  for (let i = 1; i <= 5; i++) {
    scan.songsLanded([i]);
    scan.downloadEntriesLinked();
    await recovery([done("gone"), done(String(i))], true);
  }
  assert.equal(scan.libraryEditsVersion(), startEdits);
  assert.ok(scan.libraryVersion.get() > startVersion);
  assert.equal(reads, 0);
  assert.ok(changes.some((change) => change.kind === "playlists" && change.burst === true));

  // Once the download run finishes, recovery runs once.
  scan.songsLanded([], { last: true });
  const remaining = await recovery([done("gone"), done("kept")], false);
  assert.deepEqual(remaining, [done("kept")]);
  assert.equal(reads, 1);

  // A user edit (deletion/scan) during a new active run bumps editsVersion and triggers mid-run recovery.
  scan.libraryEdited([99]);
  assert.equal(scan.libraryEditsVersion(), startEdits + 1);
  await recovery([done("gone"), done("kept")], true);
  assert.equal(reads, 2);
});
