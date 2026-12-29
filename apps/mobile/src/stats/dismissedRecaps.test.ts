import assert from "node:assert/strict";
import { test } from "node:test";
import { startHomeRecap } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("a legacy open still announces, and a dismissal survives restart for only that period", async () => {
  const storage = new Map([["recaps.opened", '["2026"]']]);
  Object.assign(globalThis, { __recapStorage: storage });
  const [settings] = await loadWithStubs<[typeof import("./dismissedRecaps.ts")]>(
    [new URL("./dismissedRecaps.ts", import.meta.url).href],
    {
      "@/lib/persistedSetting": stubModule(`
        export const persistedSetting = ({key,read,write,synced}) => {
          if (synced) throw Error("dismissals stay local");
          const db = globalThis.__recapStorage;
          return { get: () => read(db.get(key) ?? null), set: value => db.set(key,write(value)) };
        };`),
    },
  );
  const year = { kind: "year", year: 2026 } as const;
  const nextYear = { kind: "year", year: 2027 } as const;
  const visit = (available: (typeof year | typeof nextYear)[]) =>
    startHomeRecap({ available, dismissed: settings.getDismissedRecaps(), visible: true }).period;
  assert.deepEqual(visit([year]), year);
  settings.dismissRecap(year);
  assert.equal(visit([year]), null);
  assert.deepEqual(visit([year, nextYear]), nextYear);
  settings.dismissRecap(nextYear);
  assert.equal(visit([year, nextYear]), null);
  assert.equal(visit([year]), null);
});
