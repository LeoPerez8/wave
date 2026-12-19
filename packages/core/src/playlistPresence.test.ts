import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { playlistPresence, playlistPresenceLine, playlistSongKey } from "./index.ts";

describe("Already in the playlist", () => {
  test("counts each playlist's share of the songs, a repeated song once", () => {
    const subject = ["1", "2", "2", "yt:abc"];
    const presence = playlistPresence(
      subject,
      new Map([
        [10, ["1", "9"]],
        [11, ["1", "2", "yt:abc", "yt:abc"]],
        [12, ["7"]],
      ]),
    );
    assert.deepEqual(presence.get(10), { present: 1, total: 3 });
    assert.deepEqual(presence.get(11), { present: 3, total: 3 });
    assert.equal(presence.has(12), false);
  });

  test("goes by the key adding skips by: a Library id, or a YT Music video id", () => {
    assert.equal(playlistSongKey({ source: "library", trackId: 4 }), "4");
    const keys = [playlistSongKey({ source: "library", trackId: 4 })];
    assert.deepEqual(playlistPresence(keys, new Map([["p", ["4"]]])).get("p"), {
      present: 1,
      total: 1,
    });
  });

  test("adds the songs counted where they're stored to the keys read back", () => {
    // Playlist 10 holds 2 of the subject's Library songs, counted by the database, and "yt:abc".
    const subject = ["1", "2", "3", "yt:abc", "yt:abc"];
    const presence = playlistPresence(
      subject,
      new Map([[10, ["yt:abc"]]]),
      new Map([
        [10, 2],
        [11, 3],
        [12, 0],
      ]),
    );
    assert.deepEqual(presence.get(10), { present: 3, total: 4 });
    assert.deepEqual(presence.get(11), { present: 3, total: 4 });
    assert.equal(presence.has(12), false);
  });

  test("the row says already here, all of them, or some and what a tap adds", () => {
    assert.deepEqual(playlistPresenceLine({ present: 1, total: 1 }, "pt-BR"), {
      line: "Já está aqui",
      trailing: { kind: "check" },
      spoken: "Já está aqui",
    });
    assert.equal(playlistPresenceLine({ present: 8, total: 8 }, "en")?.line, "All already here");
    assert.deepEqual(playlistPresenceLine({ present: 3, total: 8 }, "pt-BR"), {
      line: "3 de 8 já estão aqui",
      trailing: { kind: "adds", text: "+5" },
      spoken: "3 de 8 já estão aqui, adiciona 5",
    });
    assert.equal(
      playlistPresenceLine({ present: 1, total: 8 }, "pt-BR")?.line,
      "1 de 8 já está aqui",
    );
    assert.deepEqual(playlistPresenceLine({ present: 8, total: 8 }, "pt-BR"), {
      line: "Todas já estão aqui",
      trailing: { kind: "check" },
      spoken: "Todas já estão aqui",
    });
    assert.deepEqual(playlistPresenceLine({ present: 1, total: 8 }, "en"), {
      line: "1 of 8 already here",
      trailing: { kind: "adds", text: "+7" },
      spoken: "1 of 8 already here, adds 7",
    });
    assert.equal(playlistPresenceLine(undefined, "en"), null);
    assert.equal(playlistPresenceLine({ present: 0, total: 8 }, "en"), null);
  });
});
