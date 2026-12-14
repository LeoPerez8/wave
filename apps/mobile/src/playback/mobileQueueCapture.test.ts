import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { parseQueueCaptures, type QueueCapture } from "@wave/client";
import { createCaptureWriter, captureCandidates } from "./mobileQueueCapture.ts";

test("phone exports selection evidence in order across free turns, including a cold cache", async () => {
  const db = new DatabaseSync(":memory:");
  let turns = 0;
  let time = 0;
  const write = createCaptureWriter(
    async () => ({
      execAsync: async (sql) => db.exec(sql),
      runAsync: async (sql, value) => db.prepare(sql).run(value),
    }),
    async () => {
      turns++;
    },
    () => time++,
  );
  const row: QueueCapture = {
    version: 1,
    platform: "mobile",
    kind: "ordinary",
    phase: "start",
    sessionId: "s",
    capturedAt: 1,
    elapsedMs: 10,
    seed: { id: "1", title: "a", artists: [] },
    session: { used: Array.from({ length: 100 }, (_, i) => String(i)) },
    playableTail: "1",
    tailComplete: true,
    settings: {},
    accepted: ["2"],
    candidates: [],
  };
  const song = {
    trackId: "2",
    score: 1,
    source: "library" as const,
    artists: [],
    genre: null,
    style: null,
    song: null,
    radio: null,
  };
  let profiles = new Map<string, { energy: number }>();
  const candidates = captureCandidates(
    { seed: [song], liked: [] },
    { seed: [], liked: [song] },
    { moodFeatures: new Map(), libraryMoodFeatures: profiles },
  );
  profiles = new Map([["2", { energy: 1 }]]);
  let visited = 0;
  function* tailSearch() {
    for (let i = 0; i < 100; i++) {
      visited++;
      yield;
    }
    return song;
  }
  const first = write({ ...row, candidates, tailSearch: tailSearch() });
  const second = write({ ...row, phase: "progress", accepted: [], reached: ["1", "2"] });
  assert.equal(turns, 0);
  assert.equal(visited, 0);
  await Promise.all([first, second]);
  assert.equal(visited, 100);
  assert.ok(turns > 20);
  const { captures } = parseQueueCaptures(
    db
      .prepare("SELECT value FROM captures ORDER BY id")
      .all()
      .map((r) => r.value)
      .join("\n"),
  );
  assert.deepEqual(
    captures.map((r) => r.phase),
    ["start", "progress"],
  );
  assert.deepEqual(captures[0]!.session, row.session);
  assert.deepEqual(
    captures[0]!.candidates.map((c) => [c.priority, c.pool, c.features, c.snapshot]),
    [
      [0, "seed", {}, song],
      [1, "liked", {}, song],
    ],
  );
  db.close();
});
