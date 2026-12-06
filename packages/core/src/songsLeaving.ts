/**
 * What leaves the Wave account when Tracks leave a recording key here
 * (docs/spec.md, "Wave account and sync" › Missing songs): removed from the
 * Library (Remove from Library, Delete), or retagged to another key. A
 * removal travels as tombstones, so other phones drop the same song at their
 * next pull. A removed song's playlist entries mostly stay, as the entry a
 * song without a file is (`leavingSongEntry`), and its star stays, as a
 * favorite without a file (`keptStars`): only Remove from Favorites unstars.
 */

import type { NewFavoriteWithoutFile } from "./favoritesWithoutFile.ts";
import { UNKNOWN_ALBUM } from "./library.ts";
import type { UnsearchedEntry } from "./playlistEntries.ts";
import type { SyncRow } from "./sync.ts";
import type { SyncFavorite, SyncPlaylistEntry, SyncSong } from "./syncWire.ts";
import { ytTrackId, type YtSong } from "./ytMusic.ts";

/** One Track leaving its recording key. */
export interface LeavingTrack {
  readonly recordingKey: string;
  /**
   * Its star, when the account may hold one: starred, or unstarred since the
   * last push ([deleted]). A retagged Track's star leaves its old key; a
   * removed Track's stays (`keptStars`), and only its unstar goes up.
   */
  readonly star: { readonly changedAt: number; readonly deleted: boolean } | null;
  /**
   * The playlist entries that leave with it, by sync id: those the account
   * may hold of a removed Track whose entries leave too (a voice note a scan
   * skips, the Track a duplicate fix drops). A Track removed by Delete or
   * Remove from Library keeps its entries as songs without a file, and a
   * retagged one keeps them under its new key, so either passes none.
   */
  readonly entries: readonly { readonly id: string; readonly changedAt: number }[];
}

/** The tombstones `songsLeaving` stamps. */
export interface SongsLeaving {
  readonly songs: readonly SyncSong[];
  readonly favorites: readonly SyncFavorite[];
  readonly playlistEntries: readonly SyncPlaylistEntry[];
}

/**
 * The tombstones Tracks [leaving] their recording keys send up, each stamped
 * by this phone at [now], or just after the row's last change if that's
 * later. A song leaves the account when no Track [staying] on the phone has
 * its key and the [account] has it. A star never leaves with a Track
 * [removed] from the Library: it stays in Favorites (`keptStars`). A
 * retagged Track's star leaves its old key, going up under the new one, when
 * no Track staying with the old key is starred (two Tracks with one key are
 * one song, with one star). A removed Track unstarred since the last push
 * still sends that unstar, unless another Track of its song, staying or
 * leaving, is starred. The entries that leave with a Track always
 * leave: they were that Track's alone.
 */
export const songsLeaving = (input: {
  /** The Tracks leave the Library (true), or are retagged to another key (false). */
  readonly removed: boolean;
  readonly leaving: readonly LeavingTrack[];
  /** The Tracks staying in the Library (a retagged one under its new key). */
  readonly staying: readonly { readonly recordingKey: string; readonly starred: boolean }[];
  /** The account's songs as the phone knows them (`SyncRow`s: tombstones included). */
  readonly account: readonly {
    readonly recordingKey: string;
    readonly changedAt: number;
    readonly deleted: boolean;
  }[];
  readonly now: number;
  readonly phoneId: string;
}): SongsLeaving => {
  const tombstone = (id: string, after: number): SyncRow & { readonly deleted: true } => ({
    id,
    changedAt: Math.max(input.now, after + 1),
    phoneId: input.phoneId,
    deleted: true,
  });
  const held = new Set(input.staying.map((track) => track.recordingKey));
  const starred = new Set(
    input.staying.filter((track) => track.starred).map((track) => track.recordingKey),
  );
  const account = new Map(input.account.map((song) => [song.recordingKey, song]));
  // A removed Track's live star stays with its song (`keptStars`), so the song keeps one.
  if (input.removed) {
    for (const track of input.leaving) {
      if (track.star?.deleted === false) starred.add(track.recordingKey);
    }
  }

  const songs = new Map<string, SyncSong>();
  const favorites = new Map<string, SyncFavorite>();
  const playlistEntries: SyncPlaylistEntry[] = [];
  for (const track of input.leaving) {
    const key = track.recordingKey;
    const song = account.get(key);
    if (!held.has(key) && song !== undefined && !song.deleted && !songs.has(key)) {
      songs.set(key, tombstone(key, song.changedAt));
    }
    const star = track.star;
    if (star !== null && (!input.removed || star.deleted) && !starred.has(key)) {
      const later = favorites.get(key);
      if (later === undefined || later.changedAt <= star.changedAt) {
        favorites.set(key, tombstone(key, star.changedAt));
      }
    }
    for (const entry of track.entries) playlistEntries.push(tombstone(entry.id, entry.changedAt));
  }
  return { songs: [...songs.values()], favorites: [...favorites.values()], playlistEntries };
};

