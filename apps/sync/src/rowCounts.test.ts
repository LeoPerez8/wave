import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "@libsql/client";
import { addMember } from "./collaborations.ts";
import { migrate } from "./migrations.ts";
import { SYNC_TABLES } from "./tables.ts";
import {
  type Harness,
  favorite,
  freshDatabase,
  harness,
  push,
  requestAccountDeletion,
} from "./testing.ts";

const BO = { sub: "google-sub-2", email: "bo@example.com", name: "Bo Lima" };

/** The stored counts, as `account table n` lines, the empty ones left out. */
const stored = async (db: Client): Promise<string[]> =>
  (await db.execute("SELECT account_id, table_name, n FROM row_counts WHERE n <> 0")).rows
    .map((row) => `${String(row.account_id)} ${String(row.table_name)} ${Number(row.n)}`)
    .toSorted();

/** What `count(*)` gives for every account and synced table, as `stored` lists it. */
const counted = async (db: Client): Promise<string[]> => {
  const lines: string[] = [];
  for (const table of SYNC_TABLES) {
    const result = await db.execute(
      `SELECT account_id, count(*) AS n FROM ${table.sqlName} GROUP BY account_id`,
    );
    for (const row of result.rows) {
      lines.push(`${String(row.account_id)} ${table.sqlName} ${Number(row.n)}`);
    }
  }
  return lines.toSorted();
};

const assertCountsMatch = async (service: Harness): Promise<void> => {
  assert.deepEqual(await stored(service.db), await counted(service.db));
};

const tombstone = (id: string, changedAt = 2) => ({
  id,
  changedAt,
  phoneId: "phone-a",
  deleted: true,
});

const play = (id: string) => ({
  id,
  songId: "song-1",
  startedAt: 1,
  listenedMs: 20_000,
  durationMs: null,
  endReason: "skipped",
  counted: true,
  contextType: null,
  contextId: null,
  source: "auto",
  importedFrom: null,
});

const playlist = (id: string) => ({
  id,
  changedAt: 1,
  phoneId: "phone-a",
  deleted: false,
  name: "Road trip",
  createdAt: 1_700_000_000_000,
});

const entry = (id: string, playlistId: string) => ({
  id,
  changedAt: 1,
  phoneId: "phone-a",
  deleted: false,
  playlistId,
  orderKey: "a0",
  songId: null,
  ytSong: JSON.stringify({ videoId: id }),
  addedAt: 100,
});

const accountId = async (service: Harness, sub: string): Promise<string> =>
  String(
    (await service.db.execute({ sql: "SELECT id FROM accounts WHERE google_sub = ?", args: [sub] }))
      .rows[0]?.id,
  );

