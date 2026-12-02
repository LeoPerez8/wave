import assert from "node:assert/strict";
import { test } from "node:test";
import type { SongRow } from "@wave/client";
import type { ListeningHistoryRow } from "@wave/client/db/listeningHistory";
import { historyCheckable, historyTarget } from "./historySelection.ts";

const song = (id: number) => ({ id, path: `/${id}.mp3` }) as unknown as SongRow;
const streamed = (videoId: string) =>
  ({ videoId, title: videoId }) as unknown as NonNullable<ListeningHistoryRow["streamedSong"]>;
const play = (
  id: number,
  librarySong: SongRow | null,
  streamedSong: ListeningHistoryRow["streamedSong"],
) => ({ id, song: librarySong, streamedSong }) as unknown as ListeningHistoryRow;

test("a song played twice is two checkable rows, and the bar acts on it once", () => {
  const first = play(1, song(7), null);
  const again = play(2, song(7), null);
  const stream = play(3, null, streamed("v"));
  const gone = play(4, null, null);
  assert.deepEqual([first, again, stream, gone].map(historyCheckable), [true, true, true, false]);
  const target = historyTarget([first, again, stream, play(5, null, streamed("v"))]);
  assert.equal(target?.kind, "track");
  assert.deepEqual(target?.items, [{ song: song(7) }, { ytSong: streamed("v") }]);
});

test("nothing to act on is no target", () => {
  assert.equal(historyTarget([play(4, null, null)]), null);
});
