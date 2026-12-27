import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Harness, harness, push, requestAccountDeletion } from "./testing.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const ANA = { sub: "google-sub-1", email: "ana@example.com", name: "Ana Souza" };
const BO = { sub: "google-sub-2", email: "bo@example.com", name: "Bo Lima" };
const CAI = { sub: "google-sub-3", email: "cai@example.com", name: "Cai" };

/** A song that just started, as Core's `listeningStart` builds one. */
const start = (title = "Teardrop") => ({
  recordingKey: `mezzanine\u001fmassive attack\u001f${title.toLowerCase()}`,
  videoId: "u7K72X4eo_s",
  title,
  credit: "Massive Attack",
  album: "Mezzanine",
  durationMs: 330_000,
});

/** The service's id of the account signed in with [sub]. */
const accountId = async (service: Harness, sub: string): Promise<string> =>
  String(
    (
      await service.db.execute({
        sql: "SELECT id FROM accounts WHERE google_sub = ?",
        args: [sub],
      })
    ).rows[0]?.id,
  );

const send = (service: Harness, session: string, json: unknown): Promise<Response> =>
  service.request("POST", "/v1/listening", { session, json });

interface Served {
  readonly now: number;
  readonly listening: readonly {
    readonly accountId: string;
    readonly song: unknown;
    readonly startedAt: number;
  }[];
}

/** What `GET /v1/listening` answers [session]. */
const seenBy = async (service: Harness, session: string): Promise<Served> => {
  const response = await service.request("GET", "/v1/listening", { session });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return (await response.json()) as Served;
};

/** Turns [session]'s account's Public profile off ("off") or back on (a tombstone), as a phone pushes it. */
const setPublicProfile = (service: Harness, session: string, on: boolean, changedAt: number) =>
  push(service, session, {
    preferences: [
      {
        id: "settings.publicProfile",
        changedAt,
        phoneId: "phone-a",
        deleted: on,
        value: on ? null : "off",
      },
    ],
  });