describe("stored row counts", () => {
  test("every synced table keeps its count across new ids, updates and replays", async () => {
    const service = await harness();
    const session = await service.signIn();
    const tables = SYNC_TABLES.filter((table) => table.kind === "rows").map((table) => table.name);
    for (const name of tables) {
      await push(service, session, { [name]: [tombstone(`${name}-1`), tombstone(`${name}-2`)] });
      // A later change to a held id, and the same push again: neither adds a row.
      await push(service, session, { [name]: [tombstone(`${name}-1`, 3)] });
      await push(service, session, { [name]: [tombstone(`${name}-1`, 3)] });
    }
    await push(service, session, { plays: [play("p1"), play("p2")] });
    await push(service, session, { plays: [play("p1"), play("p3")] });
    await push(service, session, { favorites: [favorite("favorites-1", 4)] });

    const lines = await stored(service.db);
    assert.equal(lines.length, SYNC_TABLES.length);
    assert.ok(lines.some((line) => line.endsWith(" plays 3")));
    assert.ok(lines.some((line) => line.endsWith(" favorites 2")));
    await assertCountsMatch(service);
  });

  test("a refused push leaves the counts as they were", async () => {
    const service = await harness({ limits: { maxFavorites: 2, maxPlays: 1 } });
    const session = await service.signIn();
    await push(service, session, { favorites: [favorite("a", 1)], plays: [play("p1")] });
    const before = await stored(service.db);

    const refused = await service.request("POST", "/v1/push", {
      session,
      json: { favorites: [favorite("b", 2)], plays: [play("p2")] },
    });
    assert.equal(refused.status, 413);
    assert.deepEqual(await stored(service.db), before);
    await assertCountsMatch(service);
  });

  test("the limit is checked against the stored count, not by counting the table", async () => {
    const service = await harness({ limits: { maxFavorites: 5 } });
    const session = await service.signIn();
    await push(service, session, { favorites: [favorite("a", 1)] });
    // Only the stored count says the account is at its limit.
    await service.db.execute("UPDATE row_counts SET n = 5 WHERE table_name = 'favorites'");

    const refused = await service.request("POST", "/v1/push", {
      session,
      json: { favorites: [favorite("b", 2)] },
    });
    assert.equal(refused.status, 413);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxFavorites" });
    // A change to an id it holds still goes through.
    await push(service, session, { favorites: [favorite("a", 3)] });
  });

  test("account deletion removes the account's counts and leaves the others'", async () => {
    const service = await harness();
    const ana = await service.signIn();
    const bo = await service.signIn(BO);
    await push(service, ana, { favorites: [favorite("a", 1)], plays: [play("p1")] });
    await push(service, bo, { favorites: [favorite("a", 1), favorite("b", 1)] });
    const anaId = await accountId(service, "google-sub-1");

    assert.equal((await requestAccountDeletion(service, ana)).status, 204);

    const left = await service.db.execute({
      sql: "SELECT count(*) AS n FROM row_counts WHERE account_id = ?",
      args: [anaId],
    });
    assert.equal(Number(left.rows[0]?.n), 0);
    assert.deepEqual(await stored(service.db), [`${await accountId(service, BO.sub)} favorites 2`]);
    await assertCountsMatch(service);
  });

  test("a collaborative playlist that passes to an heir moves its count, ids it held included", async () => {
    const service = await harness();
    const ana = await service.signIn({ name: "Ana Souza" });
    const bo = await service.signIn(BO);
    await push(service, ana, {
      playlists: [playlist("list-1")],
      playlistEntries: [entry("entry-1", "list-1"), entry("entry-2", "list-1")],
    });
    // Bo already holds a row under one of the ids that pass to him.
    await push(service, bo, { playlistEntries: [entry("entry-1", "own-list")] });
    const made = await service.request("POST", "/v1/collaboration", {
      session: ana,
      json: { playlistId: "list-1" },
    });
    assert.equal(made.status, 200);
    service.now += 1000;
    assert.equal(
      await addMember(service.db, "list-1", await accountId(service, BO.sub), service.now),
      true,
    );

    assert.equal((await requestAccountDeletion(service, ana)).status, 204);

    const boId = await accountId(service, BO.sub);
    assert.deepEqual(await stored(service.db), [
      `${boId} playlist_entries 2`,
      `${boId} playlists 1`,
    ]);
    await assertCountsMatch(service);
  });
});

describe("the row counts migration", () => {
  test("backfills each account's counts from the rows it holds", async () => {
    const db = await freshDatabase({ until: "0023_favorites_without_file" });
    const rows: [string, string][] = [
      ["acc-1", "f1"],
      ["acc-1", "f2"],
      ["acc-2", "f1"],
    ];
    await db.batch(
      [
        ...rows.map(([account, id], i) => ({
          sql: `INSERT INTO favorites (account_id, id, change_no, changed_at, phone_id, deleted)
                VALUES (?, ?, ?, 1, 'phone-a', 0)`,
          args: [account, id, i + 1],
        })),
        {
          sql: `INSERT INTO plays (account_id, id, change_no, song_id, started_at, listened_ms,
                                   end_reason, counted, source)
                VALUES ('acc-2', 'p1', 9, 's', 1, 1, 'ended', 1, 'auto')`,
          args: [],
        },
      ],
      "write",
    );

    await migrate(db);

    assert.deepEqual(await stored(db), await counted(db));
    assert.deepEqual(await stored(db), ["acc-1 favorites 2", "acc-2 favorites 1", "acc-2 plays 1"]);
  });
});
