import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  accountCall,
  collaborationAnswer,
  createInviteCall,
  endCollaborationCall,
  isCollaborationRequest,
  joinInviteCall,
  leaveCollaborationCall,
  lookUpInviteCall,
  makeCollaborationCall,
  membersCall,
  orbitSummary,
  orbitsCall,
  playlistPullCall,
  playlistPushCall,
  putOrbitCall,
  readCollaborationMember,
  readInviteCall,
  removeMemberCall,
  removeOrbitCall,
  turnOffInviteCall,
  type CollaborationCall,
  type OrbitSummary,
} from "./index.ts";

const LIST = "5f0c1a2b3c4d5e6f708192a3b4c5d6e7";
const ANA = "0b6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKEN = "A".repeat(43);
const PHOTO = "https://lh3.googleusercontent.com/a/ana=s96-c";

const SUMMARY: OrbitSummary = orbitSummary({
  at: 1_800_000_000_000,
  orbit: Array.from({ length: 9 }, (_, n) => ({
    title: `Song ${n}`,
    credit: "Bo",
    album: null,
    albumArtist: "Bo",
    discNumber: null,
    trackNumber: null,
    durationMs: null,
    videoId: null,
  })),
  taste: { at: 1_800_000_000_000, songs: new Map(), artists: new Map(), genres: new Map() },
  dislikes: [],
  librarySong: () => undefined,
})!;

const collaboration = {
  playlistId: LIST,
  members: [
    {
      accountId: ANA,
      name: "Ana Souza",
      photoUrl: PHOTO,
      joinedAt: 1,
      owner: true,
      self: true,
    },
    { accountId: "bea", name: null, photoUrl: null, joinedAt: 2, owner: false, self: false },
  ],
};

const every: readonly CollaborationCall<unknown>[] = [
  accountCall({ name: "Ana Souza", photoUrl: PHOTO }),
  makeCollaborationCall(LIST),
  endCollaborationCall(LIST),
  membersCall(LIST),
  removeMemberCall(LIST, ANA),
  leaveCollaborationCall(LIST),
  createInviteCall(LIST),
  readInviteCall(LIST),
  turnOffInviteCall(LIST),
  lookUpInviteCall(TOKEN),
  joinInviteCall(TOKEN),
  playlistPushCall(LIST, "{}"),
  playlistPullCall(LIST, null),
  playlistPullCall(LIST, "17"),
  putOrbitCall(SUMMARY),
  removeOrbitCall(),
  orbitsCall(),
];

