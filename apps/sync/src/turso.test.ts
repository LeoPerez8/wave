import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fakeTurso, freshDatabase } from "./testing.ts";
import { type Harness, favorite, harness, pull, push } from "./testing.ts";
import { DatabaseError, StatementFailed, tursoDatabase, tursoStatements } from "./turso.ts";

const play = (id: string) => ({
  id,
  songId: "song-1",
  startedAt: 1_700_000_100_000,
  listenedMs: 200_000,
  durationMs: 330_000,
  endReason: "completed",
  counted: true,
  contextType: "album",
  contextId: "Mezzanine",
  contextPlaylistId: null,
  source: "phone",
  importedFrom: null,
});

describe("the maintenance's Turso statements", () => {
  test("run one statement per pipeline request at the database's HTTPS address, with its token", async () => {
    const db = await freshDatabase();
    const turso = fakeTurso(db);
    const statements = tursoStatements({
      url: "libsql://wave-sync.turso.io",
      authToken: "turso-token",
      fetch: turso.fetch,
    });
    await db.execute(
      "INSERT INTO usage_warnings (name, period, warned_at) VALUES ('a', '2026-10-01', 1), ('b', '2026-11-01', 2)",
    );

    const result = await statements.execute({
      sql: "DELETE FROM usage_warnings WHERE period < ? AND warned_at <= ?",
      args: ["2026-10-15", 1],
    });

    assert.equal(result.rowsAffected, 1);
    const { rows } = await db.execute("SELECT name FROM usage_warnings");
    assert.deepEqual(
      rows.map((row) => row["name"]),
      ["b"],
    );
    assert.equal(turso.calls.length, 1);
    const [call] = turso.calls;
    assert.equal(call?.url, "https://wave-sync.turso.io/v2/pipeline");
    assert.equal(call?.authorization, "Bearer turso-token");
    assert.deepEqual(call?.body.requests[0]?.stmt?.args, [
      { type: "text", value: "2026-10-15" },
      { type: "integer", value: "1" },
    ]);
    assert.equal(call?.body.requests[1]?.type, "close");
  });

  test("bind a timestamp in milliseconds as an exact integer", async () => {
    const db = await freshDatabase();
    const turso = fakeTurso(db);
    const at = Date.UTC(2026, 11, 6, 15, 0, 0, 123);
    const statements = tursoStatements({ url: "http://127.0.0.1:8080/", fetch: turso.fetch });
    await statements.execute({
      sql: "INSERT INTO usage_warnings (name, period, warned_at) VALUES (?, ?, ?)",
      args: ["x", "2026-12-06", at],
    });
    const { rows } = await db.execute("SELECT warned_at FROM usage_warnings");
    assert.equal(Number(rows[0]?.["warned_at"]), at);
    assert.equal(turso.calls[0]?.url, "http://127.0.0.1:8080/v2/pipeline");
    assert.equal(turso.calls[0]?.authorization, null);
  });

  test("fail without the statement or the database's message when the statement fails", async () => {
    const db = await freshDatabase();
    const statements = tursoStatements({ url: "libsql://x.turso.io", fetch: fakeTurso(db).fetch });
    await assert.rejects(
      statements.execute({ sql: "DELETE FROM no_such_table WHERE secret = ?", args: ["s3cret"] }),
      (error: unknown) =>
        error instanceof StatementFailed &&
        !error.message.includes("no_such_table") &&
        !error.message.includes("s3cret"),
    );
  });

  test("fail on an HTTP error, an unreachable database or an answer that isn't Hrana", async () => {
    const answers: (() => Promise<Response>)[] = [
      async () => new Response("unauthorized", { status: 401 }),
      async () => {
        throw new Error("no network");
      },
      async () => new Response("not json", { status: 200 }),
      async () => Response.json({ baton: null, results: [] }),
    ];
    for (const answer of answers) {
      const statements = tursoStatements({
        url: "libsql://x.turso.io",
        fetch: answer as typeof fetch,
      });
      await assert.rejects(
        statements.execute({ sql: "DELETE FROM sessions", args: [] }),
        StatementFailed,
      );
    }
  });
});

/** A `tursoDatabase` over a fresh database file, with the stand-in for Turso it reaches. */
const database = async () => {
  const file = await freshDatabase();
  const turso = fakeTurso(file);
  const db = tursoDatabase({
    url: "libsql://wave-sync.turso.io",
    authToken: "turso-token",
    fetch: turso.fetch,
  });
  return { file, turso, db };
};

