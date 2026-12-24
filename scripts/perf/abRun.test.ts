import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { armOrder, runRounds, type Arm } from "./abRun.ts";

describe("armOrder", () => {
  it("alternates which build goes first, so a drift weighs on both", () => {
    assert.deepEqual([1, 2, 3, 4].map(armOrder), [
      ["A", "B"],
      ["B", "A"],
      ["A", "B"],
      ["B", "A"],
    ]);
  });
});

describe("runRounds", () => {
  it("installs, restores the data, then measures each arm, and flags an arm run on a busy PC", async () => {
    const events: string[] = [];
    let n = 0;
    const runs = await runRounds(2, {
      install: async (arm: Arm) => void events.push(`install ${arm}`),
      restore: async (arm: Arm) => void events.push(`restore ${arm}`),
      measure: async (arm, round) => void events.push(`measure ${arm}${round}`),
      watchLoad: () => {
        n += 1;
        const cores = n === 3 ? 2.5 : 0.2;
        return () => ({ cores, top: [] });
      },
      outFor: (arm, round) => `${arm}-r${round}.jsonl`,
      log: () => {},
    });
    assert.deepEqual(events.slice(0, 3), ["install A", "restore A", "measure A1"]);
    assert.deepEqual(
      runs.map((r) => `${r.arm}${r.round}${r.busy ? " busy" : ""}`),
      ["A1", "B1", "B2 busy", "A2"],
    );
  });
});
