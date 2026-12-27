import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SYNC_PUSH_BATCH } from "@wave/core";
import { addMember } from "./collaborations.ts";
import { SYNC_LIMITS } from "./limits.ts";
import { favorite, harness, orbitSummary, pull, push, requestAccountDeletion } from "./testing.ts";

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
  importedFrom: "blackplayer",
});

describe("limits", () => {
  test("a body past maxBodyBytes is refused with 413, naming the limit", async () => {
    const service = await harness({ limits: { maxBodyBytes: 1_000 } });
    const session = await service.signIn();
    const response = await service.request("POST", "/v1/listening", {
      session,
      json: { recordingKey: "x".repeat(2_000) },
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "limit", limit: "maxBodyBytes" });
  });

  test("a push declared past maxPushBytes is refused before the session check or the body", async () => {
    const service = await harness({ limits: { maxPushBytes: 1_000 } });
    const session = await service.signIn();
    const favorites = Array.from({ length: 50 }, (_, i) => favorite(`song-${i}`, 1));
    const body = JSON.stringify({ favorites });
    const sent = service.turso.calls.length;
    const response = await service.request("POST", "/v1/push", {
      session,
      body,
      headers: { "content-type": "application/json", "content-length": String(body.length) },
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "limit", limit: "maxPushBytes" });
    assert.equal(service.turso.calls.length, sent);
    assert.deepEqual((await pull(service, session)).favorites, []);
  });

  test("a push past maxPushBytes without a declared length is refused once read", async () => {
    const service = await harness({ limits: { maxPushBytes: 1_000 } });
    const session = await service.signIn();
    const favorites = Array.from({ length: 50 }, (_, i) => favorite(`song-${i}`, 1));
    const response = await service.request("POST", "/v1/push", { session, json: { favorites } });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "limit", limit: "maxPushBytes" });
    assert.deepEqual((await pull(service, session)).favorites, []);
  });

  test("maxPushBytes takes the app's batches, those from before them and an older app's 100 rows", () => {
    assert.ok(SYNC_LIMITS.maxPushBytes >= 2 * SYNC_PUSH_BATCH.maxBytes);
    assert.ok(SYNC_LIMITS.maxPushBytes < SYNC_LIMITS.maxBodyBytes);
  });

  test("an ID token past maxBodyBytes is refused too", async () => {
    const service = await harness({ limits: { maxBodyBytes: 100 } });
    const response = await service.request("POST", "/v1/session", {
      json: { idToken: await service.google.idToken() },
    });
    assert.equal(response.status, 413);
  });

  test("a push that would hold more rows than a table's limit is refused whole", async () => {
    const service = await harness({ limits: { maxFavorites: 3, maxPlays: 2 } });
    const session = await service.signIn();
    await push(service, session, { favorites: [favorite("a", 1), favorite("b", 1)] });
    const response = await service.request("POST", "/v1/push", {
      session,
      json: { favorites: [favorite("c", 1), favorite("d", 1)], plays: [play("p1")] },
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "limit", limit: "maxFavorites" });
    const pulled = await pull(service, session);
    assert.deepEqual(
      pulled.favorites.map((row) => row.id),
      ["a", "b"],
    );
    assert.deepEqual(pulled.plays, []);

    const plays = await service.request("POST", "/v1/push", {
      session,
      json: { plays: [play("p1"), play("p2"), play("p3")] },
    });
    assert.deepEqual(await plays.json(), { error: "limit", limit: "maxPlays" });
  });

  test("tombstones count against a table's limit with the live rows", async () => {
    const service = await harness({ limits: { maxFavorites: 2 } });
    const session = await service.signIn();
    await push(service, session, { favorites: [favorite("a", 1), favorite("b", 1)] });
    await push(service, session, {
      favorites: [{ id: "a", changedAt: 2, phoneId: "phone-a", deleted: true }],
    });
    const refused = await service.request("POST", "/v1/push", {
      session,
      json: { favorites: [favorite("c", 3)] },
    });
    assert.equal(refused.status, 413);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxFavorites" });
    const pulled = await pull(service, session);
    assert.deepEqual(pulled.favorites.map((row) => [row.id, row.deleted]).toSorted(), [
      ["a", true],
      ["b", false],
    ]);
  });

  test("a session past maxRequestsPerMinute gets 429 until the next minute", async () => {
    const service = await harness({ limits: { maxRequestsPerMinute: 3 } });
    const session = await service.signIn();
    service.now = Date.UTC(2026, 9, 14, 13, 0, 10);
    for (let i = 0; i < 3; i++) await pull(service, session);
    const refused = await service.request("GET", "/v1/pull", { session });
    assert.equal(refused.status, 429);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxRequestsPerMinute" });
    assert.equal(refused.headers.get("retry-after"), "50");

    const other = await service.signIn();
    assert.equal((await service.request("GET", "/v1/pull", { session: other })).status, 200);

    service.now = Date.UTC(2026, 9, 14, 13, 1, 0);
    assert.equal((await service.request("GET", "/v1/pull", { session })).status, 200);
  });
});

