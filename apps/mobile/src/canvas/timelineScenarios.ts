import type { YtSong, PlaylistSong } from "@wave/core";

import { playlistsChanged } from "@/library/playlists";
import { router } from "expo-router";
import { readLibrary } from "./libraryRead";
import { madeUpPicture } from "./madeUpPicture";

const songs: readonly PlaylistSong[] = [
  { source: "stream", song: song("canvas-timeline-a", "Glass Harbor", 0) },
  { source: "stream", song: song("canvas-timeline-b", "Night Ferry", 1) },
  { source: "stream", song: song("canvas-timeline-c", "Paper Moons", 2) },
];

function song(videoId: string, title: string, cover: number): YtSong {
  return {
    videoId,
    title,
    artists: ["The Quiet Hours"],
    album: "After the Rain",
    durationMs: 213_000,
    artworkUrl: madeUpPicture(cover),
    explicit: false,
  };
}

/** One batch removes two songs, then a later action recovers one; the other remains missing. */
async function prepareTimelinePlaylist(): Promise<number> {
  const name = "Evening Drive";
  const created = await readLibrary((store) => store.createPlaylist(name, songs));
  const detail = await readLibrary((store) => store.getPlaylist(created.playlistId));
  if (detail === null) throw new Error("Canvas Timeline playlist was not created");
  const removal = await readLibrary((store) =>
    store.removePlaylistItems(
      created.playlistId,
      detail.items.slice(0, 2).map(({ itemId }) => itemId),
    ),
  );
  const recovered = removal.entries[0];
  if (recovered === undefined) throw new Error("Canvas Timeline removal batch was empty");
  await readLibrary((store) =>
    store.restoreRemovedPlaylistItem(created.playlistId, recovered.itemId),
  );
  playlistsChanged([created.playlistId]);
  return created.playlistId;
}

export async function openTimelineScenario(
  screen: "changes" | "removed" | "version",
): Promise<void> {
  const playlistId = await prepareTimelinePlaylist();
  const records = await readLibrary((store) => store.playlistTimeline(playlistId));
  const removal = records.find((record) => record.kind === "remove");
  if (removal === undefined) throw new Error("Canvas Timeline removal action was not recorded");
  if (screen === "version") {
    router.push({
      pathname: "/library/playlist-timeline/[id]/version",
      params: { id: String(playlistId), actionId: removal.id, side: "before" },
    });
    return;
  }
  router.push({
    pathname: "/library/playlist-timeline/[id]",
    params: { id: String(playlistId), filter: screen },
  });
}