/** A Library song leaving the Library, as its playlist entries are kept (`leavingSongEntry`). */
export interface LeavingSong {
  /** The YouTube video id of a song downloaded from YouTube Music, else `null`. */
  readonly videoId: string | null;
  readonly title: string;
  /** Its artist credit, for a song whose credit wasn't split into artists. */
  readonly artist: string;
  readonly artists: readonly string[];
  readonly album: string;
  readonly durationMs: number;
  readonly explicit: boolean;
}

/**
 * What a playlist entry of [song] becomes when the song leaves the Library
 * (Delete, Remove from Library, a signed-out scan that no longer finds its
 * file): the entry a song without a file is, in the same place. A song
 * downloaded from YouTube Music becomes a YT Music entry of its video, which
 * streams; any other an unsearched entry, which Wave searches on YouTube
 * Music as it does a Spotify import's. Neither knows a cover.
 */
export const leavingSongEntry = (
  song: LeavingSong,
): { readonly source: "stream"; readonly song: YtSong } | UnsearchedEntry => {
  const listed = {
    title: song.title,
    artists: song.artists.length > 0 ? song.artists : [song.artist],
    album: song.album === UNKNOWN_ALBUM || song.album === "" ? null : song.album,
    durationMs: song.durationMs > 0 ? song.durationMs : null,
    artworkUrl: null,
  };
  return song.videoId === null
    ? { source: "unsearched", song: listed }
    : { source: "stream", song: { videoId: song.videoId, ...listed, explicit: song.explicit } };
};

/** A starred Track leaving the Library, as `keptStars` reads it. */
export interface LeavingStar {
  readonly trackId: number;
  readonly recordingKey: string | null;
  /** When it was starred. */
  readonly addedAt: number;
  readonly song: LeavingSong;
}

/** A favorite without a file kept for Tracks leaving the Library (`keptStars`). */
export interface KeptFavorite extends NewFavoriteWithoutFile {
  readonly addedAt: number;
  /** The leaving Tracks whose star it keeps. */
  readonly trackIds: readonly number[];
}

/** What becomes of the stars of Tracks leaving the Library (`keptStars`). */
export interface KeptStars {
  /** Favorites without a file to keep, each starred when its Track was, with the Tracks it stands for. */
  readonly withoutFile: readonly KeptFavorite[];
  /** Tracks staying that take a leaving Track's star, with its date. */
  readonly star: readonly { readonly trackId: number; readonly addedAt: number }[];
}

/**
 * Where the stars of the starred Tracks [leaving] the Library (Delete,
 * Remove from Library, a signed-out scan losing a file, a skipped voice
 * note) go, since only Remove from Favorites unstars: each song stays in
 * Favorites as a favorite without a file, kept under its recording key with
 * the song its playlist entries keep (`leavingSongEntry`), so a file with
 * that key brought back meets its star again. A song a Track [staying] still
 * is keeps its star on that Track instead (on one starred already, it has
 * it). Tracks of one song are one favorite, starred at the earlier date. A
 * Track without a recording key is kept under the video it was downloaded
 * from, as a YT Music song starred is; one without either can't be kept.
 */
export const keptStars = (input: {
  readonly leaving: readonly LeavingStar[];
  readonly staying: readonly {
    readonly trackId: number;
    readonly recordingKey: string;
    readonly starred: boolean;
  }[];
}): KeptStars => {
  const staying = new Map<string, { trackId: number; starred: boolean }>();
  for (const track of input.staying) {
    const held = staying.get(track.recordingKey);
    if (held === undefined || (!held.starred && track.starred)) {
      staying.set(track.recordingKey, track);
    }
  }
  const withoutFile = new Map<string, KeptFavorite>();
  const star = new Map<number, number>();
  for (const track of input.leaving) {
    const stays = track.recordingKey === null ? undefined : staying.get(track.recordingKey);
    if (stays !== undefined) {
      if (stays.starred) continue;
      const held = star.get(stays.trackId);
      star.set(stays.trackId, held === undefined ? track.addedAt : Math.min(held, track.addedAt));
      continue;
    }
    const id =
      track.recordingKey ?? (track.song.videoId === null ? null : ytTrackId(track.song.videoId));
    if (id === null) continue;
    const held = withoutFile.get(id);
    const trackIds = [...(held?.trackIds ?? []), track.trackId];
    withoutFile.set(
      id,
      held !== undefined && held.addedAt <= track.addedAt
        ? { ...held, trackIds }
        : { id, song: leavingSongEntry(track.song), addedAt: track.addedAt, trackIds },
    );
  }
  return {
    withoutFile: [...withoutFile.values()],
    star: [...star].map(([trackId, addedAt]) => ({ trackId, addedAt })),
  };
};
