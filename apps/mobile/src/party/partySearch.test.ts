import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_SEARCHES, SEARCH_ALLOWANCE, type SearchAllowance } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("guest searches take the owner's last slot once and never wait past exhaustion", async () => {
  let held: SearchAllowance = {
    ...NO_SEARCHES,
    searchesAt: Array(SEARCH_ALLOWANCE - 1).fill(Date.now()),
  };
  Object.assign(globalThis, {
    testPartySlots: {
      get: () => held,
      set: (next: SearchAllowance) => {
        held = next;
      },
    },
  });
  const [allowance] = await loadWithStubs<[typeof import("../ytmusic/searchAllowance.ts")]>(
    [import.meta.resolve("../ytmusic/searchAllowance.ts")],
    {
      "@/lib/persistedSetting": stubModule(
        "export const persistedSetting=()=>globalThis.testPartySlots",
      ),
      "@/log/appLog": stubModule("export const appLog=()=>{}"),
    },
  );
  assert.deepEqual(
    await Promise.all([allowance.tryPartySearchTurn(), allowance.tryPartySearchTurn()]),
    [true, false],
  );
  assert.equal(held.searchesAt.length, SEARCH_ALLOWANCE);
  assert.equal(allowance.searchAllowanceSnapshot().waiting.length, 0);
});