describe("collaboration requests", () => {
  test("each route of the sync service is called as its README names it", () => {
    assert.deepEqual(
      every.map(({ request }) => request),
      [
        {
          method: "PUT",
          path: "/v1/account/name",
          body: `{"name":"Ana Souza","photoUrl":"${PHOTO}"}`,
        },
        { method: "POST", path: "/v1/collaboration", body: `{"playlistId":"${LIST}"}` },
        { method: "DELETE", path: `/v1/collaboration?playlist=${LIST}`, body: null },
        { method: "GET", path: `/v1/collaboration/members?playlist=${LIST}`, body: null },
        {
          method: "DELETE",
          path: `/v1/collaboration/members?playlist=${LIST}&account=${ANA}`,
          body: null,
        },
        { method: "DELETE", path: `/v1/collaboration/membership?playlist=${LIST}`, body: null },
        { method: "POST", path: "/v1/collaboration/invite", body: `{"playlistId":"${LIST}"}` },
        { method: "GET", path: `/v1/collaboration/invite?playlist=${LIST}`, body: null },
        { method: "DELETE", path: `/v1/collaboration/invite?playlist=${LIST}`, body: null },
        { method: "POST", path: "/v1/invite", body: `{"token":"${TOKEN}"}` },
        { method: "POST", path: "/v1/invite/join", body: `{"token":"${TOKEN}"}` },
        { method: "POST", path: `/v1/collaboration/push?playlist=${LIST}`, body: "{}" },
        { method: "GET", path: `/v1/collaboration/pull?playlist=${LIST}`, body: null },
        { method: "GET", path: `/v1/collaboration/pull?playlist=${LIST}&since=17`, body: null },
        { method: "PUT", path: "/v1/orbit", body: JSON.stringify(SUMMARY) },
        { method: "DELETE", path: "/v1/orbit", body: null },
        { method: "GET", path: "/v1/orbits", body: null },
      ],
    );
  });

  test("the account's name and photo go in one request, each only when given", () => {
    assert.deepEqual(
      [accountCall({ name: "Ana Souza" }), accountCall({ photoUrl: PHOTO })].map(
        ({ request }) => request,
      ),
      [
        { method: "PUT", path: "/v1/account/name", body: '{"name":"Ana Souza"}' },
        { method: "PUT", path: "/v1/account/name", body: `{"photoUrl":"${PHOTO}"}` },
      ],
    );
  });

  test("an invite token goes in the body, never in a path", () => {
    for (const call of [lookUpInviteCall(TOKEN), joinInviteCall(TOKEN)])
      assert.ok(!call.request.path.includes(TOKEN));
  });

  test("every request a call makes passes the check the phone and the desktop apply", () => {
    for (const { request } of every)
      assert.ok(isCollaborationRequest(request.method, request.path), request.path);
  });

  test("the check refuses other methods, other routes and other query shapes", () => {
    for (const [method, path] of [
      ["GET", "/v1/collaboration"],
      ["PUT", "/v1/collaboration"],
      ["POST", "/v1/collaboration?playlist=x"],
      ["GET", "/v1/account/name"],
      ["PUT", "/v1/account/photo"],
      ["DELETE", "/v1/account"],
      ["DELETE", "/v1/collaboration"],
      ["DELETE", "/v1/collaboration?playlist="],
      ["DELETE", "/v1/collaboration?playlist=a/../../soulseek"],
      ["DELETE", "/v1/collaboration?playlist=a%2F.."],
      ["DELETE", "/v1/collaboration?playlist=a&account=b"],
      ["GET", "/v1/collaboration/members?playlist=a&account=b"],
      ["DELETE", "/v1/collaboration/members?playlist=a"],
      ["DELETE", "/v1/collaboration/members?account=b&playlist=a"],
      ["POST", "/v1/collaboration/membership?playlist=a"],
      ["GET", "/v1/invite"],
      ["POST", "/v1/invite?token=abc"],
      ["GET", "/v1/collaboration/pull?playlist=a&since=1&more=1"],
      ["GET", "/v1/collaboration/pull?since=1&playlist=a"],
      ["POST", "/v1/collaboration/push"],
      ["POST", "/v1/collaboration/push?playlist=a#x"],
      ["GET", "/invite"],
      ["POST", "/v1/push"],
      ["GET", "/v1/orbit"],
      ["POST", "/v1/orbit"],
      ["PUT", "/v1/orbits"],
      ["DELETE", "/v1/orbits"],
      ["PUT", "/v1/orbit?account=a"],
      ["GET", "/v1/orbits?account=a"],
      ["GET", "/v1/orbits/a"],
    ] as const)
      assert.equal(isCollaborationRequest(method, path), false, `${method} ${path}`);
  });

  test("a call answered 2xx gives what its route answers", () => {
    assert.deepEqual(collaborationAnswer(membersCall(LIST), 200, JSON.stringify(collaboration)), {
      type: "done",
      value: collaboration,
    });
    assert.deepEqual(collaborationAnswer(leaveCollaborationCall(LIST), 204, ""), {
      type: "done",
      value: null,
    });
    assert.deepEqual(
      collaborationAnswer(
        createInviteCall(LIST),
        200,
        '{"url":"https://sync.example/invite#abc","expiresAt":9}',
      ),
      { type: "done", value: { url: "https://sync.example/invite#abc", expiresAt: 9 } },
    );
    assert.deepEqual(
      collaborationAnswer(readInviteCall(LIST), 200, '{"invite":{"createdAt":1,"expiresAt":9}}'),
      { type: "done", value: { createdAt: 1, expiresAt: 9 } },
    );
    assert.deepEqual(collaborationAnswer(readInviteCall(LIST), 200, '{"invite":null}'), {
      type: "done",
      value: null,
    });
    assert.deepEqual(
      collaborationAnswer(
        lookUpInviteCall(TOKEN),
        200,
        `{"playlistId":"${LIST}","playlistName":"Road trip","ownerName":null}`,
      ),
      { type: "done", value: { playlistId: LIST, playlistName: "Road trip", ownerName: null } },
    );
    assert.deepEqual(
      collaborationAnswer(joinInviteCall(TOKEN), 200, JSON.stringify(collaboration)),
      { type: "done", value: collaboration },
    );
    assert.deepEqual(
      collaborationAnswer(
        playlistPushCall(LIST, "{}"),
        200,
        '{"accepted":{},"corrected":{"playlistEntries":[{"id":"e1","changedAt":5}]}}',
      ),
      {
        type: "done",
        value: { corrected: [{ table: "playlistEntries", id: "e1", changedAt: 5 }] },
      },
    );
    const pulled = collaborationAnswer(
      playlistPullCall(LIST, null),
      200,
      '{"playlists":[],"playlistEntries":[],"cursor":"4","more":false}',
    );
    assert.equal(pulled.type, "done");
    assert.equal(pulled.type === "done" && pulled.value.cursor, "4");
  });

  test("a member list leaves out what isn't a member's and keeps no email", () => {
    const answer = collaborationAnswer(
      membersCall(LIST),
      200,
      JSON.stringify({
        playlistId: LIST,
        members: [
          { ...collaboration.members[0], email: "ana@example.com" },
          { accountId: 7, name: "?", joinedAt: 1, owner: false, self: false },
          "nobody",
        ],
      }),
    );
    assert.deepEqual(answer, {
      type: "done",
      value: { playlistId: LIST, members: [collaboration.members[0]] },
    });
  });

  test("a photo address off Google's photo host reads as none, and the member stays", () => {
    for (const photoUrl of ["https://example.com/a.jpg", "http://lh3.googleusercontent.com/a", 7]) {
      const answer = collaborationAnswer(
        membersCall(LIST),
        200,
        JSON.stringify({ playlistId: LIST, members: [{ ...collaboration.members[0], photoUrl }] }),
      );
      assert.deepEqual(answer, {
        type: "done",
        value: { playlistId: LIST, members: [{ ...collaboration.members[0], photoUrl: null }] },
      });
    }
  });

  test("a 2xx answer that isn't the route's shape is a failure", () => {
    const cases: readonly [CollaborationCall<unknown>, string][] = [
      [membersCall(LIST), "{}"],
      [joinInviteCall(TOKEN), "not json"],
      [createInviteCall(LIST), '{"url":1}'],
      [readInviteCall(LIST), "{}"],
      [lookUpInviteCall(TOKEN), '{"playlistId":"x"}'],
      [playlistPullCall(LIST, null), "{}"],
    ];
    for (const [call, body] of cases)
      assert.deepEqual(collaborationAnswer(call, 200, body), { type: "failed", status: 200 });
  });

  test("each refusal of the service reaches the caller as its own result", () => {
    const cases: readonly [CollaborationCall<unknown>, number, string, unknown][] = [
      [membersCall(LIST), 403, '{"error":"not_member"}', { refusal: "notMember" }],
      [endCollaborationCall(LIST), 403, '{"error":"not_owner"}', { refusal: "notOwner" }],
      [
        leaveCollaborationCall(LIST),
        403,
        '{"error":"owner_cannot_leave"}',
        { refusal: "ownerCannotLeave" },
      ],
      [playlistPushCall(LIST, "{}"), 403, '{"error":"deleted"}', { refusal: "deleted" }],
      [makeCollaborationCall(LIST), 404, '{"error":"not_found"}', { refusal: "notFound" }],
      [makeCollaborationCall(LIST), 409, '{"error":"taken"}', { refusal: "taken" }],
      [lookUpInviteCall(TOKEN), 404, '{"error":"not_found"}', { refusal: "linkNotValid" }],
      [joinInviteCall(TOKEN), 404, '{"error":"not_found"}', { refusal: "linkNotValid" }],
      [joinInviteCall(TOKEN), 410, '{"error":"invite_ended"}', { refusal: "linkNotValid" }],
      [
        playlistPushCall(LIST, "{}"),
        413,
        '{"error":"limit","limit":"maxCollaborativeSongs"}',
        { refusal: "full", limit: "maxCollaborativeSongs" },
      ],
      [
        joinInviteCall(TOKEN),
        403,
        '{"error":"limit","limit":"maxAccounts"}',
        { refusal: "full", limit: "maxAccounts" },
      ],
    ];
    for (const [call, status, body, expected] of cases)
      assert.deepEqual(
        collaborationAnswer(call, status, body),
        { type: "refused", ...(expected as object) },
        `${call.request.path} ${status} ${body}`,
      );
  });

  test("an answer that isn't a refusal is a failure, with its status", () => {
    for (const [status, body] of [
      [400, '{"error":"bad_request"}'],
      [429, '{"error":"limit","limit":"maxRequestsPerMinute"}'],
      [500, '{"error":"internal"}'],
      [503, '{"error":"busy"}'],
      [403, '{"error":"something_new"}'],
      [404, "<html>"],
      [302, ""],
    ] as const)
      assert.deepEqual(collaborationAnswer(membersCall(LIST), status, body), {
        type: "failed",
        status,
      });
  });
});

