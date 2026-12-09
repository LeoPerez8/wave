import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { push } from "./testing.ts";
import {
  search,
  names,
  everyone,
  playlist,
  refusal,
  invite,
  cancel,
  sent,
  shared,
} from "./invitesTesting.ts";

describe("searching accounts", () => {
  test("finds any part of the name, case and accents aside", async () => {
    const { service, ana } = await everyone();
    assert.deepEqual(await names(service, ana, "LIM"), ["Bo Lima"]);
    assert.deepEqual(await names(service, ana, "di"), ["Dí Melo"]);
    assert.deepEqual(await names(service, ana, "É"), ["Cy Reis", "Dí Melo"]);
    assert.deepEqual(await names(service, ana, "nobody"), []);
  });

  test("answers the id, name and photo only: never the email", async () => {
    const { service, ana } = await everyone();
    const response = await search(service, ana, "bo");
    const text = await response.text();
    assert.ok(!text.includes("@example.com"));
    const [bo] = (JSON.parse(text) as { accounts: Record<string, unknown>[] }).accounts;
    assert.deepEqual(Object.keys(bo ?? {}).sort(), ["accountId", "name", "photoUrl"]);
  });

  test("never finds the one searching", async () => {
    const { service, ana, bo } = await everyone();
    assert.deepEqual(await names(service, ana, "o"), ["Bo Lima", "Dí Melo"]);
    assert.deepEqual(await names(service, bo, "o"), ["Ana Souza", "Dí Melo"]);
  });

  test("a blank query finds no one; it needs a session", async () => {
    const { service, ana } = await everyone();
    assert.deepEqual(await names(service, ana, "  "), []);
    assert.equal((await service.request("GET", "/v1/accounts/search?q=bo")).status, 401);
  });
});

describe("inviting", () => {
  test("any member invites; the playlist's members see who is invited and by whom", async () => {
    const { service, ana, bo, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    service.now += 1000;
    assert.equal((await invite(service, bo, ids.di)).status, 204);
    const expected = [
      {
        accountId: ids.cy,
        name: "Cy Reis",
        photoUrl: null,
        invitedBy: ids.ana,
        createdAt: service.now - 1000,
      },
      {
        accountId: ids.di,
        name: "Dí Melo",
        photoUrl: null,
        invitedBy: ids.bo,
        createdAt: service.now,
      },
    ];
    assert.deepEqual(await sent(service, ana), expected);
    assert.deepEqual(await sent(service, bo), expected);
  });

  test("someone outside the playlist neither invites nor sees its invites", async () => {
    const { service, ana, cy, ids } = await shared();
    assert.deepEqual(await refusal(await invite(service, cy, ids.di)), [403, "not_member"]);
    assert.equal((await invite(service, ana, ids.di)).status, 204);
    assert.deepEqual(
      await refusal(
        await service.request("GET", "/v1/collaboration/invites?playlist=list-1", { session: cy }),
      ),
      [403, "not_member"],
    );
  });

  test("a member, or someone already invited, isn't invited again", async () => {
    const { service, ana, bo, ids } = await shared();
    assert.deepEqual(await refusal(await invite(service, ana, ids.bo)), [409, "already_member"]);
    assert.deepEqual(await refusal(await invite(service, ana, ids.ana)), [409, "already_member"]);
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.deepEqual(await refusal(await invite(service, bo, ids.cy)), [409, "already_invited"]);
    assert.equal((await sent(service, ana)).length, 1);
  });

  test("only an account on the service is invited", async () => {
    const { service, ana } = await shared();
    assert.deepEqual(await refusal(await invite(service, ana, "no-such-account")), [
      404,
      "not_found",
    ]);
    assert.deepEqual(await sent(service, ana), []);
  });

  test("a playlist that isn't collaborative invites no one", async () => {
    const { service, cy, ids } = await shared();
    await push(service, cy, { playlists: [playlist("cys-list")] });
    assert.deepEqual(await refusal(await invite(service, cy, ids.di, "cys-list")), [
      403,
      "not_member",
    ]);
  });

  test("it needs a session, a playlist and an account", async () => {
    const { service, ana, ids } = await shared();
    assert.equal(
      (
        await service.request("POST", "/v1/collaboration/invites", {
          json: { playlistId: "list-1", accountId: ids.cy },
        })
      ).status,
      401,
    );
    for (const json of [
      { playlistId: "list-1" },
      { accountId: ids.cy },
      { playlistId: "list-1", accountId: 3 },
    ]) {
      assert.equal(
        (await service.request("POST", "/v1/collaboration/invites", { session: ana, json })).status,
        400,
      );
    }
  });
});

describe("cancelling an invite", () => {
  test("the member who sent it cancels it", async () => {
    const { service, ana, bo, ids } = await shared();
    assert.equal((await invite(service, bo, ids.cy)).status, 204);
    assert.equal((await cancel(service, bo, ids.cy)).status, 204);
    assert.deepEqual(await sent(service, ana), []);
  });

  test("the owner cancels anyone's", async () => {
    const { service, ana, bo, ids } = await shared();
    assert.equal((await invite(service, bo, ids.cy)).status, 204);
    assert.equal((await cancel(service, ana, ids.cy)).status, 204);
    assert.deepEqual(await sent(service, bo), []);
  });

  test("another member can't cancel it, and nor can someone outside", async () => {
    const { service, ana, bo, di, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.deepEqual(await refusal(await cancel(service, bo, ids.cy)), [403, "not_inviter"]);
    assert.deepEqual(await refusal(await cancel(service, di, ids.cy)), [403, "not_member"]);
    assert.equal((await sent(service, ana)).length, 1);
  });

  test("an invite that isn't there is a 404", async () => {
    const { service, ana, ids } = await shared();
    assert.deepEqual(await refusal(await cancel(service, ana, ids.cy)), [404, "no_invite"]);
  });

  test("a cancelled invite can be sent again", async () => {
    const { service, ana, ids } = await shared();
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
    assert.equal((await cancel(service, ana, ids.cy)).status, 204);
    assert.equal((await invite(service, ana, ids.cy)).status, 204);
  });
});
