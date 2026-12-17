/**
 * Every song row's long-press menu in a native playlist (#2252), planned ahead of any hold so the
 * Activity's native host (#2251) opens a far row's whole menu as fast as a near one's, with no
 * JavaScript between the hold and the sheet. A playlist of thousands of songs has only a few
 * distinct menus: Core keys each row's plan by what it turns on (`songMenuKey`, `ytSongMenuKey`),
 * so each key is planned once (Core's `itemActions`, `ytSongMenu`) and every row with it shares
 * the plan; the row's own Release Date label travels beside it (`releaseDateLabelNow`).
 */
import type { ArtistRow, PlaylistEntryRow } from "@wave/client";
import {
  catalogueOf,
  itemActions,
  menuMissingSound,
  type MenuSoundGaps,
  nativeMenuRows,
  songMenuKey,
  ytSongMenu,
  ytSongMenuKey,
  type AppLanguage,
  type NativeMenuRow,
  type YtDownloads,
} from "@wave/core";

import type { ActionItems } from "@/playback/actionTargets";
import { releaseDateLabelNow, songMenuSubjectNow, type SongMarks } from "@/playback/itemActions";
import type { FindInLibrary } from "@/ytmusic/libraryFinder";
import { ytSongMenuInputsNow } from "@/ytmusic/YtSongActions";

export const rowMissingSound = (
  item: PlaylistEntryRow,
  gaps: MenuSoundGaps,
  onlineLookups: boolean,
) =>
  menuMissingSound(
    item.source === "library"
      ? { kind: "library", id: item.track.id }
      : item.source === "stream"
        ? { kind: "stream", videoId: item.song.videoId }
        : { kind: "unsearched" },
    gaps,
    onlineLookups,
  );

/** What every row's menu is planned under, as the list follows it. */
export interface SongRowMenuContext {
  readonly here: string;
  readonly gaps: MenuSoundGaps;
  readonly onlineLookups: boolean;
  readonly language: AppLanguage;
  readonly ytMusic: boolean;
  /** Starred YT Music songs waiting for their files. */
  readonly pending: ReadonlySet<string>;
  readonly marks: SongMarks;
  /** The Library as read so far; null before its first read. */
  readonly find: FindInLibrary | null;
  /** The download jobs the list follows: a row's download entries are planned from them. */
  readonly downloads: YtDownloads;
}

const noMatch: FindInLibrary = () => null;
const select = (): void => undefined;

/**
 * A planner keeping the plans it made, by key: [plan] gives a row's menu rows as its menu would
 * open now (a streamed song's as `openYtSongActions` opens it, any other song's as
 * `songMenuActions` does), or null for a row with no menu ([target] null).
 */
export const songRowMenuPlanner = () => {
  const plans = new Map<string, readonly NativeMenuRow[]>();
  const shared = (
    key: string,
    plan: () => readonly { readonly action: string }[],
    language: AppLanguage,
  ) => {
    let rows = plans.get(key);
    if (rows === undefined) {
      rows = nativeMenuRows(
        plan().map(({ action }) => ({ action })),
        language,
      );
      plans.set(key, rows);
    }
    return rows;
  };
  return (
    item: PlaylistEntryRow,
    target: ActionItems | null,
    context: SongRowMenuContext,
  ): readonly NativeMenuRow[] | null => {
    if (target === null || target.kind !== "track") return null;
    const { language } = context;
    const missingSound = rowMissingSound(item, context.gaps, context.onlineLookups);
    const [only] = target.items;
    if (item.source === "stream" && only !== undefined) {
      const { artists, options, download, inLibrary } = ytSongMenuInputsNow(
        item.song,
        { playlistItem: only.playlistItem, onSelect: select },
        context.find,
        missingSound,
        context.downloads,
      );
      return shared(
        `y${language}:${ytSongMenuKey(artists, options, download, inLibrary)}`,
        () => ytSongMenu(artists, options, download, inLibrary),
        language,
      );
    }
    const subject = songMenuSubjectNow(target, context.here, context.find ?? noMatch, {
      selectable: true,
      missingSound,
      ytMusic: context.ytMusic,
      downloads: true,
      downloadJobs: context.downloads,
      streamedArtists: true,
      pending: context.pending,
      marks: context.marks,
    });
    const key = songMenuKey<ArtistRow>(subject);
    const plan = () => itemActions(subject);
    return key === null
      ? nativeMenuRows(
          plan().map(({ action }) => ({ action })),
          language,
        )
      : shared(`s${language}:${key}`, plan, language);
  };
};

/**
 * [target]'s song's Release Date entry as its menu says it ("Released 4 Mar 2021"), or "" when
 * it says it as the catalogue does (no date known) or [target] is no one song. [typed] are the
 * dates the owner typed, as the list follows them.
 */
export const songRowReleaseLabel = (
  target: ActionItems | null,
  find: FindInLibrary | null,
  language: AppLanguage,
  typed: Readonly<Record<string, string>>,
): string => {
  const label = target === null ? null : releaseDateLabelNow(target, find ?? noMatch, typed);
  return label === null || label === catalogueOf(language).itemActions.labels.releaseDate
    ? ""
    : label;
};