describe("DELETE /v1/account", () => {
  test("deletes every row and session of the account, and leaves other accounts alone", async () => {
    const service = await harness();
    const ana = await service.signIn();
    const anaOtherPhone = await service.signIn();
    const bo = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
    await service.signIn({ sub: "google-sub-3", email: "cy@example.com" });
    const everything = {
      songs: [
        {
          id: "song-1",
          changedAt: 1,
          phoneId: "phone-a",
          deleted: false,
          title: "Teardrop",
          credit: "Massive Attack",
          album: null,
          albumArtist: "Massive Attack",
          discNumber: null,
          trackNumber: null,
          durationMs: 330_000,
          year: null,
          genre: null,
          videoId: "u7K72X4eo_s",
          addedAt: 1,
        },
      ],
      playlists: [
        {
          id: "list-1",
          changedAt: 1,
          phoneId: "phone-a",
          deleted: false,
          name: "Mix",
          createdAt: 1,
        },
      ],
      playlistEntries: [
        {
          id: "entry-1",
          changedAt: 1,
          phoneId: "phone-a",
          deleted: false,
          playlistId: "list-1",
          orderKey: "a0",
          songId: null,
          ytSong: '{"videoId":"u7K72X4eo_s"}',
          addedAt: 1,
        },
      ],
      favorites: [favorite("song-1", 1)],
      preferences: [{ id: "glass", changedAt: 1, phoneId: "phone-a", deleted: false, value: "on" }],
      playRemovals: [{ id: "play-1", changedAt: 1, phoneId: "phone-a", deleted: false }],
      plays: [play("play-1")],
      follows: [
        {
          id: "massive attack",
          changedAt: 1,
          phoneId: "phone-a",
          deleted: false,
          name: "Massive Attack",
          level: "shows",
          followedAt: 1,
          deezerId: null,
          ytBrowseId: null,
        },
      ],
      hiddenReleases: [{ id: "deezer:1", changedAt: 1, phoneId: "phone-a", deleted: false }],
      notifiedShows: [{ id: "event-1", changedAt: 1, phoneId: "phone-a", deleted: false }],
      dismissedSuggestions: [
        { id: "tricky", changedAt: 1, phoneId: "phone-a", deleted: false, dismissedAt: 1 },
      ],
      dislikes: [
        {
          id: "yt:u7K72X4eo_s",
          changedAt: 1,
          phoneId: "phone-a",
          deleted: false,
          title: "Teardrop",
          artists: '["Massive Attack"]',
          durationMs: null,
          dislikedAt: 1,
        },
      ],
      looks: [
        {
          id: "look-1",
          changedAt: 1,
          phoneId: "phone-a",
          deleted: false,
          name: "Night",
          snapshot: '{"appearance":"dark"}',
          published: false,
          updatedAt: 1,
        },
      ],
    };
    await push(service, ana, everything);
    await push(service, bo, everything);
    for (const session of [ana, bo]) {
      await service.request("GET", "/v1/genius/search?q=Teardrop%20Massive%20Attack", { session });
      await service.request("PUT", "/v1/orbit", { session, json: orbitSummary(service.now) });
      await service.request("POST", "/v1/listening", {
        session,
        json: orbitSummary(service.now).orbit[0],
      });
      service.now += 24 * 60 * 60 * 1000;
    }

    const anaId = (
      await service.db.execute("SELECT id FROM accounts WHERE google_sub = 'google-sub-1'")
    ).rows[0]?.id;
    const boId = (
      await service.db.execute("SELECT id FROM accounts WHERE google_sub = 'google-sub-2'")
    ).rows[0]?.id;
    const cyId = (
      await service.db.execute("SELECT id FROM accounts WHERE google_sub = 'google-sub-3'")
    ).rows[0]?.id;
    // Simulate rows left by an older Worker until the gated cleanup.
    for (const id of [anaId, boId]) {
      await service.db.execute({
        sql: "INSERT INTO soulseek_accounts(account_id, username, password, changed_at) VALUES(?, 'dummy', 'sealed', 1)",
        args: [String(id)],
      });
    }
    // Each owns a collaborative playlist the other is in, with an invite to Cy and an invite link
    // from before invites were by account, and left one of a third account.
    for (const [session, playlistId, other] of [
      [ana, "anas-list", boId],
      [bo, "bos-list", anaId],
    ] as const) {
      await push(service, session, {
        playlists: [
          {
            id: playlistId,
            changedAt: 1,
            phoneId: "phone-a",
            deleted: false,
            name: "Shared",
            createdAt: 1,
          },
        ],
      });
      await service.request("POST", "/v1/collaboration", { session, json: { playlistId } });
      await addMember(service.db, playlistId, String(other), service.now);
      const invited = await service.request("POST", "/v1/collaboration/invites", {
        session,
        json: { playlistId, accountId: String(cyId) },
      });
      assert.equal(invited.status, 204);
      await service.db.execute({
        sql: "INSERT INTO collaboration_invites VALUES (?, ?, ?, 1, 2, 'active')",
        args: [`token-hash-${playlistId}`, playlistId, String(session === ana ? anaId : boId)],
      });
      await service.db.execute({
        sql: "INSERT INTO collaboration_ends VALUES (?, 'someone-elses-list', 'left', 1)",
        args: [String(session === ana ? anaId : boId)],
      });
    }
    // Each publishes a Look to the gallery, which the other account and a signed-out phone apply.
    for (const [session, name] of [
      [ana, "Ana's Look"],
      [bo, "Bo's Look"],
    ] as const) {
      await push(service, session, {
        looks: [
          {
            id: "published-look",
            changedAt: 2,
            phoneId: "phone-a",
            deleted: false,
            name,
            snapshot: '{"appearance":"dark"}',
            published: true,
            updatedAt: 2,
          },
        ],
      });
    }
    const listed = (await (await service.request("GET", "/v1/looks")).json()) as {
      readonly looks: readonly { readonly id: string; readonly name: string }[];
    };
    for (const [session, name] of [
      [bo, "Ana's Look"],
      [ana, "Bo's Look"],
    ] as const) {
      const look = listed.looks.find((each) => each.name === name)?.id;
      for (const json of [{ look }, { look, applier: "phone-applier-0000000001" }]) {
        const applied = await service.request("POST", "/v1/looks/apply", {
          ...(json.applier === undefined ? { session } : {}),
          json,
        });
        assert.equal(applied.status, 204);
      }
    }
    for (const session of [ana, bo]) {
      const uploaded = await service.request("POST", "/v1/logs", {
        session,
        body: new Uint8Array([0x1f, 0x8b, 8, 0]),
        headers: { "content-type": "application/gzip" },
      });
      assert.equal(uploaded.status, 204);
    }
    for (const [session, id] of [
      [ana, "ana-private"],
      [bo, "bo-private"],
    ] as const) {
      await push(service, session, {
        playlists: [
          { id, changedAt: 1, phoneId: "p", deleted: false, name: "Private", createdAt: 1 },
        ],
      });
      const path = `/v1/timeline?playlist=${id}`;
      const action = {
        id: "a",
        kind: "move",
        complete: true,
        at: 1,
        before: [{ id: "1" }],
        after: [{ id: "2" }],
      };
      const first = await service.request("PUT", path, {
        session,
        json: { fragment: action, part: 0, parts: 2 },
      });
      assert.equal(first.status, 202);
      const { upload } = (await first.json()) as { upload: string };
      assert.equal(
        (
          await service.request("PUT", path, {
            session,
            json: { fragment: action, part: 1, parts: 2, upload },
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await service.request("PUT", path, {
            session,
            json: { actionId: "a", hidden: true, changedAt: 2, phoneId: "p" },
          })
        ).status,
        204,
      );
    }
    const deleted = await requestAccountDeletion(service, ana);
    assert.equal(deleted.status, 204);

    assert.ok(
      [...service.logBucket.objects.keys()].every((key) => !key.startsWith(`logs/${anaId}/`)),
      "the bucket kept Ana's logs",
    );
    for (const session of [ana, anaOtherPhone]) {
      assert.equal((await service.request("GET", "/v1/pull", { session })).status, 401);
    }
    // `usage_warnings` holds no account's data, only which usage warnings went out.
    const left = await service.db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('migrations', 'sqlite_sequence', 'usage_warnings')",
    );
    // Whose each table's rows are: a sign-in window's key is `sub:` and the Google subject.
    const owners: Readonly<Record<string, string>> = {
      playlist_timeline_actions: "playlist_id",
      playlist_timeline_sequences: "playlist_id",
      playlist_timeline_parts: "playlist_id",
      accounts: "google_sub",
      collaborations: "owner_id",
      collaboration_invites: "owner_id",
      playlist_invites: "invited_by",
      sign_in_windows: "substr(key, length('sub:') + 1)",
    };
    for (const { name } of left.rows) {
      const owner = owners[String(name)] ?? "account_id";
      const rows = await service.db.execute(`SELECT ${owner} AS owner FROM ${String(name)}`);
      assert.ok(rows.rows.length > 0, `${String(name)} kept Bo's rows`);
      for (const row of rows.rows) {
        assert.ok(
          row.owner !== "google-sub-1" && row.owner !== anaId && row.owner !== "ana-private",
          `${String(name)} kept Ana's account`,
        );
      }
    }
    const anasApplies = await service.db.execute({
      sql: "SELECT 1 FROM look_applies WHERE applier = ?",
      args: [`account:${String(anaId)}`],
    });
    assert.equal(anasApplies.rows.length, 0, "look_applies kept Ana's applies");

    const fresh = await service.signIn();
    const pulled = await pull(service, fresh);
    assert.deepEqual(
      [
        pulled.songs,
        pulled.playlists,
        pulled.playlistEntries,
        pulled.favorites,
        pulled.preferences,
        pulled.plays,
        pulled.playRemovals,
        pulled.looks,
      ],
      [[], [], [], [], [], [], [], []],
    );
    const bosPull = await pull(service, bo);
    assert.equal(bosPull.plays.length, 1);
  });
});

describe("routes", () => {
  test("an unknown route answers 404", async () => {
    const service = await harness();
    for (const [method, path] of [
      ["GET", "/"],
      ["GET", "/v1/session"],
      ["PUT", "/v1/push"],
    ] as const) {
      const response = await service.request(method, path);
      assert.equal(response.status, 404, `${method} ${path}`);
    }
  });
});
