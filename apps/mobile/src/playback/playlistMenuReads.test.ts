import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaylistEntryRow, SongRow } from "@wave/client";

import { readPlaylistMenu } from "./playlistMenuReads.ts";

const song = (id: number) => ({ id, title: `Song ${id}` }) as unknown as SongRow;
const entries = [
  { source: "library", itemId: 1, track: song(10) },
  {
    source: "unavailable",
    itemId: 2,
    song: { title: "Lost", artists: [], album: null, durationMs: null, artworkUrl: null },
  },
  { source: "library", itemId: 3, track: song(30) },
] as unknown as readonly PlaylistEntryRow[];

const reads = (graveyard: boolean | Error = false) => {
  const asked: string[] = [];
  return {
    asked,
    ports: {
      entries: async (id: number) => {
        asked.push(`open the playlist ${id}`);
        return entries;
      },
      hasGraveyard: async (id: number) => {
        asked.push(`check the playlist graveyard ${id}`);
        if (graveyard instanceof Error) throw graveyard;
        return graveyard;
      },
    },
  };
};

test("a playlist's menu opens the playlist once: its songs are its entries' Library songs (#1641)", async () => {
  const { asked, ports } = reads(true);
  const menu = await readPlaylistMenu(7, true, ports);
  assert.deepEqual(asked, ["open the playlist 7", "check the playlist graveyard 7"]);
  assert.equal(menu.entries, entries);
  assert.deepEqual(
    menu.songs?.map((row) => row.id),
    [10, 30],
  );
  assert.equal(menu.graveyard, true);
});

test("without online lookups a playlist's menu reads no songs for Fix Songs", async () => {
  const { asked, ports } = reads();
  const menu = await readPlaylistMenu(7, false, ports);
  assert.equal(menu.songs, undefined);
  assert.equal(menu.graveyard, false);
  assert.equal(asked.filter((read) => read.startsWith("open the playlist")).length, 1);
});

test("a playlist that can't be read opens its menu with no entries, songs or Graveyard", async () => {
  const menu = await readPlaylistMenu(7, true, {
    entries: () => Promise.reject(new Error("closed")),
    hasGraveyard: () => Promise.reject(new Error("closed")),
  });
  assert.deepEqual(menu, { entries: [], songs: undefined, graveyard: false });
});
