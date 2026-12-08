import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  collaborationMemberRows,
  contributionLength,
  inviteSearchRows,
  memberContributions,
  pendingInviteRows,
  receivedInviteLine,
  type CollaborationMember,
} from "./index.ts";

const member = (
  accountId: string,
  name: string | null,
  extra: Partial<CollaborationMember> = {},
): CollaborationMember => ({
  accountId,
  name,
  photoUrl: null,
  joinedAt: 0,
  owner: false,
  self: false,
  ...extra,
});

const MEMBERS = [
  member("leo", "Leo Perez", { owner: true, self: true }),
  member("ana", "Ana Souza"),
  member("bia", "Bia"),
];

const minutes = (count: number): number => count * 60_000;

describe("a member's minutes", () => {
  test("add up the known lengths of the songs each one added", () => {
    const totals = memberContributions([
      { addedBy: "ana", durationMs: minutes(3) },
      { addedBy: "ana", durationMs: minutes(4) },
      { addedBy: "leo", durationMs: minutes(2) },
      { addedBy: "leo", durationMs: null },
      { addedBy: null, durationMs: minutes(9) },
      { durationMs: minutes(9) },
    ]);
    assert.deepEqual(
      [...totals],
      [
        ["ana", minutes(7)],
        ["leo", minutes(2)],
      ],
    );
  });

  test("read as a list's length, with none as 0 min", () => {
    assert.equal(contributionLength(0), "0 min");
    assert.equal(contributionLength(minutes(42)), "42 min");
    assert.equal(contributionLength(minutes(72)), "1 h 12 min");
    assert.equal(contributionLength(minutes(72), "pt-BR"), "1 h 12 min");
  });

  test("show on each member's row, in the service's order", () => {
    const rows = collaborationMemberRows(MEMBERS, new Map([["ana", minutes(42)]]), { owned: true });
    assert.deepEqual(
      rows.map(({ name, minutes, removable }) => [name, minutes, removable]),
      [
        ["Leo Perez", "0 min", false],
        ["Ana Souza", "42 min", true],
        ["Bia", "0 min", true],
      ],
    );
    assert.equal(rows[1]?.label, "Ana Souza, 42 min added");
  });
});

describe("pending invites", () => {
  const invites = [
    { accountId: "caio", name: "Caio", photoUrl: null, invitedBy: "ana" },
    { accountId: "duda", name: "Duda", photoUrl: null, invitedBy: "leo" },
  ];

  test("say who sent them, and the owner cancels any", () => {
    const rows = pendingInviteRows(invites, MEMBERS);
    assert.deepEqual(
      rows.map(({ name, line, cancellable }) => [name, line, cancellable]),
      [
        ["Caio", "Invited by Ana Souza", true],
        ["Duda", "Invited by you", true],
      ],
    );
  });

  test("another member cancels only their own", () => {
    const asAna = MEMBERS.map((each) => ({ ...each, self: each.accountId === "ana" }));
    const rows = pendingInviteRows(invites, asAna, "pt-BR");
    assert.deepEqual(
      rows.map(({ line, cancellable }) => [line, cancellable]),
      [
        ["Convidado por você", true],
        ["Convidado por Leo Perez", false],
      ],
    );
  });
});

describe("the invite search", () => {
  const accounts = [
    { accountId: "leo", name: "Leo Perez", photoUrl: null },
    { accountId: "ana", name: "Ana Souza", photoUrl: null },
    { accountId: "caio", name: "Caio Antônio", photoUrl: null },
    { accountId: "duda", name: "Duda Santos", photoUrl: null },
    { accountId: "x", name: null, photoUrl: null },
  ];
  const search = (query: string) =>
    inviteSearchRows(query, accounts, {
      members: MEMBERS,
      invites: [{ accountId: "caio", name: "Caio", photoUrl: null, invitedBy: "ana" }],
    }).map(({ name, state }) => [name, state]);

  test("finds names by every word, accents and case aside, and leaves the searcher out", () => {
    assert.deepEqual(search("an"), [
      ["Ana Souza", "member"],
      ["Caio Antônio", "invited"],
      ["Duda Santos", "invite"],
    ]);
    assert.deepEqual(search("ANTONIO caio"), [["Caio Antônio", "invited"]]);
    assert.deepEqual(search("leo"), []);
  });

  test("finds no one before a word is typed", () => {
    assert.deepEqual(search("  "), []);
  });
});

test("a received invite says who sent it and how many songs", () => {
  const invite = {
    id: "1",
    playlistName: "Road Trip",
    songCount: 23,
    from: { accountId: "ana", name: "Ana Souza", photoUrl: null },
  };
  assert.equal(receivedInviteLine(invite), "Ana invited you · 23 songs");
  assert.equal(receivedInviteLine(invite, "pt-BR"), "Ana te convidou · 23 músicas");
});