describe("Listening now", () => {
  test("a start sent by one account is served to another, stamped by the service's clock", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    assert.equal((await send(service, bo, start())).status, 204);

    assert.deepEqual(await seenBy(service, ana), {
      now: service.now,
      listening: [
        { accountId: await accountId(service, BO.sub), song: start(), startedAt: service.now },
      ],
    });
  });

  test("a second start replaces the first", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await send(service, bo, start("Teardrop"));
    service.now += 4 * MINUTE;
    assert.equal((await send(service, bo, start("Angel"))).status, 204);

    const served = await seenBy(service, ana);
    assert.deepEqual(
      served.listening.map(({ song, startedAt }) => ({ song, startedAt })),
      [{ song: start("Angel"), startedAt: service.now }],
    );
  });

  test("an account is never served its own start", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await send(service, ana, start());
    assert.deepEqual((await seenBy(service, ana)).listening, []);
    const anasOtherPhone = await service.signIn(ANA);
    assert.deepEqual((await seenBy(service, anasOtherPhone)).listening, []);
  });

  test("the latest start keeps its timestamp across hours and days until replaced", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const startedAt = service.now;
    await send(service, bo, start());
    for (const age of [HOUR, 3 * 24 * HOUR]) {
      service.now = startedAt + age;
      assert.deepEqual((await seenBy(service, ana)).listening, [
        { accountId: await accountId(service, BO.sub), song: start(), startedAt },
      ]);
    }
    await send(service, bo, start("Angel"));
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.song),
      [start("Angel")],
    );
  });

  test("a missed orbit deletion cannot restore a song when the profile goes public again", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await send(service, bo, start());
    await setPublicProfile(service, bo, false, 1);
    assert.equal((await service.db.execute("SELECT count(*) AS n FROM listening")).rows[0]?.n, 0);
    // An older Worker could leave a private account's last start in the table.
    await service.db.execute({
      sql: "INSERT INTO listening (account_id,song,started_at) VALUES (?,?,?)",
      args: [await accountId(service, BO.sub), JSON.stringify(start()), service.now],
    });
    assert.deepEqual((await seenBy(service, ana)).listening, []);
    await setPublicProfile(service, bo, true, 2);
    assert.deepEqual((await seenBy(service, ana)).listening, []);
  });

  test("unrelated edits, repeated public settings and losing private writes keep the shared song", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await setPublicProfile(service, bo, true, 2);
    await send(service, bo, start());
    await setPublicProfile(service, bo, false, 1);
    await setPublicProfile(service, bo, true, 3);
    await push(service, bo, {
      preferences: [
        {
          id: "settings.otherOrbits",
          changedAt: 4,
          phoneId: "phone-a",
          deleted: false,
          value: "off",
        },
      ],
    });
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.song),
      [start()],
    );
  });

  test("a refused push cannot clear a still-public account's song", async () => {
    const service = await harness({ limits: { maxPreferences: 0 } });
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await send(service, bo, start());
    await assert.rejects(setPublicProfile(service, bo, false, 1), /maxPreferences/);
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.song),
      [start()],
    );
  });

  test("a private profile's start is refused, and what it had is no longer served", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const cai = await service.signIn(CAI);
    await send(service, bo, start());
    await send(service, cai, start("Angel"));
    await setPublicProfile(service, bo, false, 1);

    const refused = await send(service, bo, start("Angel"));
    assert.equal(refused.status, 403);
    assert.deepEqual(await refused.json(), { error: "private" });
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.accountId),
      [await accountId(service, CAI.sub)],
    );

    // Turned public again, its next start goes out.
    await setPublicProfile(service, bo, true, 2);
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.accountId),
      [await accountId(service, CAI.sub)],
    );
    assert.equal((await send(service, bo, start("Angel"))).status, 204);
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.accountId),
      [await accountId(service, BO.sub), await accountId(service, CAI.sub)].toSorted(),
    );
  });

  test("turning the profile private removes the start, with the orbit, and only its own", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const cai = await service.signIn(CAI);
    await send(service, bo, start());
    await send(service, cai, start("Angel"));
    assert.equal((await service.request("DELETE", "/v1/orbit", { session: bo })).status, 204);
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.accountId),
      [await accountId(service, CAI.sub)],
    );
  });

  test("an account's start goes with the account", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await send(service, bo, start());
    assert.equal(
      (await requestAccountDeletion(service, bo, { sub: BO.sub, email: BO.email })).status,
      204,
    );
    assert.deepEqual((await seenBy(service, ana)).listening, []);
    const left = await service.db.execute("SELECT count(*) AS n FROM listening");
    assert.equal(Number(left.rows[0]?.n), 0);
  });

  test("a start past the orbit summary's limits, or not one, is refused, and the one kept stays", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await send(service, bo, start());
    for (const [why, init] of [
      ["not JSON", { body: "{not json" }],
      ["no body", {}],
      ["a list", { json: [start("Angel")] }],
      ["a title past 200", { json: { ...start(), title: "t".repeat(201) } }],
      ["a key past 1000", { json: { ...start(), recordingKey: "k".repeat(1001) } }],
      ["a video past 1000", { json: { ...start(), videoId: "v".repeat(1001) } }],
      ["a length that isn't one", { json: { ...start(), durationMs: "5:30" } }],
    ] as const) {
      const response = await service.request("POST", "/v1/listening", { session: bo, ...init });
      assert.equal(response.status, 400, why);
      assert.equal(((await response.json()) as { error: string }).error, "bad_request", why);
    }
    assert.deepEqual(
      (await seenBy(service, ana)).listening.map((row) => row.song),
      [start()],
    );
  });

  test("each route is one query beside the session's", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    for (const call of [() => send(service, bo, start()), () => seenBy(service, ana)]) {
      const before = service.queries();
      await call();
      assert.equal(service.queries() - before, 2);
    }
  });

  test("both routes need a session", async () => {
    const service = await harness();
    for (const [method, path] of [
      ["POST", "/v1/listening"],
      ["GET", "/v1/listening"],
    ] as const) {
      const body = method === "POST" ? { json: start() } : {};
      const response = await service.request(method, path, body);
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  });
});
