import assert from "node:assert/strict";
import { test } from "node:test";
import type { SongRow } from "@wave/client";
import type { ListeningHistoryRow } from "@wave/client/db/listeningHistory";
import { historyTarget } from "./historySelection.ts";

const song = (id: number) => ({ id, path: `/${id}.mp3` }) as unknown as SongRow;
const streamed = (videoId: string) =>
  ({ videoId, title: videoId }) as unknown as NonNullable<ListeningHistoryRow["streamedSong"]>;
const play = (
  id: number,
  librarySong: SongRow | null,
  streamedSong: ListeningHistoryRow["streamedSong"],
) => ({ id, song: librarySong, streamedSong }) as unknown as ListeningHistoryRow;

test("a song played twice acts once, and every checked play is removed, one with no song too", () => {
  const first = play(1, song(7), null);
  const again = play(2, song(7), null);
  const stream = play(3, null, streamed("v"));
  const gone = play(4, null, null);
  const target = historyTarget([first, again, stream, gone, play(5, null, streamed("v"))]);
  assert.equal(target?.kind, "track");
  assert.deepEqual(target?.items, [{ song: song(7) }, { ytSong: streamed("v") }]);
  assert.deepEqual(target?.plays, [1, 2, 3, 4, 5]);
});

test("a play whose song is gone can still be removed; nothing checked is no target", () => {
  assert.deepEqual(historyTarget([play(4, null, null)]), { kind: "track", items: [], plays: [4] });
  assert.equal(historyTarget([]), null);
});
