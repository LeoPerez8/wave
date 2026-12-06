import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fakeTurso, freshDatabase } from "./testing.ts";
import { StatementFailed, tursoStatements } from "./turso.ts";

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
