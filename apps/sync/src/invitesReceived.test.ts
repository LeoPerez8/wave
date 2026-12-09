import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addMember } from "./collaborations.ts";
import { migrate } from "./migrations.ts";
import { freshDatabase, harness, push, requestAccountDeletion } from "./testing.ts";
import {
  ANA,
  BO,
  CY,
  DI,
  names,
  playlist,
  entry,
  pendingRows,
  refusal,
  idOf,
  invite,
  cancel,
  sent,
  shared,
  received,
  answer,
  members,
} from "./invitesTesting.ts";

describe("the invites an account received", () => {
  test("list the playlist, its song count, who sent it and a preview of its songs and members", async () => {
    const { service, ana, bo, cy, ids } = await shared();
    assert.equal((await invite(service, bo, ids.cy)).status, 204);
    const [only, ...rest] = await received(service, cy);
    assert.deepEqual(rest, []);
    assert.equal(only?.playlistId, "list-1");
    assert.equal(only?.playlistName, "Road trip");
    assert.equal(only?.songCount, 2);
    assert.deepEqual(only?.from, { accountId: ids.bo, name: "Bo Lima", photoUrl: null });
    assert.equal(only?.createdAt, service.now);
    assert.deepEqual(
      only?.members.map((member) => [member.accountId, member.self]),
      [
        [ids.ana, false],
        [ids.bo, false],
      ],
    );
    assert.deepEqual(
      only?.entries.map((entry) => entry.id),
      ["e-1", "e-2"],
    );
    // The entries are a member's pull's.
    const pulled = await service.request("GET", "/v1/collaboration/pull?playlist=list-1", {
      session: ana,
    });
    const { playlistEntries } = (await pulled.json()) as { playlistEntries: unknown[] };
    assert.deepEqual(only?.entries, playlistEntries);
    assert.deepEqual(await received(service, ana), []);
  });

  test("a removed song isn't in the preview or the count", async () => {
    const { service, ana, ids, cy } = await shared();
    service.now += 1000;
    await push(service, ana, {
      playlistEntries: [{ ...entry("e-2", "list-1", "Second"), deleted: true, changedAt: 2 }],
    });
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    const [only] = await received(service, cy);
    assert.equal(only?.songCount, 1);
    assert.deepEqual(
      only?.entries.map((entry) => entry.id),
      ["e-1"],
    );
  });

  test("newest first", async () => {
    const { service, ana, cy, ids } = await shared();
    await push(service, ana, { playlists: [playlist("list-2", "Gym")] });
    await service.request("POST", "/v1/collaboration", {
      session: ana,
      json: { playlistId: "list-2" },
    });
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    service.now += 1000;
    assert.equal((await invite(service, ana, ids.cy, "list-2")).status, 204);
    assert.deepEqual(
      (await received(service, cy)).map((each) => each.playlistName),
      ["Gym", "Road trip"],
    );
  });

  test("need a session", async () => {
    assert.equal((await (await harness()).request("GET", "/v1/invites")).status, 401);
  });
});

