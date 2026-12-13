/**
 * Other orbits (docs/spec.md, spec #1965): a Magic Queue that follows
 * another account's taste (`MagicSession.tasteMembers`). It ranks with the
 * summary it started from, turned into a taste profile of this phone's
 * Library (`orbitTaste`), so the owner's own taste neither steers it nor
 * learns from it.
 */

import { splitCredit } from "./credits.ts";
import { blendedTaste } from "./jamTaste.ts";
import type { DislikedSongs } from "./dislikes.ts";
import type { JamMemberTaste } from "./jamBatch.ts";
import {
  magicSessionAccounts,
  magicSessionIsJam,
  magicTasteMemberId,
  type MagicSession,
  type MagicTasteMember,
} from "./magicQueue.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import { orbitTaste, type OrbitSong, type OrbitSummary } from "./orbitSummary.ts";
import type { UnsearchedSong } from "./playlistEntries.ts";
import type { TasteProfile } from "./tasteProfile.ts";
import { ytTrackId, type YtSong } from "./ytMusic.ts";

/** What a streamed song's key starts with (`ytTrackId`). */
const YT_PREFIX = ytTrackId("");

/** This phone's Library song with a recording key, by its id, or undefined for one it lacks. */
export type LibraryIdOf = (recordingKey: string) => number | string | undefined;

/**
 * [member]'s taste on this phone: an account's summary on this Library
 * ([libraryId]), or the owner's own ([own]).
 */
const memberTaste = <Own extends TasteProfile | null>(
  member: MagicTasteMember,
  own: Own,
  libraryId: LibraryIdOf,
): TasteProfile | Own => (isTasteAccount(member) ? orbitTaste(member.summary, libraryId) : own);

/**
 * The taste [session]'s picks rank with, from its taste members
 * (`MagicSession.tasteMembers`): an account's summary, on this phone's
 * Library ([libraryId]); [own] (the owner's taste profile, null while it's
 * unknown) for the owner, or for a session of the owner's own taste, or none.
 * With one member it's that member's taste; a Jam's members are blended
 * (`blendedTaste`), leaving out the owner's while it's unknown.
 */
export const magicSessionTaste = <Own extends TasteProfile | null>(
  session: Pick<MagicSession, "tasteMembers"> | null,
  own: Own,
  libraryId: LibraryIdOf,
): TasteProfile | Own => {
  const members = session?.tasteMembers ?? [];
  if (members.length <= 1)
    return members[0] === undefined ? own : memberTaste(members[0], own, libraryId);
  const known = members.flatMap((member) => memberTaste(member, own, libraryId) ?? []);
  return known.length === 0 ? own : known.length === 1 ? known[0]! : blendedTaste(known);
};

/**
 * Each of a Jam's taste members' own taste on this phone, in [session]'s
 * order, for sharing its batches (`completeMagicRadioBatch`): an account's
 * summary on this Library ([libraryId]), [own] for the owner (null while
 * unknown). None outside a Jam.
 */
export const magicSessionMemberTastes = (
  session: Pick<MagicSession, "tasteMembers"> | null,
  own: TasteProfile | null,
  libraryId: LibraryIdOf,
): readonly JamMemberTaste[] =>
  magicSessionIsJam(session)
    ? (session?.tasteMembers ?? []).map((member) => ({
        member: magicTasteMemberId(member),
        taste: memberTaste(member, own, libraryId),
      }))
    : [];

/**
 * The songs [session] leaves out: the owner's dislikes ([own]) and those of
 * every other account it follows, on this phone's Library ([libraryId]: a
 * song it lacks has nothing to leave out; a streamed song keeps its
 * `yt:<videoId>`).
 */
export const magicSessionDisliked = (
  session: Pick<MagicSession, "tasteMembers"> | null,
  own: DislikedSongs,
  libraryId: LibraryIdOf,
): DislikedSongs => {
  const accounts = magicSessionAccounts(session);
  if (accounts.length === 0) return own;
  const disliked = new Set(own);
  for (const account of accounts)
    for (const key of account.summary.disliked) {
      const id = key.startsWith(YT_PREFIX) ? key : libraryId(key);
      if (id !== undefined) disliked.add(String(id));
    }
  return disliked;
};

