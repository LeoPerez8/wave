import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  collaborationFailure,
  collaborativeMemberRows,
  collaborativeSignInAlert,
  confirmEndCollaboration,
  confirmLeavePlaylist,
  confirmMakeCollaborative,
  confirmRemoveMember,
  confirmsFirst,
  confirmPlaylistDeletion,
  isDestructiveAction,
  itemActions,
  type ActionItem,
  type CollaborationMember,
  type ItemActionEntry,
} from "./index.ts";

const names = (entries: readonly ItemActionEntry[]): string[] =>
  entries.map((entry) => entry.action);

const menu = (item: ActionItem): string[] =>
  names(itemActions({ kind: "playlist", items: [item], here: "/" }));

/** The selection bar's entries for [items]. */
const bar = (items: ActionItem[]): string[] =>
  names(
    itemActions({
      kind: "playlist",
      items,
      here: "/library/playlists",
      surface: "selection",
    }),
  );

/** The entries after Share, where the collaborative ones go. */
const afterShare = (entries: readonly string[]): string[] =>
  entries.slice(entries.indexOf("share") + 1);

describe("a playlist's menu", () => {
  test("an ordinary playlist offers Make Collaborative after Share, then Delete Playlist", () => {
    assert.deepEqual(afterShare(menu({})), ["makeCollaborative", "deletePlaylist"]);
  });

  test("the owner gets Collaboration, and keeps Delete Playlist", () => {
    assert.deepEqual(afterShare(menu({ collaboration: "owner" })), [
      "collaboration",
      "deletePlaylist",
    ]);
  });

  test("another member gets Collaboration, and Leave Playlist in place of Delete Playlist", () => {
    const entries = menu({ collaboration: "member" });
    assert.deepEqual(afterShare(entries), ["collaboration", "leavePlaylist"]);
    for (const ownerOnly of ["deletePlaylist", "makeCollaborative"])
      assert.ok(!entries.includes(ownerOnly), ownerOnly);
  });

  test("any member renames", () => {
    assert.ok(menu({ collaboration: "member" }).includes("renamePlaylist"));
  });

  test("Fix Songs still comes just before Delete Playlist or Leave Playlist", () => {
    const songs = [{ fixable: true }];
    const subject = (collaboration?: "owner" | "member") =>
      names(
        itemActions({
          kind: "playlist",
          items: [{ songs, ...(collaboration === undefined ? {} : { collaboration }) }],
          here: "/",
          onlineLookups: true,
        }),
      );
    assert.deepEqual(subject("owner").slice(-2), ["fixSongs", "deletePlaylist"]);
    assert.deepEqual(subject("member").slice(-2), ["fixSongs", "leavePlaylist"]);
  });

  test("selected playlists offer Delete Playlists only when none is another account's", () => {
    assert.ok(bar([{}, { collaboration: "owner" }]).includes("deletePlaylists"));
    assert.ok(!bar([{}, { collaboration: "member" }]).includes("deletePlaylists"));
    // The bar has no collaborative entries: they are a single playlist's.
    for (const entry of bar([{}, {}]))
      assert.ok(!["makeCollaborative", "collaboration"].includes(entry), entry);
  });

  test("one checked playlist of another account's leaves from the bar, where its own deletes", () => {
    assert.equal(bar([{ collaboration: "member" }]).at(-1), "leavePlaylist");
    assert.equal(bar([{ collaboration: "owner" }]).at(-1), "deletePlaylist");
  });

  test("Leave Playlist is destructive and asks first", () => {
    assert.ok(isDestructiveAction("leavePlaylist"));
    assert.ok(confirmsFirst("leavePlaylist"));
    assert.ok(!isDestructiveAction("makeCollaborative"));
  });
});

describe("the labels", () => {
  test("follow the glossary in both languages", () => {
    // End Collaboration is the Collaboration screen's, no longer a menu entry.
    const en = catalogueOf("en");
    const pt = catalogueOf("pt-BR");
    const labels = (c: typeof en) => [
      c.itemActions.labels.makeCollaborative,
      c.itemActions.labels.collaboration,
      c.collaboration.end,
      c.itemActions.labels.leavePlaylist,
    ];
    assert.deepEqual(labels(en), [
      "Make Collaborative",
      "Collaboration",
      "End Collaboration",
      "Leave Playlist",
    ]);
    assert.deepEqual(labels(pt), [
      "Tornar colaborativa",
      "Colaboração",
      "Encerrar colaboração",
      "Sair da playlist",
    ]);
  });
});

