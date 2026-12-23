/**
 * Which of a phone's files an account song is when none has its recording key (#2647;
 * docs/spec.md, "Wave account and sync" › Song identity). The key holds tags (album, title, disc
 * and track number), so a file retagged on one phone, or tagged differently from the start, has
 * another key than the same song's file on the other phone.
 */
import { RECORDING_LENGTH_TOLERANCE_MS } from "./sync.ts";

/** A file on the phone that may be the account song. */
export interface AccountSongFile<Id> {
  readonly id: Id;
  readonly recordingKey: string;
  readonly durationMs: number;
  /** Whether its local song (`linkSong`) is the account song's. */
  readonly sameSong: boolean;
  /** The change that took [recordingKey] out of the account; null while the account has it. */
  readonly removed: { readonly changedAt: number; readonly phoneId: string } | null;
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

/**
 * The [files] the account's [song] is, or null when it is none of them or it can't be told.
 * Lengths always agree within 3 s. In order:
 * 1. the files with its key;
 * 2. the files it was retagged from: the phone that took their key out of the account put this
 *    song in then or later, and it is the same local song, or has the same title or the same
 *    place on the same album;
 * 3. the files of the same song (or title) on the same album, unless both have a track number and
 *    they differ. Another album is another song.
 * Files with different keys that fit alike leave it untold.
 */
export const fileOfAccountSong = <Id>(
  song: {
    readonly recordingKey: string;
    readonly durationMs: number;
    readonly changedAt: number;
    readonly phoneId: string;
  },
  files: readonly AccountSongFile<Id>[],
): FoundAccountSong<Id> | null => {
  const near = files.filter(
    (file) =>
      file.durationMs > 0 &&
      song.durationMs > 0 &&
      Math.abs(file.durationMs - song.durationMs) <= RECORDING_LENGTH_TOLERANCE_MS,
  );
  const parts = partsOf(song.recordingKey);
  const found = (some: readonly AccountSongFile<Id>[]): FoundAccountSong<Id> | null => {
    const [first] = some;
    return first === undefined || some.some((file) => file.recordingKey !== first.recordingKey)
      ? null
      : {
          ids: some.map((file) => file.id),
          takesKey: first.recordingKey !== song.recordingKey && first.removed !== null,
        };
  };
  const retagged = ({ removed, recordingKey, sameSong }: AccountSongFile<Id>): boolean => {
    if (removed === null || removed.phoneId !== song.phoneId || song.changedAt < removed.changedAt)
      return false;
    const own = partsOf(recordingKey);
    if (sameSong) return true;
    if (own.album !== parts.album) return false;
    return own.title === parts.title || (own.place !== null && own.place === parts.place);
  };
  const alike = ({ recordingKey, sameSong }: AccountSongFile<Id>): boolean => {
    const own = partsOf(recordingKey);
    return (
      own.album === parts.album &&
      (sameSong || own.title === parts.title) &&
      (own.place === null || parts.place === null || own.place === parts.place)
    );
  };
  return (
    found(near.filter((file) => file.recordingKey === song.recordingKey)) ??
    found(near.filter(retagged)) ??
    found(near.filter(alike))
  );
};