const warning = (name: string, warnedAt: number) => ({
  sql: "INSERT INTO usage_warnings (name, period, warned_at) VALUES (?, '2026-12-08', ?)",
  args: [name, warnedAt],
});

const warnings = async (file: Awaited<ReturnType<typeof freshDatabase>>): Promise<unknown[]> =>
  (await file.execute("SELECT name FROM usage_warnings ORDER BY name")).rows.map(
    (row) => row["name"],
  );

describe("the requests' Turso database", () => {
  test("a statement is one pipeline request, and its rows come by column name", async () => {
    const { turso, db } = await database();

    const result = await db.execute({
      sql: "SELECT ? AS text, ? AS whole, ? AS fraction, ? AS empty, ? AS yes, ? AS big",
      args: ['a "quoted" text', 1_765_222_800_123, 0.5, null, true, 7n],
    });

    assert.deepEqual(result.rows, [
      {
        text: 'a "quoted" text',
        whole: 1_765_222_800_123,
        fraction: 0.5,
        empty: null,
        yes: 1,
        big: 7,
      },
    ]);
    assert.equal(turso.calls.length, 1);
    assert.equal(turso.calls[0]?.url, "https://wave-sync.turso.io/v2/pipeline");
    assert.equal(turso.calls[0]?.authorization, "Bearer turso-token");
    assert.equal(turso.openStreams(), 0);
  });

  test("a statement says how many rows it changed", async () => {
    const { db } = await database();
    await db.batch([warning("a", 1), warning("b", 2), warning("c", 3)]);

    const result = await db.execute({
      sql: "DELETE FROM usage_warnings WHERE warned_at >= ?",
      args: [2],
    });

    assert.equal(result.rowsAffected, 2);
  });

  test("a refused statement fails with SQLite's code", async () => {
    const { db } = await database();
    await db.execute(warning("a", 1));

    await assert.rejects(
      db.execute(warning("a", 2)),
      (error: unknown) => error instanceof DatabaseError && /CONSTRAINT/.test(error.code),
    );
  });

  test("a transaction's last statements and its commit are one request, all of them or none", async () => {
    const { file, turso, db } = await database();
    const tx = await db.transaction("write");
    await tx.execute(warning("a", 1));
    const before = turso.calls.length;
    const results = await tx.commitWith?.([warning("b", 2), warning("c", 3)]);

    assert.equal(results?.length, 2);
    assert.equal(turso.calls.length - before, 1);
    assert.equal(tx.closed, true);
    assert.equal(turso.openStreams(), 0);
    assert.deepEqual(await warnings(file), ["a", "b", "c"]);

    const failing = await db.transaction("write");
    await failing.execute(warning("d", 4));
    await assert.rejects(
      failing.commitWith?.([warning("e", 5), warning("a", 6), warning("f", 7)]) ??
        Promise.resolve(),
      (error: unknown) => error instanceof DatabaseError && /CONSTRAINT/.test(error.code),
    );
    assert.equal(failing.closed, true);
    assert.equal(turso.openStreams(), 0);
    assert.deepEqual(await warnings(file), ["a", "b", "c"]);
  });

  test("a batch is one request and stores all of its statements or none", async () => {
    const { file, turso, db } = await database();

    const results = await db.batch([warning("a", 1), warning("b", 2)], "write");

    assert.deepEqual(
      results.map((result) => result.rowsAffected),
      [1, 1],
    );
    assert.equal(turso.calls.length, 1);
    await assert.rejects(
      db.batch([warning("c", 3), warning("a", 4), warning("d", 5)]),
      DatabaseError,
    );
    assert.deepEqual(await warnings(file), ["a", "b"]);
    assert.equal(turso.openStreams(), 0);
  });

  test("a batch sends a statement text that repeats once", async () => {
    const { file, turso, db } = await database();

    await db.batch([warning("a", 1), warning("b", 2), warning("c", 3)]);

    assert.deepEqual(await warnings(file), ["a", "b", "c"]);
    const sent = JSON.stringify(turso.calls[0]?.body);
    assert.equal(sent.split("INSERT INTO usage_warnings").length - 1, 1);
  });

  test("a transaction opens with its first statements and its commit ends it", async () => {
    const { file, turso, db } = await database();

    const tx = await db.transaction("write");
    assert.equal(turso.calls.length, 0);
    await tx.execute(warning("a", 1));
    const [, read] = await tx.batch([
      warning("b", 2),
      { sql: "SELECT count(*) AS n FROM usage_warnings", args: [] },
    ]);
    assert.equal(read?.rows[0]?.["n"], 2);
    // Its own rows only, until it commits.
    assert.deepEqual(await warnings(file), []);
    await tx.commit();

    assert.equal(tx.closed, true);
    assert.deepEqual(await warnings(file), ["a", "b"]);
    assert.equal(turso.calls.length, 3);
    assert.equal(turso.openStreams(), 0);
  });

  test("a transaction closed without a commit stores nothing", async () => {
    const { file, turso, db } = await database();
    const tx = await db.transaction("write");
    await tx.execute(warning("a", 1));

    tx.close();
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(tx.closed, true);
    assert.deepEqual(await warnings(file), []);
    assert.equal(turso.openStreams(), 0);
    await assert.rejects(tx.execute(warning("b", 2)), DatabaseError);
  });

  test("a rolled back transaction stores nothing, and one that ran nothing sends nothing", async () => {
    const { file, turso, db } = await database();
    const tx = await db.transaction("write");
    await tx.execute(warning("a", 1));
    await tx.rollback();
    assert.deepEqual(await warnings(file), []);
    const requests = turso.calls.length;

    const idle = await db.transaction("read");
    await idle.commit();
    (await db.transaction("write")).close();

    assert.equal(turso.calls.length, requests);
    assert.equal(turso.openStreams(), 0);
  });

  test("a statement that fails leaves its transaction open, and the ones after it don't run", async () => {
    const { file, db } = await database();
    const tx = await db.transaction("write");
    await tx.execute(warning("a", 1));

    await assert.rejects(
      tx.batch([warning("a", 2), warning("b", 3)]),
      (error: unknown) => error instanceof DatabaseError && /CONSTRAINT/.test(error.code),
    );
    await tx.execute(warning("c", 4));
    await tx.commit();

    assert.deepEqual(await warnings(file), ["a", "c"]);
  });

  test("an HTTP error or an answer that isn't Hrana fails", async () => {
    const answers: (() => Promise<Response>)[] = [
      async () => new Response("unauthorized", { status: 401 }),
      async () => Response.json({ baton: null, results: [] }),
    ];
    for (const answer of answers) {
      const db = tursoDatabase({ url: "libsql://x.turso.io", fetch: answer as typeof fetch });
      await assert.rejects(db.execute({ sql: "SELECT 1", args: [] }), DatabaseError);
      await assert.rejects(db.batch([{ sql: "SELECT 1", args: [] }]), DatabaseError);
      const tx = await db.transaction("read");
      await assert.rejects(tx.execute({ sql: "SELECT 1", args: [] }), DatabaseError);
      assert.equal(tx.closed, true);
    }
  });
});

