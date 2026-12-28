import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  collaborationMemberRows,
  contributionLength,
  inviteSearchRows,
  inviteSearchView,
  memberContributions,
  pendingInviteRows,
  queueEntryAdder,
  queueReservesAdderCell,
  receivedInviteLine,
  spokenWithAdder,
  type CollaborationMember,
  type QueueContext,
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

  test("count only the songs still in the playlist", () => {
    const totals = memberContributions([
      { addedBy: "ana", durationMs: minutes(3) },
      { addedBy: "ana", durationMs: minutes(5), removedAt: 100 },
      { addedBy: "ana", durationMs: minutes(4), removedAt: 100, restoredAt: 200 },
      { addedBy: "ana", durationMs: minutes(6), removedAt: 300, restoredAt: 200 },
      { addedBy: "ana", durationMs: minutes(1), removedAt: null, restoredAt: null },
    ]);
    assert.deepEqual([...totals], [["ana", minutes(8)]]);
  });

  test("leave out who isn't a member", () => {
    const rows = collaborationMemberRows(
      MEMBERS,
      memberContributions([
        { addedBy: "gone", durationMs: minutes(9) },
        { addedBy: "bia", durationMs: minutes(1) },
      ]),
      { owned: true },
    );
    assert.deepEqual(
      rows.map(({ accountId, minutes }) => [accountId, minutes]),
      [
        ["leo", "0 min"],
        ["ana", "0 min"],
        ["bia", "1 min"],
      ],
    );
  });

  test("read as a list's length, with none as 0 min", () => {
    assert.equal(contributionLength(0), "0 min");
    assert.equal(contributionLength(minutes(42)), "42 min");
    assert.equal(contributionLength(minutes(72)), "1 h 12 min");
    assert.equal(contributionLength(0, "pt-BR"), "0 min");
    assert.equal(contributionLength(minutes(42), "pt-BR"), "42 min");
    assert.equal(contributionLength(minutes(72), "pt-BR"), "1 h 12 min");
  });

  test("list the owner first, then the others in the order they joined", () => {
    const rows = collaborationMemberRows(
      [
        member("bia", "Bia", { joinedAt: 30 }),
        member("ana", "Ana Souza", { joinedAt: 20, self: true }),
        member("leo", "Leo Perez", { joinedAt: 40, owner: true }),
        member("caio", "Caio", { joinedAt: 10 }),
      ],
      new Map(),
      { owned: false },
      "pt-BR",
    );
    assert.deepEqual(
      rows.map(({ accountId, detail, removable }) => [accountId, detail, removable]),
      [
        ["leo", "Dono", false],
        ["caio", "Colaborador", false],
        ["ana", "Colaborador · você", false],
        ["bia", "Colaborador", false],
      ],
    );
  });

  test("carry each row's own member, whatever order they came in", () => {
    const bia = member("bia", "Bia", { joinedAt: 30 });
    const leo = member("leo", "Leo Perez", { joinedAt: 40, owner: true, self: true });
    const caio = member("caio", "Caio", { joinedAt: 10 });
    const rows = collaborationMemberRows([bia, leo, caio], new Map(), { owned: true });
    assert.deepEqual(
      rows.map((row) => row.member),
      [leo, caio, bia],
    );
  });

  test("show on each member's row, the owner marked and removable by them alone", () => {
    const rows = collaborationMemberRows(MEMBERS, new Map([["ana", minutes(42)]]), { owned: true });
    assert.deepEqual(
      rows.map(({ name, detail, minutes, removable }) => [name, detail, minutes, removable]),
      [
        ["Leo Perez", "Owner · You", "0 min", false],
        ["Ana Souza", "Collaborator", "42 min", true],
        ["Bia", "Collaborator", "0 min", true],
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

  const view = (
    query: string,
    found: Parameters<typeof inviteSearchView>[1],
    language?: "pt-BR",
  ) => {
    const { rows, line } = inviteSearchView(
      query,
      found,
      { members: MEMBERS, invites: [] },
      language,
    );
    return { rows: rows.map(({ name, state }) => [name, state]), line };
  };

  test("says what it finds before a word is typed, whatever the last answer", () => {
    assert.deepEqual(view(" ", { query: "an", accounts }), {
      rows: [],
      line: "Search by the Google account's name.",
    });
    assert.deepEqual(view("", null, "pt-BR"), {
      rows: [],
      line: "Busque pelo nome da conta Google.",
    });
  });

  test("lists the latest answer's accounts that hold the words typed since", () => {
    assert.deepEqual(view("dud", { query: "d", accounts }), {
      rows: [["Duda Santos", "invite"]],
      line: null,
    });
  });

  test("says no one has that name only once the service answered for it", () => {
    assert.deepEqual(view("Zé ", { query: "ze", accounts: [] }), {
      rows: [],
      line: "No one on Wave by that name.",
    });
    assert.deepEqual(view("zed", { query: "ze", accounts: [] }), { rows: [], line: null });
    assert.deepEqual(view("zed", null), { rows: [], line: null });
  });

  test("offline or failed, says so in a quiet line", () => {
    assert.deepEqual(view("an", { query: "an", problem: "offline" }), {
      rows: [],
      line: "You're offline. Try again when you're online.",
    });
    assert.deepEqual(view("an", { query: "a", problem: "failed" }, "pt-BR"), {
      rows: [],
      line: "Algo deu errado. Tente novamente mais tarde.",
    });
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

describe("Up Next's adder cell", () => {
  const collaborative = new Map([["7", MEMBERS]]);
  const adders = new Map([
    [1, "ana"],
    [2, "gone"],
  ]);
  const cell = (context: QueueContext | null, itemId?: number) =>
    queueEntryAdder(context, itemId, {
      membersOf: (playlistId) => collaborative.get(playlistId),
      adderOf: (id) => adders.get(id),
    });

  test("names who added the entry while a collaborative playlist plays", () => {
    assert.deepEqual(cell({ kind: "playlist", id: "7" }, 1), {
      initial: "A",
      name: "Ana Souza",
      photoUrl: null,
    });
  });

  test("shows no one for an entry without a place in it, or added by a non-member", () => {
    assert.equal(cell({ kind: "playlist", id: "7" }), null);
    assert.equal(cell({ kind: "playlist", id: "7" }, 2), null);
    assert.equal(cell({ kind: "playlist", id: "7" }, 3), null);
  });

  test("is reserved on every row while a collaborative playlist plays, and nowhere else", () => {
    const reserved = (context: QueueContext | null) =>
      queueReservesAdderCell(context, (playlistId) => collaborative.get(playlistId));
    assert.equal(reserved({ kind: "playlist", id: "7" }), true);
    assert.equal(reserved({ kind: "playlist", id: "8" }), false);
    assert.equal(reserved({ kind: "album", id: "7" }), false);
    assert.equal(reserved({ kind: "playlist", id: null }), false);
    assert.equal(reserved(null), false);
  });

  test("shows no one outside a collaborative playlist", () => {
    assert.equal(cell({ kind: "playlist", id: "8" }, 1), null);
    assert.equal(cell({ kind: "album", id: "7" }, 1), null);
    assert.equal(cell({ kind: "playlist", id: null }, 1), null);
    assert.equal(cell(null, 1), null);
  });
});

describe("the playing song's adder, spoken", () => {
  const adder = queueEntryAdder({ kind: "playlist", id: "7" }, 1, {
    membersOf: () => MEMBERS,
    adderOf: () => "ana",
  });

  test("ends the label with who added the song", () => {
    assert.equal(spokenWithAdder("Show player", adder?.name), "Show player, Added by Ana Souza");
    assert.equal(
      spokenWithAdder("Djavan", adder?.name, "pt-BR"),
      "Djavan, Adicionada por Ana Souza",
    );
  });

  test("leaves the label as it is for a song no one is shown for", () => {
    const lined = queueEntryAdder({ kind: "playlist", id: "7" }, undefined, {
      membersOf: () => MEMBERS,
      adderOf: () => "ana",
    });
    assert.equal(spokenWithAdder("Show player", lined?.name), "Show player");
    assert.equal(spokenWithAdder("Show player", undefined, "pt-BR"), "Show player");
  });
});