describe("the questions", () => {
  test("Make Collaborative says what members can do and what stays with the owner", () => {
    const en = confirmMakeCollaborative("Friday Night");
    assert.equal(en.title, "Make “Friday Night” collaborative?");
    assert.equal(
      en.message,
      "Members can add, remove and reorder songs, rename it and invite people. Only you remove members, end the collaboration and delete the playlist.",
    );
    assert.equal(en.action.label, "Make Collaborative");
    assert.notEqual(en.action.destructive, true);
    const pt = confirmMakeCollaborative("Rolê de sexta", "pt-BR");
    assert.equal(pt.title, "Tornar “Rolê de sexta” colaborativa?");
    assert.equal(
      pt.message,
      "Os membros poderão adicionar, remover e reordenar músicas, mudar o nome e convidar pessoas. Só você remove membros, encerra a colaboração e apaga a playlist.",
    );
    assert.equal(pt.action.label, "Tornar colaborativa");
  });

  test("signed out, Make Collaborative asks to sign in to the Wave account", () => {
    const en = collaborativeSignInAlert();
    assert.equal(en.title, "Sign in to the Wave account");
    assert.match(en.message, /Wave account/);
    assert.equal(en.action.label, "Sign In");
    assert.equal(collaborativeSignInAlert("pt-BR").title, "Inicie sessão na conta Wave");
  });

  test("Leave says the playlist goes and the member's songs stay for the others", () => {
    const en = confirmLeavePlaylist("Friday Night");
    assert.equal(en.title, "Leave “Friday Night”?");
    assert.match(en.message, /stay for the others/);
    assert.deepEqual(en.action, { label: "Leave", destructive: true });
    assert.equal(confirmLeavePlaylist("Rolê de sexta", "pt-BR").action.label, "Sair");
  });

  test("Remove says the member keeps a copy, and speaks of no link", () => {
    const en = confirmRemoveMember("Ana Souza");
    assert.equal(en.title, "Remove Ana Souza?");
    assert.match(en.message, /copy of their own/);
    assert.doesNotMatch(en.message, /link/i);
    assert.doesNotMatch(confirmRemoveMember("Ana Souza", "pt-BR").message, /link/i);
    assert.deepEqual(en.action, { label: "Remove", destructive: true });
    assert.equal(confirmRemoveMember(null).title, "Remove this member?");
  });

  test("End Collaboration and Delete count the other members, who keep a copy", () => {
    assert.match(confirmEndCollaboration(2).message, /The 2 other members keep a copy/);
    assert.match(confirmEndCollaboration(1).message, /The other member keeps a copy/);
    assert.match(confirmEndCollaboration(0).message, /yours alone again/);
    assert.match(confirmEndCollaboration(2, "pt-BR").message, /Os 2 outros membros ficam/);
    const deleted = confirmPlaylistDeletion([{ name: "Friday Night", otherMembers: 2 }]);
    assert.equal(deleted.title, "Delete Friday Night?");
    assert.match(deleted.message, /deleted for you\. The 2 other members keep a copy/);
    // An ordinary playlist's question stays as it was.
    assert.deepEqual(
      confirmPlaylistDeletion([{ name: "Gym" }]),
      confirmPlaylistDeletion([{ name: "Gym", otherMembers: 0 }]),
    );
  });
});

const member = (fields: Partial<CollaborationMember>): CollaborationMember => ({
  accountId: "a",
  name: "Leo Perez",
  photoUrl: null,
  joinedAt: 0,
  owner: false,
  self: false,
  ...fields,
});

