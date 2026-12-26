import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const kept: string[] = [];
Object.assign(globalThis, { __keepForDay: kept });
const native = stubModule(`
  export const listeners = new Set();
  export const AppState = {
    addEventListener: (_, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
`);
const [{ keepForDay }, { listeners }] = await loadWithStubs<
  [typeof import("./keepForDay.ts"), { listeners: Set<(state: string) => void> }]
>([import.meta.resolve("./keepForDay.ts"), native], {
  "react-native": native,
  "./sharedQueries": stubModule(`
    const kept = globalThis.__keepForDay;
    export const keepLibraryQuery = ({ key }) => {
      kept.push(key);
      return () => kept.splice(kept.indexOf(key), 1);
    };
  `),
});

test("the new day's queries are kept in place of the old one's, the rest untouched", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(2026, 10, 21, 23) });
  const turns: (() => void)[] = [];
  const free = (count = Infinity) => {
    for (let turn = 0; turn < count && turns.length > 0; turn++) turns.shift()!();
  };
  const queries = () =>
    [`total:${new Date(Date.now()).getDate()}`, "songs"].map((key) => ({ key }) as never);
  const stop = keepForDay(queries, (run) => turns.push(run));
  assert.deepEqual(kept, [], "nothing before a free turn");
  free(1);
  assert.deepEqual(kept, ["total:21"], "one a turn");
  free();
  assert.deepEqual(kept, ["total:21", "songs"]);

  t.mock.timers.setTime(new Date(2026, 10, 22, 7).getTime());
  for (const listener of listeners) listener("active");
  free(1);
  assert.deepEqual(kept, ["total:21", "songs", "total:22"]);
  free();
  assert.deepEqual(kept, ["songs", "total:22"]);

  t.mock.timers.tick(18 * 60 * 60 * 1000);
  free();
  assert.deepEqual(kept, ["songs", "total:23"]);

  stop();
  free();
  assert.deepEqual(kept, []);
  assert.equal(listeners.size, 0);
});
