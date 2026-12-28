import type { SongRow } from "@wave/client";
import { DEFAULT_THEME, MAGIC_QUEUE_CONTEXT, magicArtistKey, startMagicQueue } from "@wave/core";
import { magicOpeningStatus } from "@/playback/magicOpeningStatus";
import { magicSession } from "@/playback/magicSessionStore";
import { queueState } from "@/playback/Queue";
import { learnQueueTracks, toYtQueueTrack } from "@/playback/queueTracks";
import { previewCustomInk } from "@/settings/theme";
import { madeUpPicture } from "./madeUpPicture";

// not UI text: the songs from the approved mock, with imaginary covers.
const songs = [
  ["In My Room", "Julia Wolf"],
  ["Masterpiece", "Motionless In White"],
  ["Rain", "Sleep Token"],
  ["Slow Down", "Chase Atlantic"],
  ["Afterlife", "Evanescence"],
  ["End of You", "Poppy, Amy Lee & Courtney LaPlante"],
  ["Breaking the Habit", "Linkin Park"],
  ["Just Pretend", "Bad Omens"],
  ["The Summoning", "Sleep Token"],
] as const;

export function showMagicOpening(playing: SongRow, phase: "search" | "refining" | "ready") {
  // The approved mock uses Wave’s teal primary. Preview only, leaving the saved theme alone.
  previewCustomInk("primary").pick(DEFAULT_THEME.dark.accent);
  const queue = queueState.get();
  const id = "canvas-opening";
  const trackId = String(playing.id);
  const artists = [playing.artist];
  const started = startMagicQueue(
    { kind: "track", id: trackId, title: playing.title },
    [{ trackId, artists: artists.map(magicArtistKey), genre: null, style: null }],
    {
      id,
      random: () => 0,
      radio: {
        artists,
        profile: null,
        song: { id: trackId, title: playing.title, artists, durationMs: playing.durationMs },
      },
    },
  );
  if (started === null) return;
  const order =
    phase === "search" ? [] : phase === "refining" ? [0, 1, 2, 3, 4] : [0, 5, 1, 2, 3, 4, 6, 7, 8];
  const tracks = order.map((index) => {
    const [title, artist] = songs[index]!;
    const artworkUrl = madeUpPicture(index);
    return {
      ...toYtQueueTrack(
        {
          videoId: `canvas-opening-${index}`,
          title,
          artists: [artist],
          album: null,
          durationMs: 210000,
          artworkUrl,
          explicit: false,
        },
        null,
      ),
      artworkPath: artworkUrl,
    };
  });
  learnQueueTracks(tracks);
  magicSession.set(started.session);
  magicOpeningStatus.set(phase === "ready" ? null : { sessionId: id, phase });
  queueState.set({
    ...queue,
    context: { kind: MAGIC_QUEUE_CONTEXT, id },
    shuffle: false,
    // A real empty Up Next asks for another batch. Keep the fixture frozen while it is empty.
    upNextCleared: phase === "search" ? true : undefined,
    index: 0,
    entries: [
      { ...queue.entries[queue.index]!, contextIndex: 0 },
      ...tracks.map((track, index) => ({
        key: String(queue.nextKey + index),
        trackId: track.id,
        contextIndex: index + 1,
      })),
    ],
    nextKey: queue.nextKey + tracks.length,
  });
}