/**
 * Whether [session] goes on with YouTube Music off, from the Library alone:
 * a continuation of an ordinary queue, or one that follows another account.
 * Any other Magic Queue needs YouTube Music.
 */
export const magicQueueRunsWithoutYtMusic = (
  session: Pick<MagicSession, "continuation" | "tasteMembers">,
): boolean => session.continuation === true || magicSessionAccounts(session).length > 0;

/**
 * Whether Up Next says, under [session], that only the Library's songs play:
 * one that follows another account while YouTube Music is off ([ytMusic]).
 */
export const magicQueueLibraryOnlyLine = (
  session: Pick<MagicSession, "tasteMembers"> | null,
  ytMusic: boolean,
): boolean => !ytMusic && magicSessionAccounts(session).length > 0;

/** How an orbit song seeds a Magic Queue on this phone (`orbitQueueSeeds`). */
export type OrbitQueueSeed =
  /** From the Library's file of the same recording, by its id. */
  | { readonly from: "library"; readonly trackId: number | string; readonly title: string }
  /** Streamed from YouTube Music by its video. */
  | { readonly from: "stream"; readonly song: YtSong }
  /** Searched for on YouTube Music first, as an unsearched entry is (`settleUnsearched`). */
  | { readonly from: "search"; readonly song: UnsearchedSong };

/** The seeds of an orbit's Magic Queue, and whether YouTube Music being off left it to the Library. */
export interface OrbitQueueSeeds {
  readonly seeds: readonly OrbitQueueSeed[];
  readonly libraryOnly: boolean;
}

/**
 * How [song] plays on this phone, an orbit song or a Listening now line's: from the Library's
 * song of the same recording ([playableId]), else streamed by its video, else searched for.
 */
export const orbitSongSeed = (song: OrbitSong, playableId: LibraryIdOf): OrbitQueueSeed => {
  const trackId = playableId(song.recordingKey);
  if (trackId !== undefined) return { from: "library", trackId, title: song.title };
  const artists = splitCredit(song.credit);
  if (song.videoId !== null)
    return {
      from: "stream",
      song: {
        videoId: song.videoId,
        title: song.title,
        artists,
        album: song.album,
        durationMs: song.durationMs,
        artworkUrl: null,
        explicit: false,
      },
    };
  return {
    from: "search",
    song: {
      title: song.title,
      artists,
      album: song.album,
      durationMs: song.durationMs,
      artworkUrl: null,
    },
  };
};

/**
 * What seeds the Magic Queue of [summary]'s orbit: its song at [which] (a
 * tap on it), or all its songs (a tap on the carousel's head), in order.
 * Each plays from this phone's file of it ([playableId]: by recording key,
 * those with a file), else streams from YouTube Music by its video, else is
 * searched for. With YouTube Music off ([ytMusic]), only the Library's songs
 * seed it, and `libraryOnly` says so.
 */
export const orbitQueueSeeds = (
  summary: OrbitSummary,
  which: number | "all",
  { playableId, ytMusic }: { readonly playableId: LibraryIdOf; readonly ytMusic: boolean },
): OrbitQueueSeeds => {
  const songs = which === "all" ? summary.orbit : summary.orbit.slice(which, which + 1);
  const seeds = songs.map((song) => orbitSongSeed(song, playableId));
  return {
    seeds: ytMusic ? seeds : seeds.filter((seed) => seed.from === "library"),
    libraryOnly: !ytMusic,
  };
};

/**
 * The recording keys [summary] names (its orbit's, its taste's and its
 * dislikes'), each once: what this phone looks its Library's songs up by
 * (`LibraryIdOf`). Streamed songs go by their video, and are left out.
 */
export const orbitRecordingKeys = (summary: OrbitSummary): readonly string[] => [
  ...new Set(
    [
      ...summary.orbit.map((song) => song.recordingKey),
      ...summary.taste.songs.map(([key]) => key),
      ...summary.disliked,
    ].filter((key) => !key.startsWith(YT_PREFIX)),
  ),
];
