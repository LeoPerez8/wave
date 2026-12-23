/**
 * Which of a phone's files an account song is when none has its recording key (#2647;
 * docs/spec.md, "Wave account and sync" › Song identity). The key holds tags (album, title, disc
 * and track number), so a file retagged on one phone, or tagged differently from the start, has
 * another key than the same song's file on the other phone.
 */
import { RECORDING_LENGTH_TOLERANCE_MS } from "./sync.ts";

/** Two files of one key are copies of one recording when their lengths are this near (encoders pad a file). */
const COPY_LENGTH_TOLERANCE_MS = 100;

/** A song of the account, by its recording key. */
export interface AccountSong {
  readonly recordingKey: string;
  readonly durationMs: number;
  /** The video it was downloaded from, on the phone that put it in. */
  readonly videoId: string | null;
  readonly changedAt: number;
  readonly phoneId: string;
}

/** A file on the phone that may be the account song. */
export interface AccountSongFile<Id> {
  readonly id: Id;
  readonly recordingKey: string;
  readonly durationMs: number;
  readonly videoId: string | null;
  /** Whether its local song (`linkSong`) is the account song's. */
  readonly sameSong: boolean;
  /** The account's last change of [recordingKey] ([deleted]: it was taken out); null when it never had it. */
  readonly account: {
    readonly deleted: boolean;
    readonly changedAt: number;
    readonly phoneId: string;
  } | null;
}

/** The files an account song is, and whether they take its key as theirs. */
export interface FoundAccountSong<Id> {
  /** Copies with one key, first to last. */
  readonly ids: readonly Id[];
  /**
   * The account no longer has the files' own key: the song goes on under the new one. Otherwise
   * it has both, each phone keeping its own.
   */
  readonly takesKey: boolean;
}

/** The album (title and artist), title and disc.track a recording key (`recordingKey`) holds. */
const partsOf = (key: string) => {
  const [album = "", albumArtist = "", title = "", place = null] = key.split("\u001f");
  return { album: `${album}\u001f${albumArtist}`, title, place };
};

const near = (a: number, b: number, tolerance: number): boolean =>
  a > 0 && b > 0 && Math.abs(a - b) <= tolerance;

/**
 * Whether [song] is [file] retagged, whatever the tags: the same video, and the phone that took
 * the file's key out of the account put the song in then or later. Without a video, a song
 * deleted and another added in its place read the same, their lengths too, so nothing tells.
 */
const sameVideo = (song: AccountSong, file: AccountSongFile<unknown>): boolean =>
  song.videoId !== null &&
  song.videoId === file.videoId &&
  file.account?.deleted === true &&
  file.account.phoneId === song.phoneId &&
  file.account.changedAt <= song.changedAt;

/**
 * Whether [song] and [file] are one song on the same album: downloaded from the same video, or the
 * same song (or title) with one track number at most between them. Titles of symbols alone all
 * read as an empty one. A phone that put both keys in the account has two songs.
 */
const alike = (song: AccountSong, file: AccountSongFile<unknown>): boolean => {
  const [theirs, own] = [partsOf(song.recordingKey), partsOf(file.recordingKey)];
  const sameTitle = file.sameSong || (own.title !== "" && own.title === theirs.title);
  const onePlace = own.place === null || theirs.place === null || own.place === theirs.place;
  return (
    own.album === theirs.album &&
    ((song.videoId !== null && song.videoId === file.videoId) || (sameTitle && onePlace)) &&
    (file.account === null || file.account.deleted || file.account.phoneId !== song.phoneId)
  );
};

/**
 * The [files] the account's [song] is, or null when it is none of them or it can't be told: a
 * song shown twice is a lesser harm than two recordings under one key. Lengths always agree
 * within 3 s. In order:
 * 1. the files with its key;
 * 2. the files of the same video, retagged (`sameVideo`);
 * 3. the files of the same video on the same album, or of the same song or title there with one of
 *    the two without a track number (`alike`). Another album is another song.
 * It is left untold when files with different keys fit alike, when files of one key differ in
 * length (two recordings), or when one of [others], the account's other songs no file here has,
 * fits as well.
 */
export const fileOfAccountSong = <Id>(
  song: AccountSong,
  files: readonly AccountSongFile<Id>[],
  others: readonly AccountSong[] = [],
): FoundAccountSong<Id> | null => {
  const fits = (
    rule: (song: AccountSong, file: AccountSongFile<Id>) => boolean,
    each: AccountSong,
    among: readonly AccountSongFile<Id>[],
  ) =>
    among.filter(
      (file) =>
        near(file.durationMs, each.durationMs, RECORDING_LENGTH_TOLERANCE_MS) && rule(each, file),
    );
  const own = fits((each, file) => file.recordingKey === each.recordingKey, song, files);
  if (own.length > 0) return { ids: own.map((file) => file.id), takesKey: false };
  for (const rule of [sameVideo, alike]) {
    const found = fits(rule, song, files);
    const [first] = found;
    if (first === undefined) continue;
    const oneRecording = found.every(
      (file) =>
        file.recordingKey === first.recordingKey &&
        near(file.durationMs, first.durationMs, COPY_LENGTH_TOLERANCE_MS),
    );
    if (!oneRecording || others.some((other) => fits(rule, other, found).length > 0)) return null;
    return { ids: found.map((file) => file.id), takesKey: first.account?.deleted === true };
  }
  return null;
};
