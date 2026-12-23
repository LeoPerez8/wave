import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaylistEntryRow, SongRow } from "@wave/client";

import { readPlaylistMenuFacts, readPlaylistMenuSlots } from "./playlistMenuReads.ts";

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

const reads = (
  facts: { graveyard: boolean; downloadable: boolean; allDownloaded: boolean } | Error,
) => {
  const asked: string[] = [];
  return {
    asked,
    ports: {
      entries: async (id: number) => {
        asked.push(`open the playlist ${id}`);
        return entries;
      },
      facts: async (id: number) => {
        asked.push(`read the playlist menu's facts ${id}`);
        if (facts instanceof Error) throw facts;
        return facts;
      },
    },
  };
};

test("a playlist's menu opens from its facts alone: it never opens the playlist (#1644)", async () => {
  const { asked, ports } = reads({ graveyard: true, downloadable: true, allDownloaded: true });
  const facts = await readPlaylistMenuFacts(7, ports);
  assert.deepEqual(asked, ["read the playlist menu's facts 7"]);
  assert.deepEqual(facts, { graveyard: true, downloadable: true, allDownloaded: true });
});

test("facts that can't be read open the menu with no Graveyard and nothing to download", async () => {
  const { ports } = reads(new Error("closed"));
  assert.deepEqual(await readPlaylistMenuFacts(7, ports), {
    graveyard: false,
    downloadable: false,
    allDownloaded: false,
  });
});

test("its slots open the playlist once: its songs are its entries' Library songs (#1641)", async () => {
  const { asked, ports } = reads({ graveyard: false, downloadable: false, allDownloaded: false });
  const slots = await readPlaylistMenuSlots(7, true, ports);
  assert.deepEqual(asked, ["open the playlist 7"]);
  assert.equal(slots.entries, entries);
  assert.deepEqual(
    slots.songs?.map((row) => row.id),
    [10, 30],
  );
});

test("without online lookups its slots read no songs for Fix Songs", async () => {
  const { ports } = reads({ graveyard: false, downloadable: false, allDownloaded: false });
  const slots = await readPlaylistMenuSlots(7, false, ports);
  assert.equal(slots.songs, undefined);
  assert.equal(slots.entries, entries);
});

test("a playlist that can't be read settles its slots with no entries or songs", async () => {
  const slots = await readPlaylistMenuSlots(7, true, {
    entries: () => Promise.reject(new Error("closed")),
  });
  assert.deepEqual(slots, { entries: [], songs: [] });
});
