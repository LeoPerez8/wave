import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FolderFile } from "./plan.ts";
import { findOnDisk, parseOrganizeLog, parseReplaceList } from "./locate.ts";

const file = (path: string, tags: FolderFile["tags"] = {}): FolderFile => ({
  path,
  sizeBytes: 1000,
  durationMs: 200_000,
  tags,
});

describe("findOnDisk", () => {
  it("finds an entry at its old path before the folder is organized", () => {
    const entries = parseReplaceList("Alternative\tArctic Monkeys - Arabella\r\n");
    const found = findOnDisk(entries, [file("Alternative/Arctic Monkeys - Arabella.mp3")], []);
    assert.deepEqual(found, [
      {
        entry: entries[0],
        found: true,
        path: "Alternative/Arctic Monkeys - Arabella.mp3",
        via: "old path",
      },
    ]);
  });

  it("follows the organize log's move, ignoring case and failed moves", () => {
    const entries = parseReplaceList("Eletrônica\tAlok - Hear Me Now\n");
    const log = parseOrganizeLog(
      [
        '{"at":"1","phase":"genre","path":"Eletrônica/Alok - Hear Me Now.mp3","genre":"Eletrônica"}',
        '{"at":"2","phase":"move","from":"ELETRÔNICA/alok - hear me now.mp3","to":"Wrong/Place.mp3","error":"the new path is taken"}',
        '{"at":"3","phase":"move","from":"Eletrônica/Alok - Hear Me Now.mp3","to":"Alok/Hear Me Now/01 Hear Me Now.mp3"}',
        "",
      ].join("\n"),
    );
    const found = findOnDisk(entries, [file("Alok/Hear Me Now/01 Hear Me Now.mp3")], log);
    assert.deepEqual(found, [
      {
        entry: entries[0],
        found: true,
        path: "Alok/Hear Me Now/01 Hear Me Now.mp3",
        via: "organize log",
      },
    ]);
  });

  it("follows a deleted duplicate to the copy that was kept", () => {
    const entries = parseReplaceList("Alternative\tSum 41 - In Too Deep\n");
    const log = parseOrganizeLog(
      [
        '{"phase":"move","from":"Rock Classic/Sum 41 - In Too Deep.mp3","to":"Sum 41/All Killer, No Filler/05 In Too Deep.mp3"}',
        '{"phase":"delete-duplicate","path":"Alternative/Sum 41 - In Too Deep.mp3","keptAs":"Sum 41/All Killer, No Filler/05 In Too Deep.mp3"}',
      ].join("\n"),
    );
    const found = findOnDisk(
      entries,
      [file("Sum 41/All Killer, No Filler/05 In Too Deep.mp3")],
      log,
    );
    assert.equal(
      found[0]?.found && found[0].path,
      "Sum 41/All Killer, No Filler/05 In Too Deep.mp3",
    );
  });

  it("says so when the log's new path is gone", () => {
    const entries = parseReplaceList("Rock\tA - B\n");
    const log = parseOrganizeLog('{"phase":"move","from":"Rock/A - B.mp3","to":"A/Album/B.mp3"}');
    const [found] = findOnDisk(entries, [], log);
    assert.deepEqual(found, {
      entry: entries[0],
      found: false,
      reason: "the organize log moved it to A/Album/B.mp3, which is gone",
    });
  });

  it("finds an organized song by its tags when there is no log", () => {
    const entries = parseReplaceList(
      "Rock BR\tLegião Urbana - Tempo Perdido\nPop\tAlok, Bhaskar - Fuego\n",
    );
    const found = findOnDisk(
      entries,
      [
        file("Legiao Urbana/Dois/05 Tempo Perdido.mp3", {
          artist: "Legiao Urbana",
          title: "Tempo perdido",
        }),
        file("Alok, Bhaskar/Fuego/01 Fuego.mp3", { artists: ["Alok", "Bhaskar"], title: "Fuego" }),
        file("Other/Song.mp3", { artist: "Legião Urbana", title: "Tempo" }),
      ],
      [],
    );
    assert.deepEqual(
      found.map((where) => (where.found ? [where.path, where.via] : where.reason)),
      [
        ["Legiao Urbana/Dois/05 Tempo Perdido.mp3", "tags"],
        ["Alok, Bhaskar/Fuego/01 Fuego.mp3", "tags"],
      ],
    );
  });

  it("finds a song whose old name had extra words, the title first, or fewer notes than its tags", () => {
    const entries = parseReplaceList(
      [
        "Alternative\tParamore - Decode (Bonus Track) (HQ Audio)",
        "Brasileiras\t2026 - LAGUM",
        "Brasileiras\tCazuza - O Tempo Não Pára",
        "Pop\tWiz Khalifa - See You Again ft. Charlie Puth [Official Video] Furious 7 Soundtrack",
        "Rock\tFoo - Bar",
        "",
      ].join("\n"),
    );
    const found = findOnDisk(
      entries,
      [
        file("Paramore/Riot!/Decode.mp3", { artists: ["Paramore"], title: "Decode" }),
        file("Lagum/Coisas/2026.mp3", { artists: ["Lagum"], title: "2026" }),
        file("Cazuza/Ao Vivo/O Tempo Nao Para (Ao Vivo).mp3", {
          artists: ["Cazuza"],
          title: "O Tempo Não Pára (Ao Vivo)",
        }),
        file("Wiz Khalifa, Charlie Puth/Furious 7/See You Again.mp3", {
          artists: ["Wiz Khalifa, Charlie Puth"],
          title: "See You Again",
        }),
        file("Foo/Baz.mp3", { artists: ["Foo"], title: "Baz" }),
        file("Bar/Foo.mp3", { artists: ["Bar Fighters"], title: "Foo" }),
      ],
      [],
    );
    assert.deepEqual(
      found.map((where) => (where.found ? where.path : where.reason)),
      [
        "Paramore/Riot!/Decode.mp3",
        "Lagum/Coisas/2026.mp3",
        "Cazuza/Ao Vivo/O Tempo Nao Para (Ao Vivo).mp3",
        "Wiz Khalifa, Charlie Puth/Furious 7/See You Again.mp3",
        "no file has its old path or its artist and title",
      ],
    );
  });

  it("prefers the copy outside .thumbnails and won't guess between two others", () => {
    const tags = { artist: "The Blue Stones", title: "Don't Miss" };
    const entries = parseReplaceList(
      "Alternative\tThe Blue Stones - Don't Miss\nRock\tSum 41 - Fat Lip\n",
    );
    const found = findOnDisk(
      entries,
      [
        file(".thumbnails/The Blue Stones - Don't Miss.mp3", tags),
        file("The Blue Stones/Pretty Monster/03 Don't Miss.mp3", tags),
        file("Sum 41/A/01 Fat Lip.mp3", { artist: "Sum 41", title: "Fat Lip" }),
        file("Sum 41/B/02 Fat Lip.mp3", { artist: "Sum 41", title: "Fat Lip" }),
      ],
      [],
    );
    assert.deepEqual(
      found.map((where) => (where.found ? where.path : where.reason)),
      [
        "The Blue Stones/Pretty Monster/03 Don't Miss.mp3",
        "2 files have its artist and title: Sum 41/A/01 Fat Lip.mp3 | Sum 41/B/02 Fat Lip.mp3",
      ],
    );
  });
});
