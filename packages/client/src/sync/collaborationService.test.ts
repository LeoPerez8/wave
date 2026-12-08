import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { collaborationService, type CollaborationTransport } from "./collaborationService.ts";

const LIST = "5f0c1a2b3c4d5e6f708192a3b4c5d6e7";
const BEA = "0b6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b";

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: string | null;
}

/** A transport that answers [reply] and keeps what was sent, or rejects with [error]. */
const transport = (
  reply: { readonly status: number; readonly body: string },
  error?: unknown,
): CollaborationTransport & { readonly sent: Sent[] } => {
  const sent: Sent[] = [];
  return {
    sent,
    request: async (method, path, body) => {
      sent.push({ method, path, body });
      if (error !== undefined) throw error;
      return reply;
    },
  };
};

const coded = (code: string): Error => Object.assign(new Error(code), { code });

const collaboration = {
  playlistId: LIST,
  members: [
    { accountId: "ana", name: "Ana", photoUrl: null, joinedAt: 1, owner: true, self: true },
  ],
};

describe("collaborationService", () => {
  test("each route goes through the transport and answers what the service did", async () => {
    const service = transport({ status: 200, body: JSON.stringify(collaboration) });
    const calls = collaborationService(service);
    assert.deepEqual(await calls.acceptInvite(LIST), { type: "done", value: collaboration });
    assert.deepEqual(service.sent, [
      { method: "POST", path: "/v1/invites/accept", body: `{"playlistId":"${LIST}"}` },
    ]);
  });

  test("every call of the service is there", async () => {
    const service = transport({ status: 204, body: "" });
    const calls = collaborationService(service);
    await calls.setAccount({
      name: "Ana",
      photoUrl: "https://lh3.googleusercontent.com/a/ana=s96-c",
    });
    await calls.make(LIST);
    await calls.end(LIST);
    await calls.members(LIST);
    await calls.removeMember(LIST, "bea");
    await calls.leave(LIST);
    await calls.searchAccounts("bea");
    await calls.invite(LIST, BEA);
    await calls.cancelInvite(LIST, BEA);
    await calls.sentInvites(LIST);
    await calls.receivedInvites();
    await calls.acceptInvite(LIST);
    await calls.declineInvite(LIST);
    await calls.push(LIST, "{}");
    await calls.pull(LIST, "3");
    assert.deepEqual(
      service.sent.map(({ method, path }) => `${method} ${path.split("?")[0]}`),
      [
        "PUT /v1/account/name",
        "POST /v1/collaboration",
        "DELETE /v1/collaboration",
        "GET /v1/collaboration/members",
        "DELETE /v1/collaboration/members",
        "DELETE /v1/collaboration/membership",
        "GET /v1/accounts/search",
        "POST /v1/collaboration/invites",
        "DELETE /v1/collaboration/invites",
        "GET /v1/collaboration/invites",
        "GET /v1/invites",
        "POST /v1/invites/accept",
        "POST /v1/invites/decline",
        "POST /v1/collaboration/push",
        "GET /v1/collaboration/pull",
      ],
    );
  });

  test("the invite search sends the text and answers the accounts found", async () => {
    const bea = { accountId: BEA, name: "Bea Lima", photoUrl: null };
    const service = transport({ status: 200, body: JSON.stringify({ accounts: [bea] }) });
    assert.deepEqual(await collaborationService(service).searchAccounts("João Li"), {
      type: "done",
      value: [bea],
    });
    assert.deepEqual(service.sent, [
      { method: "GET", path: "/v1/accounts/search?q=Jo%C3%A3o%20Li", body: null },
    ]);
  });

  test("a member invites an account by its id, and cancels that invite", async () => {
    const service = transport({ status: 204, body: "" });
    const calls = collaborationService(service);
    assert.deepEqual(await calls.invite(LIST, BEA), { type: "done", value: null });
    assert.deepEqual(await calls.cancelInvite(LIST, BEA), { type: "done", value: null });
    assert.deepEqual(service.sent, [
      {
        method: "POST",
        path: "/v1/collaboration/invites",
        body: `{"playlistId":"${LIST}","accountId":"${BEA}"}`,
      },
      {
        method: "DELETE",
        path: `/v1/collaboration/invites?playlist=${LIST}&account=${BEA}`,
        body: null,
      },
    ]);
  });

  test("a playlist's pending invites name who sent each", async () => {
    const invite = { accountId: BEA, name: "Bea", photoUrl: null, invitedBy: "ana", createdAt: 3 };
    const service = transport({ status: 200, body: JSON.stringify({ invites: [invite] }) });
    assert.deepEqual(await collaborationService(service).sentInvites(LIST), {
      type: "done",
      value: [invite],
    });
    assert.deepEqual(service.sent, [
      { method: "GET", path: `/v1/collaboration/invites?playlist=${LIST}`, body: null },
    ]);
  });

  test("the account's invites come with their playlist's preview", async () => {
    const invite = {
      playlistId: LIST,
      playlistName: "Road trip",
      songCount: 0,
      from: { accountId: "ana", name: "Ana", photoUrl: null },
      createdAt: 9,
      members: [{ ...collaboration.members[0], self: false }],
      entries: [],
    };
    const service = transport({ status: 200, body: JSON.stringify({ invites: [invite] }) });
    assert.deepEqual(await collaborationService(service).receivedInvites(), {
      type: "done",
      value: [invite],
    });
    assert.deepEqual(service.sent, [{ method: "GET", path: "/v1/invites", body: null }]);
  });

  test("declining an invite tells the service which playlist", async () => {
    const service = transport({ status: 204, body: "" });
    assert.deepEqual(await collaborationService(service).declineInvite(LIST), {
      type: "done",
      value: null,
    });
    assert.deepEqual(service.sent, [
      { method: "POST", path: "/v1/invites/decline", body: `{"playlistId":"${LIST}"}` },
    ]);
  });

  test("a refusal is told apart from a failure and from being offline", async () => {
    const refused = collaborationService(transport({ status: 404, body: '{"error":"no_invite"}' }));
    assert.deepEqual(await refused.acceptInvite(LIST), { type: "refused", refusal: "noInvite" });

    const failing = collaborationService(transport({ status: 503, body: '{"error":"busy"}' }));
    assert.deepEqual(await failing.members(LIST), { type: "failed", status: 503 });

    const offline = collaborationService(
      transport({ status: 0, body: "" }, coded("ERR_WAVE_OFFLINE")),
    );
    assert.deepEqual(await offline.members(LIST), { type: "offline" });
  });

  test("nothing sent (signed out, out of reach, the session ended) is a failure", async () => {
    for (const code of [
      "ERR_WAVE_SIGNED_OUT",
      "ERR_WAVE_UNREACHABLE",
      "ERR_WAVE_SESSION_ENDED",
      "ERR_WAVE_FORBIDDEN_REQUEST",
    ]) {
      const calls = collaborationService(transport({ status: 0, body: "" }, coded(code)));
      assert.deepEqual(await calls.leave(LIST), { type: "failed", status: null }, code);
    }
  });

  test("an error that isn't the account's is not hidden", async () => {
    const calls = collaborationService(transport({ status: 0, body: "" }, new TypeError("bug")));
    await assert.rejects(calls.leave(LIST), TypeError);
  });
});
