import type { SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import type { ListeningRow, OrbitCoverFound, OrbitSong, ServedOrbit } from "@wave/core";

import { keepListening } from "@/home/listeningNowStore";
import { keepOrbitCovers, keepOtherOrbits, setOtherOrbitsChoice } from "@/home/otherOrbitsStore";

import { canvasDatabase } from "./canvasDatabase";
import { signInCanvasAccount } from "./canvasAccount";
import { readLibrary as read } from "./libraryRead";

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

/**
 * Listening now (#2134): Teo started a song a minute ago, Caio one 23 minutes
 * ago, and Marina nothing in the last hour, so Teo comes first and Caio next.
 */
const LISTENING: Readonly<Record<string, number>> = {
  "canvas-teo": 1 * MINUTE,
  "canvas-caio": 23 * MINUTE,
};

/** Made-up public profiles (#1965); none is a real person. Bia's orbit is too old to show. */
const PEOPLE = [
  { accountId: "canvas-marina", name: "Marina", ageDays: 1 },
  { accountId: "canvas-caio", name: "Caio", ageDays: 2 },
  { accountId: "canvas-teo", name: "Teo", ageDays: 3 },
  { accountId: "canvas-bia", name: "Bia", ageDays: 20 },
  { accountId: "canvas-lu", name: "Lu", ageDays: 1 },
  { accountId: "canvas-rafa", name: "Rafa", ageDays: 4 },
] as const;

/** The choice the section and Edit show: three carousels, and Bia unavailable. */
export const CHOSEN = ["canvas-marina", "canvas-caio", "canvas-teo", "canvas-bia"] as const;

/** One song per album, so each card shows its own cover; nine a person, none shared. */
const orbitSongs = (songs: readonly SongRow[]): SongRow[] => {
  const seen = new Set<number>();
  const picked: SongRow[] = [];
  for (const song of songs) {
    if (seen.has(song.albumId) || song.artworkPath === null) continue;
    seen.add(song.albumId);
    picked.push(song);
  }
  // A spread over the Library, not its first albums alphabetically, with twice what the people
  // need: a cover the dev server can't find drops its song, and the last people would go empty.
  const step = Math.max(1, Math.floor(picked.length / (PEOPLE.length * 9 * 2)));
  return picked.filter((_, index) => index % step === 0);
};

/** Whether a cover loads through the dev server's lookup: a missed one would show a blank card. */
const coverLoads = async (uri: string | undefined): Promise<boolean> => {
  if (uri === undefined) return false;
  try {
    return (await fetch(uri)).ok;
  } catch {
    return false;
  }
};

/**
 * [song]'s recording key in the canvas's Library: the snapshot's, else one made
 * up and written to the song, so Other orbits finds its cover as on a phone.
 */
const recordingKeyOf = (song: SongRow): string => {
  const database = canvasDatabase();
  const stored = database.row("SELECT recording_key FROM tracks WHERE id = ?", [
    song.id,
  ])?.recording_key;
  if (typeof stored === "string" && stored !== "") return stored;
  const made = `canvas-${song.id}`;
  database.exec(`UPDATE tracks SET recording_key = '${made}' WHERE id = ${Number(song.id)}`);
  return made;
};

/**
 * Signs a made-up account in and keeps the canvas's public profiles as if the
 * service had just served them, each orbit nine songs of the snapshot, with
 * [chosen] the people Other orbits shows, in order. With [listening], the
 * service served Teo's and Caio's last starts too (`LISTENING`).
 */
export const otherOrbitsFixture = async (
  chosen: readonly string[],
  { listening = false }: { listening?: boolean } = {},
): Promise<void> => {
  const candidates = orbitSongs(await read((store) => store.listSongs)).slice(
    0,
    PEOPLE.length * 9 * 2,
  );
  const loads = await Promise.all(candidates.map((song) => coverLoads(artworkUri(song, "medium"))));
  const songs = candidates.filter((_, index) => loads[index]);
  const now = Date.now();
  const covers = new Map<string, OrbitCoverFound>();
  const served: ServedOrbit[] = PEOPLE.map((person, place) => {
    const orbit = songs.slice(place * 9, place * 9 + 9).map((song): OrbitSong => {
      const recordingKey = recordingKeyOf(song);
      const library = artworkUri(song, "medium");
      if (library !== undefined) covers.set(recordingKey, { library });
      return {
        recordingKey,
        videoId: null,
        title: song.title,
        credit: song.artist,
        album: song.album,
        albumArtist: song.artist,
        durationMs: song.durationMs,
      };
    });
    return {
      accountId: person.accountId,
      name: person.name,
      photo: null,
      summary: {
        at: now - person.ageDays * DAY,
        orbit,
        taste: { songs: [], artists: [], genres: [] },
        disliked: [],
      },
    };
  });
  signInCanvasAccount({ email: "alex@example.com", name: "Alex", photoUrl: null });
  keepOrbitCovers(covers);
  keepOtherOrbits({ readAt: now, orbits: served });
  setOtherOrbitsChoice(chosen);
  showListening(served, listening);
};

export const showListening = (served: readonly ServedOrbit[], listening: boolean): void => {
  const now = Date.now();
  const rows = served.flatMap((orbit): ListeningRow[] => {
    const ago = LISTENING[orbit.accountId];
    const song = orbit.summary.orbit[0];
    if (!listening || ago === undefined || song === undefined) return [];
    // A song still playing at a minute in; for Caio's, long over at 23.
    const durationMs = Math.max(song.durationMs ?? 0, 4 * MINUTE);
    const { recordingKey, videoId, title, credit, album } = song;
    return [
      {
        accountId: orbit.accountId,
        song: { recordingKey, videoId, title, credit, album, durationMs },
        startedAt: now - ago,
      },
    ];
  });
  keepListening(listening ? { readAt: now, served: { now, listening: rows } } : null);
};
