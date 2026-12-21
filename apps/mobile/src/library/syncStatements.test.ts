import assert from "node:assert/strict";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite/driver";
import type { SQLiteBindParams, SQLiteDatabase } from "expo-sqlite";

import { syncStatements } from "./syncStatements.ts";

const fixture = (wrote?: () => void) => {
  const counts = { prepared: 0, finalized: 0, live: 0, peak: 0, runs: 0, resets: 0 };
  const bySql = new Map<string, number>();
  const hooks: { onRead?: () => void; onRun?: () => void; onFinalize?: () => void } = {};
  const db = drizzle(
    syncStatements(
      {
        prepareSync(source: string) {
          bySql.set(source, (bySql.get(source) ?? 0) + 1);
          counts.prepared++;
          counts.peak = Math.max(counts.peak, ++counts.live);
          let finalized = false;
          let active = false;
          const run = (params: SQLiteBindParams, raw: boolean) => {
            assert.ok(!finalized && !active, "cannot execute a finalized or busy statement");
            assert.ok(Array.isArray(params));
            active = true;
            counts.runs++;
            hooks.onRun?.();
            const row = () => {
              hooks.onRead?.();
              assert.ok(!finalized && active, "cursor stays open while reading");
              return raw ? params : { value: params[0] };
            };
            return {
              lastInsertRowId: 42,
              changes: 1,
              getFirstSync: row,
              getAllSync: () => [row()],
              resetSync: () => {
                assert.ok(!finalized && active);
                active = false;
                counts.resets++;
              },
            };
          };
          return {
            executeSync: (params: SQLiteBindParams) => run(params, false),
            executeForRawResultSync: (params: SQLiteBindParams) => run(params, true),
            finalizeSync: () => {
              assert.ok(!finalized, "finalized once");
              finalized = true;
              counts.finalized++;
              counts.live--;
              hooks.onFinalize?.();
            },
          };
        },
      } as unknown as SQLiteDatabase,
      wrote,
    ),
  );
  return { db, counts, bySql, hooks };
};

test("500 transactions reuse their writes and reads and finalize the least recently used SQL", () => {
  const { db, counts, bySql } = fixture();
  for (let i = 0; i < 500; i++) {
    db.transaction((tx) => {
      assert.deepEqual(tx.run(sql`insert into plays values (${i})`), {
        changes: 1,
        lastInsertRowId: 42,
      });
      assert.deepEqual(tx.get(sql`select ${i} as value`), { value: i });
      assert.deepEqual(tx.all(sql`select ${i} as value`), [{ value: i }]);
      assert.deepEqual(tx.values(sql`select ${i} as value`), [[i]]);
      tx.run(sql.raw("update table_" + i + " set n = 1"));
    });
  }
  assert.equal(bySql.get("insert into plays values (?)"), 1);
  assert.equal(bySql.get("select ? as value"), 1);
  assert.deepEqual(counts, {
    prepared: 504,
    finalized: 440,
    live: 64,
    peak: 64,
    runs: 3500,
    resets: 3500,
  });
});

test("a nested use of the same SQL gets its own cursor and immediately finalizes it", () => {
  const { db, hooks, counts } = fixture();
  const select = (value: number) => db.get(sql`select ${value}`);
  select(0);
  hooks.onRead = () => {
    delete hooks.onRead;
    assert.deepEqual(select(2), { value: 2 });
    assert.equal(counts.finalized, 1);
    assert.equal(counts.live, 1);
  };
  assert.deepEqual(select(1), { value: 1 });
  assert.deepEqual(select(3), { value: 3 });
  assert.equal(counts.prepared, 2);
});

test("churning the cache during a read never evicts its active cursor or exceeds the cap", () => {
  const { db, hooks, counts } = fixture();
  hooks.onRead = () => {
    delete hooks.onRead;
    for (let n = 0; n < 100; n++) db.run(sql.raw("update table_" + n + " set n = 2"));
  };
  assert.deepEqual(db.values(sql`select ${42}`), [[42]]);
  assert.equal(counts.live, 64);
  assert.equal(counts.peak, 64);
  assert.equal(counts.finalized, 37);
});

test("a failed step discards the cursor and keeps the original error even when finalization reports it again", () => {
  const { db, hooks, counts } = fixture();
  hooks.onRun = () => {
    throw new Error("failed step");
  };
  hooks.onFinalize = () => {
    throw new Error("failed finalize");
  };
  assert.throws(() => db.get(sql`select ${1}`), /failed step/);
  assert.equal(counts.live, 0);
  assert.equal(counts.finalized, 1);
  delete hooks.onRun;
  delete hooks.onFinalize;
  assert.deepEqual(db.get(sql`select ${2}`), { value: 2 });
  assert.equal(counts.prepared, 2);
});

test("each statement run for its changes says it wrote; reads don't (#2467)", () => {
  let writes = 0;
  const { db } = fixture(() => writes++);
  db.run(sql`INSERT INTO t (x) VALUES (${1})`);
  db.transaction((tx) => {
    tx.run(sql`UPDATE t SET x = ${2}`);
    tx.all(sql`SELECT x FROM t`);
  });
  assert.ok(writes >= 2, "the insert and the update wrote");
  const before = writes;
  db.all(sql`SELECT x FROM t`);
  db.get(sql`SELECT x FROM t WHERE x = ${2}`);
  assert.equal(writes, before, "reads write nothing");
});