describe("Members", () => {
  const members = [
    member({ accountId: "leo", name: "Leo Perez", owner: true, self: true }),
    member({ accountId: "ana", name: "ana souza" }),
    member({ accountId: "gone", name: null }),
  ];

  test("each member has an initial, a name and a role", () => {
    const rows = collaborativeMemberRows(members, { owned: true });
    assert.deepEqual(
      rows.map(({ initial, name, detail }) => [initial, name, detail]),
      [
        ["L", "Leo Perez", "Owner · You"],
        ["A", "ana souza", "Collaborator"],
        ["?", "No name", "Collaborator"],
      ],
    );
    assert.equal(
      collaborativeMemberRows(members, { owned: true }, "pt-BR")[0]?.detail,
      "Dono · você",
    );
    assert.equal(
      collaborativeMemberRows(members, { owned: true }, "pt-BR")[1]?.detail,
      "Colaborador",
    );
  });

  test("each member has their photo, and none where the initial shows", () => {
    const photo = "https://lh3.googleusercontent.com/a/ana=s96-c";
    const rows = collaborativeMemberRows(
      [members[0]!, { ...members[1]!, photoUrl: photo }, { ...members[2]!, photoUrl: photo }],
      { owned: false },
    );
    assert.deepEqual(
      rows.map(({ initial, photoUrl }) => [initial, photoUrl]),
      [
        ["L", null],
        ["A", photo],
        ["?", photo],
      ],
    );
  });

  test("only the owner sees Remove, and never on themselves", () => {
    const owner = collaborativeMemberRows(members, { owned: true });
    assert.deepEqual(
      owner.map((row) => row.removable),
      [false, true, true],
    );
    const other = collaborativeMemberRows(
      [members[0]!, member({ accountId: "me", name: "Caio", self: true })].map((each) =>
        each.accountId === "leo" ? { ...each, self: false } : each,
      ),
      { owned: false },
    );
    assert.deepEqual(
      other.map((row) => [row.removable, row.detail]),
      [
        [false, "Owner"],
        [false, "Collaborator · You"],
      ],
    );
    const signedInCollaborator = collaborativeMemberRows(
      [member({ accountId: "me", name: "Caio", self: true })],
      { owned: false },
    )[0];
    assert.equal(signedInCollaborator?.detail, "Collaborator · You");
    assert.equal(
      collaborativeMemberRows(
        [member({ accountId: "me", name: "Caio", self: true })],
        { owned: false },
        "pt-BR",
      )[0]?.detail,
      "Colaborador · você",
    );
  });
});

describe("a refused or failed action", () => {
  test("says plainly why, per action", () => {
    const offline = collaborationFailure("make", { type: "offline" });
    assert.equal(offline?.title, "Couldn't make the playlist collaborative");
    assert.match(offline?.message ?? "", /offline/i);
    assert.match(
      collaborationFailure("leave", { type: "refused", refusal: "notMember" })?.message ?? "",
      /no longer collaborative/,
    );
    assert.match(
      collaborationFailure("remove", { type: "refused", refusal: "notOwner" })?.message ?? "",
      /Only the owner/,
    );
    assert.match(
      collaborationFailure("make", { type: "refused", refusal: "full", limit: "x" })?.message ?? "",
      /limit/,
    );
    assert.match(
      collaborationFailure("remove", { type: "failed", status: 500 })?.message ?? "",
      /Try again/,
    );
    assert.equal(collaborationFailure("end", { type: "done", value: null }), null);
  });

  test("reads in Portuguese", () => {
    const pt = collaborationFailure("leave", { type: "offline" }, "pt-BR");
    assert.equal(pt?.title, "Não foi possível sair da playlist");
    assert.match(pt?.message ?? "", /offline/);
  });

  test("a Cancel on a pending invite says it couldn't cancel it, and why", () => {
    const refused = collaborationFailure("cancelInvite", {
      type: "refused",
      refusal: "notInviter",
    });
    assert.deepEqual(refused, {
      title: "Couldn't cancel the invite",
      message: "Only the person who sent the invite, or the owner, can cancel it.",
    });
    assert.equal(
      collaborationFailure("cancelInvite", { type: "offline" }, "pt-BR")?.title,
      "Não foi possível cancelar o convite",
    );
  });

  test("an invite sent from the search says it couldn't send it, and why", () => {
    assert.deepEqual(
      collaborationFailure("sendInvite", { type: "refused", refusal: "alreadyMember" }),
      { title: "Couldn't send the invite", message: "This person is already in the playlist." },
    );
    assert.equal(
      collaborationFailure("sendInvite", { type: "offline" }, "pt-BR")?.title,
      "Não foi possível enviar o convite",
    );
  });

  test("names the answer to a received invite", () => {
    assert.equal(
      collaborationFailure("accept", { type: "offline" })?.title,
      "Couldn't accept the invite",
    );
    assert.equal(
      collaborationFailure("decline", { type: "failed", status: 500 }, "pt-BR")?.title,
      "Não foi possível recusar o convite",
    );
  });
});
