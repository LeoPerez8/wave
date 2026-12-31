import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const reads: { resolve: (recap: unknown) => void; reject: () => void }[] = [];
Object.assign(globalThis, { __recapReads: reads });
const [{ prepareRecap, preparedRecap }] = await loadWithStubs<
  [typeof import("./preparedRecap.ts")]
>([import.meta.resolve("./preparedRecap.ts")], {
  "@/library/runtime": stubModule(`
    export const appRuntime = { runPromise: () => new Promise((resolve, reject) =>
      globalThis.__recapReads.push({ resolve, reject })) };`),
  "./Stats": stubModule("export const Stats = { use: (read) => read };"),
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const december = { kind: "month", year: 2026, month: 12 } as const;

test("the announced Recap is read once and is there for its own screen only", async () => {
  prepareRecap(december);
  prepareRecap(december);
  assert.equal(reads.length, 1);
  assert.equal(preparedRecap("2026-12"), undefined);
  reads[0]!.reject();
  await settled();
  prepareRecap(december);
  assert.equal(reads.length, 2, "a read that failed is tried again");
  const recap = { period: december };
  reads[1]!.resolve(recap);
  await settled();
  const { recapId } = await import("@wave/core");
  assert.equal(preparedRecap(recapId(december)), recap);
  assert.equal(preparedRecap(recapId({ kind: "year", year: 2026 })), undefined);
  prepareRecap(december);
  assert.equal(reads.length, 2);
});