describe("answering an invite", () => {
  test("accepting joins the playlist and answers its collaboration; the invite goes", async () => {
    const { service, ana, cy, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    service.now += 1000;
    const response = await answer(service, cy, "accept");
    assert.equal(response.status, 200);
    const collaboration = (await response.json()) as {
      playlistId: string;
      members: { accountId: string; self: boolean; joinedAt: number }[];
    };
    assert.equal(collaboration.playlistId, "list-1");
    assert.deepEqual(
      collaboration.members.map((member) => [member.accountId, member.self]),
      [
        [ids.ana, false],
        [ids.bo, false],
        [ids.cy, true],
      ],
    );
    assert.equal(collaboration.members.at(-1)?.joinedAt, service.now);
    assert.deepEqual(await members(service, ana), [ids.ana, ids.bo, ids.cy]);
    assert.deepEqual(await received(service, cy), []);
    assert.deepEqual(await sent(service, ana), []);
    // Cy pulls the playlist as any member does.
    const pulled = await service.request("GET", "/v1/collaboration/pull?playlist=list-1", {
      session: cy,
    });
    assert.equal(pulled.status, 200);
  });

  test("a member who left and is invited again joins again", async () => {
    const { service, ana, bo, ids } = await shared();
    assert.equal(
      (
        await service.request("DELETE", "/v1/collaboration/membership?playlist=list-1", {
          session: bo,
        })
      ).status,
      204,
    );
    assert.equal((await invite(service, ana, ids.bo)).status, 204);
    assert.equal((await answer(service, bo, "accept")).status, 200);
    const pulled = await service.request("GET", "/v1/pull", { session: bo });
    const { endedCollaborations } = (await pulled.json()) as { endedCollaborations: unknown[] };
    assert.deepEqual(endedCollaborations, []);
  });

  test("declining deletes the invite, tells no one, and the account can be invited again", async () => {
    const { service, ana, cy, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.equal((await answer(service, cy, "decline")).status, 204);
    assert.deepEqual(await received(service, cy), []);
    assert.deepEqual(await sent(service, ana), []);
    assert.deepEqual(await members(service, ana), [ids.ana, ids.bo]);
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
  });

  test("without a pending invite neither joins anything", async () => {
    const { service, ana, cy, di, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.deepEqual(await refusal(await answer(service, di, "accept")), [404, "no_invite"]);
    assert.deepEqual(await refusal(await answer(service, di, "decline")), [404, "no_invite"]);
    assert.equal((await cancel(service, ana, ids.cy)).status, 204);
    assert.deepEqual(await refusal(await answer(service, cy, "accept")), [404, "no_invite"]);
    assert.deepEqual(await members(service, ana), [ids.ana, ids.bo]);
  });

  test("they need a session and a playlist", async () => {
    const { service, cy } = await shared();
    for (const how of ["accept", "decline"] as const) {
      assert.equal(
        (await service.request("POST", `/v1/invites/${how}`, { json: { playlistId: "list-1" } }))
          .status,
        401,
      );
      assert.equal(
        (await service.request("POST", `/v1/invites/${how}`, { session: cy, json: {} })).status,
        400,
      );
    }
  });
});

describe("an invite goes", () => {
  test("when the owner ends the collaboration", async () => {
    const { service, ana, bo, cy, ids } = await shared();
    assert.equal((await invite(service, bo, ids.cy)).status, 204);
    assert.equal(
      (await service.request("DELETE", "/v1/collaboration?playlist=list-1", { session: ana }))
        .status,
      204,
    );
    assert.deepEqual(await received(service, cy), []);
    // Made collaborative again, the playlist has no invites from before.
    await service.request("POST", "/v1/collaboration", {
      session: ana,
      json: { playlistId: "list-1" },
    });
    assert.deepEqual(await sent(service, ana), []);
    assert.deepEqual(await refusal(await answer(service, cy, "accept")), [404, "no_invite"]);
  });

  test("when the owner deletes the playlist", async () => {
    const { service, ana, cy, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    service.now += 1000;
    await push(service, ana, {
      playlists: [{ ...playlist("list-1"), deleted: true, changedAt: 2 }],
    });
    assert.deepEqual(await received(service, cy), []);
    assert.deepEqual(await refusal(await answer(service, cy, "accept")), [404, "no_invite"]);
    assert.equal(await pendingRows(service, ids.cy), 0);
  });

  test("when the invited account joins the playlist another way", async () => {
    const { service, ana, cy, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.equal(await addMember(service.db, "list-1", ids.cy, service.now), true);
    assert.deepEqual(await sent(service, ana), []);
    assert.deepEqual(await received(service, cy), []);
  });

  test("when the invited account is deleted", async () => {
    const { service, ana, cy, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.equal((await requestAccountDeletion(service, cy, CY)).status, 204);
    assert.deepEqual(await sent(service, ana), []);
    assert.equal(await pendingRows(service, ids.cy), 0);
  });

  test("when the account that sent it is deleted", async () => {
    const { service, ana, bo, cy, di, ids } = await shared();
    assert.equal((await invite(service, bo, ids.cy)).status, 204);
    assert.equal((await invite(service, ana, ids.di)).status, 204);
    assert.equal((await requestAccountDeletion(service, bo, BO)).status, 204);
    assert.deepEqual(await received(service, cy), []);
    assert.deepEqual(
      (await received(service, di)).map((each) => each.from.accountId),
      [ids.ana],
    );
    assert.equal(await pendingRows(service, ids.bo), 0);
  });

  test("when the owner is deleted: those it sent go, the rest pass on with the playlist", async () => {
    const { service, ana, bo, cy, di, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.equal((await invite(service, bo, ids.di)).status, 204);
    assert.equal((await requestAccountDeletion(service, ana)).status, 204);
    assert.deepEqual(await received(service, cy), []);
    assert.deepEqual(
      (await sent(service, bo)).map((each) => each.accountId),
      [ids.di],
    );
    assert.equal((await answer(service, di, "accept")).status, 200);
    assert.equal(await pendingRows(service, ids.ana), 0);
  });

  test("when the owner who is the only member is deleted", async () => {
    const { service, ana, bo, cy, ids } = await shared();
    assert.equal(
      (
        await service.request("DELETE", "/v1/collaboration/membership?playlist=list-1", {
          session: bo,
        })
      ).status,
      204,
    );
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.equal((await requestAccountDeletion(service, ana)).status, 204);
    assert.deepEqual(await received(service, cy), []);
    assert.equal(
      Number((await service.db.execute("SELECT count(*) AS n FROM playlist_invites")).rows[0]?.n),
      0,
    );
  });
});

describe("the service's account limit", () => {
  test("bounds who can be invited: an account past it is never made, so never found or invited", async () => {
    const service = await harness({ limits: { maxAccounts: 3 } });
    const ana = await service.signIn(ANA);
    await service.signIn(BO);
    const cy = await service.signIn(CY);
    const refused = await service.request("POST", "/v1/session", {
      json: { idToken: await service.google.idToken(DI) },
    });
    assert.deepEqual(await refusal(refused), [403, "limit"]);
    assert.deepEqual(await names(service, ana, "Melo"), []);
    await push(service, ana, { playlists: [playlist("list-1")] });
    await service.request("POST", "/v1/collaboration", {
      session: ana,
      json: { playlistId: "list-1" },
    });
    assert.deepEqual(await refusal(await invite(service, ana, DI.sub)), [404, "not_found"]);
    // At the limit, an account the service holds still joins: joining makes no account.
    assert.equal((await invite(service, ana, await idOf(service, CY.sub))).status, 204);
    assert.equal((await answer(service, cy, "accept")).status, 200);
  });
});

describe("the invite link", () => {
  test("is gone: its routes, its page and the App Link file answer 404", async () => {
    const { service, ana, cy } = await shared();
    for (const [method, path, json] of [
      ["POST", "/v1/collaboration/invite", { playlistId: "list-1" }],
      ["GET", "/v1/collaboration/invite?playlist=list-1", undefined],
      ["DELETE", "/v1/collaboration/invite?playlist=list-1", undefined],
      ["POST", "/v1/invite", { token: "a".repeat(43) }],
      ["POST", "/v1/invite/join", { token: "a".repeat(43) }],
    ] as const) {
      const response = await service.request(method, path, {
        session: method === "POST" && path.startsWith("/v1/invite") ? cy : ana,
        ...(json === undefined ? {} : { json }),
      });
      assert.equal(response.status, 404, `${method} ${path}`);
    }
    for (const path of ["/invite", "/.well-known/assetlinks.json"]) {
      assert.equal((await service.request("GET", path)).status, 404, path);
    }
    assert.deepEqual(await members(service, ana), [
      await idOf(service, ANA.sub),
      await idOf(service, BO.sub),
    ]);
  });
});

describe("the migration", () => {
  test("adds the invite table and leaves the others as they are", async () => {
    const db = await freshDatabase({ until: "0026_public_orbits" });
    const schema = async () =>
      (await db.execute("SELECT name, sql FROM sqlite_master ORDER BY name")).rows.map((row) => [
        row.name,
        row.sql,
      ]);
    const tables = await schema();

    assert.deepEqual(await migrate(db, { until: "0027_playlist_invites" }), [
      "0027_playlist_invites",
    ]);

    const after = await schema();
    assert.deepEqual(
      after.filter(([name]) => tables.some(([known]) => known === name)),
      tables,
    );
    assert.deepEqual(
      after
        .map(([name]) => String(name))
        .filter((name) => !tables.some(([known]) => known === name) && !name.startsWith("sqlite_")),
      ["playlist_invites", "playlist_invites_account_idx", "playlist_invites_invited_by_idx"],
    );
    // The link invites' table stays.
    assert.ok(after.some(([name]) => name === "collaboration_invites"));
  });
});
