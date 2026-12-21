import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { artistMenu } from "./index.ts";

const names = (entries: readonly { readonly action: string }[]): string[] =>
  entries.map((entry) => entry.action);

describe("artistMenu", () => {
  test("a Library artist lists the queue cards, Magic Queue, Add to Playlist, Follow, Fix Songs and Select", () => {
    assert.deepEqual(
      names(
        artistMenu({
          source: { kind: "library", fixSongs: true },
          followed: false,
          ytMusic: true,
          selectable: true,
        }),
      ),
      ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "follow", "fixSongs", "select"],
    );
  });

  test("a YouTube Music artist lists the same entries in the same order, but Fix Songs, which needs files", () => {
    const facts = { followed: false, ytMusic: true, selectable: true } as const;
    const library = names(artistMenu({ ...facts, source: { kind: "library", fixSongs: true } }));
    const streamed = names(artistMenu({ ...facts, source: { kind: "stream" } }));
    assert.deepEqual(
      streamed,
      library.filter((action) => action !== "fixSongs"),
    );
  });

  test("a followed artist's entry reads Following, in Follow's place", () => {
    assert.deepEqual(
      names(artistMenu({ source: { kind: "stream" }, followed: true, ytMusic: true })),
      ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "following"],
    );
  });

  test("with YT Music off, nothing to fix and no list to select from, it keeps the rest", () => {
    assert.deepEqual(
      names(
        artistMenu({
          source: { kind: "library", fixSongs: false },
          followed: false,
          ytMusic: false,
        }),
      ),
      ["playNext", "addToQueue", "addToPlaylist", "follow"],
    );
  });

  test("an artist with no songs to play (a YouTube Music artist read offline) offers only Follow", () => {
    assert.deepEqual(
      names(
        artistMenu({
          source: { kind: "stream" },
          followed: false,
          ytMusic: true,
          selectable: true,
          empty: true,
        }),
      ),
      ["follow"],
    );
  });
});