describe("the service's requests to Turso", () => {
  /** A signed-in service, and how many requests it sent Turso for what [work] does. */
  const counted = async (
    work: (service: Harness, session: string) => Promise<void>,
  ): Promise<number> => {
    const service = await harness();
    const session = await service.signIn();
    await push(service, session, { favorites: [favorite("song-0", 1)] });
    const before = service.turso.calls.length;
    await work(service, session);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(service.turso.openStreams(), 0);
    return service.turso.calls.length - before;
  };

  test("a pull is the session check and one read of every table in one snapshot", async () => {
    const requests = await counted(async (service, session) => {
      const page = await pull(service, session);
      assert.equal(page.favorites.length, 1);
    });
    assert.equal(requests, 2);
  });

  test("an empty pull is the session check and one read", async () => {
    const requests = await counted(async (service, session) => {
      const page = await pull(service, session, "999999");
      assert.equal(page.favorites.length, 0);
    });
    assert.equal(requests, 2);
  });

  test("a push is the session check, one read and one write that commits", async () => {
    const requests = await counted(async (service, session) => {
      await push(service, session, {
        favorites: [favorite("song-0", 2), favorite("song-1", 2)],
        plays: [play("play-1")],
      });
      const page = await pull(service, session);
      assert.deepEqual(page.favorites.map((row) => row.id).toSorted(), ["song-0", "song-1"]);
      assert.deepEqual(
        page.plays.map((row) => row.id),
        ["play-1"],
      );
    });
    assert.equal(requests, 3 + 2);
  });

  test("a push sends its rows' statement text once, however many rows", async () => {
    const service = await harness();
    const session = await service.signIn();
    const before = service.turso.calls.length;

    await push(service, session, {
      favorites: Array.from({ length: 50 }, (_, i) => favorite(`song-${i}`, 1)),
    });

    const sent = JSON.stringify(service.turso.calls.slice(before).map((call) => call.body));
    assert.equal(sent.split("INSERT INTO favorites").length - 1, 1);
    assert.equal((await pull(service, session)).favorites.length, 50);
  });
});
