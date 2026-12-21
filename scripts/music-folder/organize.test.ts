import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const python = process.env.PYTHON ?? "python";
const available =
  spawnSync(python, ["-I", "-c", "import mutagen"], { windowsHide: true }).status === 0;

test(
  "locating an unfinished list offline leaves music, backups and journals intact",
  { skip: !available && "needs Python with mutagen" },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "wave-locate-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const folder = join(dir, "Music");
    mkdirSync(folder);
    const bytes = readFileSync(
      new URL(
        "../../packages/kotlin-shared/src/testFixtures/resources/fixtures/lyrics.mp3",
        import.meta.url,
      ),
    );
    const song = join(folder, "Song.mp3");
    const list = join(dir, "old.txt");
    const journal = folder + "-organize-log.jsonl";
    const backup = folder + "-replace-originals";
    mkdirSync(backup);
    writeFileSync(join(backup, "Song.mp3"), bytes);
    writeFileSync(song, bytes);
    writeFileSync(list, "Rock\tA - B\n");
    const move = JSON.stringify({ phase: "move", from: "Rock/A - B.mp3", to: "Song.mp3" });
    writeFileSync(journal, move);
    const guard = join(dir, "offline.mjs");
    writeFileSync(
      guard,
      `
    import net from "node:net";
    import { syncBuiltinESMExports } from "node:module";
    import child from "node:child_process";
    net.Socket.prototype.connect = () => process.exit(41);
    globalThis.fetch = () => process.exit(42);
    const spawn = child.spawnSync;
    child.spawnSync = (cmd, ...args) => cmd === process.env.PYTHON ? spawn(cmd,...args) : process.exit(43);
    syncBuiltinESMExports();
  `,
    );
    const run = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [
          "--import",
          pathToFileURL(guard).href,
          "scripts/music-folder/organize.ts",
          "--folder",
          folder,
          "--locate-list",
          list,
          ...args,
        ],
        {
          windowsHide: true,
          encoding: "utf8",
          timeout: 15000,
          env: { ...process.env, PYTHON: python },
        },
      );
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Song\.mp3/);
    assert.doesNotMatch(result.stdout, /password|username/i);
    assert.equal(run("--apply-moves").status, 1);
    assert.deepEqual(readdirSync(folder), ["Song.mp3"]);
    assert.deepEqual(readFileSync(song), bytes);
    assert.deepEqual(readFileSync(join(backup, "Song.mp3")), bytes);
    assert.equal(readFileSync(journal, "utf8"), move);
  },
);
