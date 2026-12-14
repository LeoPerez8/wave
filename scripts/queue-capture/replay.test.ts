import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("phone database replay reports totals without printing song or session identities", () => {
  const dir = mkdtempSync(join(tmpdir(), "wave-replay-"));
  try {
    const db = new DatabaseSync(join(dir, "WaveQueueCaptures"));
    try {
      db.exec("CREATE TABLE captures (value TEXT NOT NULL)");
      const add = db.prepare("INSERT INTO captures VALUES (?)");
      const row = {
        version: 1,
        platform: "mobile",
        kind: "ordinary",
        phase: "firstPlay",
        sessionId: "private-session",
        seed: { id: "private-song", title: "Private", artists: [] },
        capturedAt: 1,
        elapsedMs: 50,
        accepted: ["private-song"],
        candidates: [],
        tailComplete: true,
        playableTail: "private-song",
        session: {},
        settings: {},
      };
      add.run(JSON.stringify(row));
      add.run(JSON.stringify({ ...row, synthetic: true }));
    } finally {
      db.close();
    }
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./replay.ts", import.meta.url))],
      {
        windowsHide: true,
        encoding: "utf8",
        env: { ...process.env, WAVE_QUEUE_CAPTURE_DIR: dir },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /private-song|private-session/);
    const totals = JSON.parse(result.stdout);
    assert.equal(totals.ordinary.sessions, 1);
    assert.equal(totals.rejected, 1);
    assert.equal(totals.calibration.shortlisted, 0);
    assert.equal(totals.calibration.changedShare.ordinary, null);
    assert.equal(totals.calibration.status, "seed-aware-v2-pending-listening");
    assert.equal(totals.calibration.tailOnly.ordinary.start.batches, 0);
    assert.equal(totals.calibration.clients.mobile.unknown.start.requests.observations, 0);
    assert.equal(
      JSON.parse(readFileSync(join(dir, "replay-report.json"), "utf8")).sessions[0].seed,
      "private-song",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
