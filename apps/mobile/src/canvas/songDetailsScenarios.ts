/**
 * The Song Details card (canvas scenarios, #2876), over Songs: a made-up song with a file and
 * everything there is to say of it, and a streamed one never played. Their genres, plays and dates
 * are saved as the app saves them, so the card reads them as it does on a phone. The background
 * lookups go off first: these songs don't exist.
 */
import type { GenreDecision, SongEditAction } from "@wave/core";

import { openSongDetails } from "@/library/SongDetails";
import { libraryReleaseSong, streamedReleaseSong } from "@/library/releaseSong";

import { readLibrary } from "./libraryRead";
import { saveMadeUpSongs } from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";

const DAY = 24 * 60 * 60 * 1000;
const PLAYS = 42;
const LAST_PLAYED_DAYS = 13;

// not UI text: made-up songs, with the tags they carry.
const SONG = { title: "Amber Static", artist: "Cage of Elephants", album: "Loud Room" };
// not UI text: a made-up song.
const TRAP_SONG = { title: "Late Bus Home", artist: "Paper Wolves", album: "Loud Room" };
const STREAM = {
  videoId: "canvasSong1",
  // not UI text: a made-up song.
  title: "Neon Avenue",
  artists: ["Polar Lights Club"],
  album: null,
  durationMs: 180_000,
  artworkUrl: null,
};
const PROBABLY_TRAP: GenreDecision = {
  outcome: "provisional",
  genres: ["Trap"],
  evidence: [],
  reason: "artistOnly",
  local: false,
};

/** Saves the made-up songs, one of them in Trap so that genre has a page. */
const saveSongs = async (): Promise<void> => {
  await releaseNoticeSaid();
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  await saveMadeUpSongs("Wave", [
    { ...SONG, genre: "Rock", trackNumber: 1, durationMs: 200_000 },
    { ...TRAP_SONG, genre: "Trap", trackNumber: 2, durationMs: 180_000 },
  ]);
};

const openWithFile = async (): Promise<void> => {
  await saveSongs();
  const { canvasDatabase } = await import("./canvasDatabase");
  const { db, exec, row } = canvasDatabase();
  const id = row("SELECT id FROM tracks WHERE title = ? AND path LIKE '%/Music/Wave/%'", [
    SONG.title,
  ])?.id;
  if (typeof id !== "number") throw new Error("Song Details scenario: its song was not saved");
  exec(`UPDATE tracks SET path = '/storage/emulated/0/Music/Wave/${SONG.title}.flac',
    bitrate_kbps = 912, size_bytes = 32400000, release_date = '2001-03-12' WHERE id = ${id}`);
  const { keepTaggedTrackDecision } = await import("@wave/client/db/genreClassifications");
  keepTaggedTrackDecision(db, id, {
    recording: "canvas song details",
    rules: "canvas",
    beside: { genre: "Nu Metal", confirmed: false, origin: "wikidata" },
  });
  const { recordPlay } = await import("@wave/client/db/playHistory");
  for (let play = 0; play < PLAYS; play++)
    recordPlay(db, {
      trackId: String(id),
      context: null,
      startedAt: Date.now() - (LAST_PLAYED_DAYS + play) * DAY,
      listenedMs: 190_000,
      durationMs: 200_000,
      endReason: "completed",
      counted: true,
      source: "phone",
    });
  const [song] = await readLibrary((store) => store.songsWithIds([id]));
  if (song === undefined) throw new Error("Song Details scenario: its song was not listed");
  open({ trackId: id }, libraryReleaseSong(song), song.path, ["fixSong", "releaseDate"]);
};

const openStreamed = async (): Promise<void> => {
  await saveSongs();
  const { canvasDatabase } = await import("./canvasDatabase");
  const { keepGenreClassification, videoGenreCopy } =
    await import("@wave/client/db/genreClassifications");
  keepGenreClassification(
    canvasDatabase().db,
    "canvas streamed song",
    [videoGenreCopy(STREAM.videoId)],
    PROBABLY_TRAP,
    "canvas",
    Date.now(),
  );
  open({ song: STREAM }, streamedReleaseSong(STREAM), null, ["releaseDate"]);
};

const open = (
  detailed: Parameters<typeof openSongDetails>[0]["detailed"],
  release: Parameters<typeof openSongDetails>[0]["release"],
  path: string | null,
  edits: readonly SongEditAction[],
): void => openSongDetails({ detailed, release, path, edits, fix: () => undefined });

export const SONG_DETAILS_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "song-details-open",
    shows:
      "A made-up song's Song Details card: its genres, family, plays, dates, file and Fix Song.",
    route: "/library/songs",
    target: null,
    open: openWithFile,
  },
  {
    name: "song-details-streamed",
    shows:
      "A streamed song's Song Details card: a probable genre, never played, and no release date.",
    route: "/library/songs",
    target: null,
    open: openStreamed,
  },
];
