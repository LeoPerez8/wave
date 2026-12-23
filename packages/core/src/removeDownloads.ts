/**
 * Remove Downloads (#2657): a fully downloaded playlist or album gives its space back. This
 * decides which of its files go and which stay, what the question says, and, once the listener
 * confirms, which of the files asked about still go. Anything unknown stays.
 */
import type { AlertSpec } from "./alert.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { formatStorageSize } from "./qualityReplacement.ts";

/** One of the list's files, with each reason it could have to stay; null when that isn't known. */
export interface DownloadedSong {
  readonly id: number;
  readonly path: string;
  readonly title: string;
  readonly sizeBytes: number;
  /** A live entry of a playlist other than the list itself holds it (any playlist, for an album). */
  readonly inAnotherPlaylist: boolean | null;
  readonly starred: boolean | null;
  /** Wave knows a YouTube Music recording it plays as once its file is gone. */
  readonly onYouTubeMusic: boolean | null;
}

/** What removing a list's downloads does. */
export interface DownloadsRemoval<S extends DownloadedSong = DownloadedSong> {
  readonly goes: readonly S[];
  /** What the files that go take. */
  readonly bytes: number;
  /** Songs that stay for another playlist or Favorites. */
  readonly kept: number;
  /** The other songs that stay: with no known YouTube Music recording, the file may be the only copy. */
  readonly onlyHere: number;
}

/** Which of [songs] go and which stay: a file goes only when every reason to stay is known not to hold. */
export const downloadsRemoval = <S extends DownloadedSong>(
  songs: readonly S[],
): DownloadsRemoval<S> => {
  const goes: S[] = [];
  let kept = 0;
  let onlyHere = 0;
  for (const song of new Map(songs.map((each) => [each.id, each])).values()) {
    if (song.inAnotherPlaylist !== false || song.starred !== false) kept += 1;
    else if (song.onYouTubeMusic !== true) onlyHere += 1;
    else goes.push(song);
  }
  return { goes, bytes: goes.reduce((sum, song) => sum + song.sizeBytes, 0), kept, onlyHere };
};

/**
 * The files to delete once the listener confirmed removing [asked]: those that still go as the
 * list stands [now]. A song starred or added to another playlist meanwhile stays, and so does one
 * that left the list or has another file. Nothing the question didn't count is added.
 */
export const confirmedRemoval = <S extends DownloadedSong>(
  asked: DownloadsRemoval<S>,
  now: DownloadsRemoval<S>,
): readonly S[] => {
  const paths = new Map(asked.goes.map((song) => [song.id, song.path]));
  return now.goes.filter((song) => paths.get(song.id) === song.path);
};

/**
 * The list the downloads are removed from: a playlist of the Library's, a YouTube Music playlist
 * (every playlist of the Library's is another one), or an album.
 */
export type DownloadsList = "playlist" | "ytPlaylist" | "album";

/** What the menu's entry says under its label: the space it frees, or that nothing goes. */
export const removeDownloadsLine = (removal: DownloadsRemoval, language: AppLanguage): string =>
  removal.goes.length === 0
    ? catalogueOf(language).removeDownloads.nothing
    : formatStorageSize(removal.bytes, language);

/** The question before [removal]; with nothing to remove, the message that says so instead. */
export const removeDownloadsAlert = (
  removal: DownloadsRemoval,
  {
    list,
    online,
    ytMusic,
  }: { readonly list: DownloadsList; readonly online: boolean; readonly ytMusic: boolean },
  language: AppLanguage,
): AlertSpec => {
  const text = catalogueOf(language).removeDownloads;
  const { goes, kept, onlyHere } = removal;
  const where = list === "playlist" ? "anotherPlaylist" : "aPlaylist";
  const stays = [
    ...(kept > 0 ? [text.kept[where](kept)] : []),
    ...(onlyHere > 0 ? [text.onlyHere(onlyHere)] : []),
  ];
  const staying = stays.length === 0 ? [] : [text.staying(kept + onlyHere, stays)];
  const blocked = online ? "ytMusicOff" : ytMusic ? "offline" : "ytMusicOffAndOffline";
  if (goes.length === 0) return { title: text.nothing, message: staying[0] ?? text.noDownloads };
  return {
    title: text.title(goes.length),
    message: [
      text.frees(formatStorageSize(removal.bytes, language)),
      (list === "album" ? text.leaveLibrary : text.stayInPlaylist)(goes.length),
      ...staying,
      ...(online && ytMusic ? [] : [text.wontPlay[blocked](goes.length)]),
    ].join(" "),
    action: { label: text.remove, destructive: true },
  };
};