const BO = "1c7f2b3c-4d5e-4f60-9b0c-1d2e3f4a5b6c";
const BO_PHOTO = "https://lh3.googleusercontent.com/a/bo=s96-c";

/** One orbit as `GET /v1/orbits` serves it: Bo's, unless [over] says otherwise. */
const row = (over: Record<string, unknown> = {}) => ({
  accountId: BO,
  name: "Bo Lima",
  photoUrl: BO_PHOTO,
  summary: SUMMARY,
  ...over,
});

/** What `GET /v1/orbits` answering [orbits] reads as. */
const readOrbits = (orbits: unknown) =>
  collaborationAnswer(orbitsCall(), 200, JSON.stringify({ orbits }));

describe("orbitsCall", () => {
  test("reads each served orbit with who it is", () => {
    assert.deepEqual(readOrbits([row(), row({ accountId: "cai", name: "Cai", photoUrl: null })]), {
      type: "done",
      value: [
        { accountId: BO, name: "Bo Lima", photo: BO_PHOTO, summary: SUMMARY },
        { accountId: "cai", name: "Cai", photo: null, summary: SUMMARY },
      ],
    });
  });

  test("a photo that isn't an account photo's address reads as none", () => {
    assert.deepEqual(readOrbits([row({ photoUrl: "https://example.com/bo.png" })]), {
      type: "done",
      value: [{ accountId: BO, name: "Bo Lima", photo: null, summary: SUMMARY }],
    });
  });

  test("leaves out a row without a name or without a summary's shape", () => {
    assert.deepEqual(
      readOrbits([
        row({ accountId: "nameless", name: null }),
        row({ accountId: "short", summary: { ...SUMMARY, orbit: SUMMARY.orbit.slice(0, 8) } }),
        row({ accountId: 7 }),
        "bo",
        row(),
      ]),
      {
        type: "done",
        value: [{ accountId: BO, name: "Bo Lima", photo: BO_PHOTO, summary: SUMMARY }],
      },
    );
  });

  test("an answer without a list of orbits is a failure", () => {
    for (const body of ["[]", "{}", '{"orbits":{}}', "<html>"])
      assert.deepEqual(collaborationAnswer(orbitsCall(), 200, body), {
        type: "failed",
        status: 200,
      });
  });

  test("a summary past the service's cap is refused as full", () => {
    assert.deepEqual(
      collaborationAnswer(
        putOrbitCall(SUMMARY),
        413,
        '{"error":"limit","limit":"maxOrbitSummaryBytes"}',
      ),
      { type: "refused", refusal: "full", limit: "maxOrbitSummaryBytes" },
    );
  });
});

describe("readCollaborationMember", () => {
  test("reads a member as the service sends it", () => {
    assert.deepEqual(readCollaborationMember(collaboration.members[0]), collaboration.members[0]);
  });

  test("a member kept before photos were kept reads as having none", () => {
    const { photoUrl: _, ...stored } = collaboration.members[0]!;
    assert.deepEqual(readCollaborationMember(stored), { ...stored, photoUrl: null });
  });

  test("gives null for what isn't a member", () => {
    assert.equal(readCollaborationMember("ana"), null);
    assert.equal(readCollaborationMember({ ...collaboration.members[0], accountId: 7 }), null);
  });
});
