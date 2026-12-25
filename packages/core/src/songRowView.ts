import { ytDownloadLine, ytDownloadProgress, type YtDownloadStatus } from "./ytDownloads.ts";
import {
  playlistSongKey,
  unsearchedTrackId,
  unavailableEntryView,
  type UnsearchedSong,
  type UnavailableSong,
} from "./playlistEntries.ts";
import { ytSongArtist, ytSongCredit, ytTrackId, type YtSong } from "./ytMusic.ts";
import type { ExplicitFlag } from "./explicit.ts";
import { showsExplicitBadge } from "./explicit.ts";
import { trackRowDownloaded } from "./trackRowDownloaded.ts";
import { spokenWithAdder } from "./collaborationScreen.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { trackRowTrailing } from "./trackRowTrailing.ts";

/** Local cover files, not URIs. The app's artwork helper resolves the chosen file. */
export interface SongRowFiles {
  readonly thumbPath?: string | null | undefined;
  readonly mediumPath?: string | null | undefined;
  readonly artworkPath?: string | null | undefined;
}

/** Only the Library fields a row displays. Full songs and paged summaries fit structurally. */
export interface SongRowLibrarySong extends SongRowFiles {
  readonly id: number;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
  readonly explicit: ExplicitFlag;
}

export type SongRowSource = (
  | {
      readonly kind: "library";
      readonly song: SongRowLibrarySong & { readonly path: string | null };
    }
  | {
      readonly kind: "librarySummary";
      readonly song: SongRowLibrarySong & { readonly hasFile: boolean };
    }
  | { readonly kind: "missing"; readonly song: SongRowLibrarySong }
  | { readonly kind: "ytMusic"; readonly song: YtSong }
  | { readonly kind: "unsearched"; readonly song: UnsearchedSong }
  | { readonly kind: "unavailable"; readonly song: UnavailableSong }
  | {
      readonly kind: "queue";
      readonly entry: { readonly key: string; readonly trackId: string };
      readonly track?:
        (SongRowFiles & { readonly title: string; readonly artist: string }) | undefined;
      readonly missing?: boolean;
      /** Queue History fades the cover and title, without adding to the spoken label. */
      readonly history?: boolean;
      /**
       * Who added the song, an Up Next song of a collaborative playlist (Core's
       * `queueEntryAdder`): the spoken label ends with it.
       */
      readonly requestedBy?: string;
      readonly addedBy?: string | undefined;
      /**
       * Whose orbits an Up Next song of a DJ Jam came from (Core's `jamEntryAdder`; null for
       * the owner): the spoken label ends with it, in place of [addedBy].
       */
      readonly fromOrbits?: readonly (string | null)[] | undefined;
    }
  | {
      readonly kind: "history";
      readonly id: number | string;
      /** Current Library id, if the snapshot's song still exists. */
      readonly trackId?: string | undefined;
      readonly title: string;
      readonly artist: string;
      readonly durationMs: number | null;
      readonly explicit?: ExplicitFlag | boolean;
      /** Resolved by the history artwork policy: snapshot, current song, then remote. */
      readonly artwork?: SongRowArtwork;
      readonly missing?: boolean;
      readonly unavailable?: boolean;
      readonly disabled?: boolean;
    }
) & {
  /** A persisted playlist entry id, when the list has one. */
  readonly key?: string;
  /** Zero for the first song; positive only for actual duplicates, never the list index. */
  readonly occurrence?: number;
};

/** Non-song slots whose trees must never recycle into a song row. */
export type SongListRowSource =
  | SongRowSource
  | {
      readonly kind: "discHeader";
      readonly key: string;
      readonly label: string;
      /** What TalkBack reads for the head, when it differs from [label] ("Disc 2, 46 minutes"). */
      readonly spokenLabel?: string | undefined;
      /** The head's ⋯ button, which opens the disc's menu ("Disc 2 options"); none without it. */
      readonly menuLabel?: string | undefined;
    }
  | { readonly kind: "loading"; readonly key: string };

export type SongRowRecycleType =
  | "librarySong"
  | "ytSong"
  | "queueSong"
  | "queueHistory"
  | "unavailableEntry"
  | "discHeader"
  | "loadingRow";

/**
 * A row's cover. Rows request thumbnails: a local cover hands over the files
 * it has, and the app's one artwork helper picks among them, so a row
 * follows the same fallback order as every other cover.
 */
export type SongRowArtwork =
  | { readonly kind: "file"; readonly files: SongRowFiles }
  | { readonly kind: "remote"; readonly url: string; readonly size: "thumbnail" }
  | { readonly kind: "placeholder" };

/**
 * The row's first cell. `cover` is a song card's row (Songs, Favorites, a genre, Search, Home,
 * the artist page, Add to Playlist): its cover at 4dp with no play disc, which only a song tile
 * draws. `artwork` is the plain cover. `rankedCover` is a ranking that shows covers (the artist
 * page's Popular): the rank in its own cell, left empty for a song without one, then the cover.
 * `lead` is Search's lone song shown once as its Top Result (Core's `searchLeadSong`, #2372): a
 * large cover, the title and its notes (Core's `leadTitle`), the credit, then the `leadLine`.
 */
export type SongRowLeading =
  | { readonly kind: "artwork" | "cover" | "lead" }
  | { readonly kind: "trackNumber"; readonly number?: number | undefined }
  | { readonly kind: "rank"; readonly number: number }
  | { readonly kind: "rankedCover"; readonly number?: number | undefined };

export interface SongRowState {
  readonly playing?: boolean;
  readonly starred?: boolean;
  readonly selection?: "off" | "checked" | "unchecked" | "disabled";
  readonly leading?: SongRowLeading;
  /**
   * A ranking by plays' counted plays (Home's Most played, Stats, an artist's Most played): shown
   * compact ("5×") in the trailing cell, since the list's title gives the unit, and spoken in full
   * ("5 plays").
   */
  readonly countedPlays?: number | undefined;
  readonly trailingLabel?: string | undefined;
  /**
   * Whether the second line starts with the row's kind ("Song · <artist>"). `spoken` keeps the
   * kind in TalkBack's label but shows the credit alone: the lists that hold songs alone
   * (Library › Songs, a genre's songs, Favorites; see Kind cards).
   */
  readonly kindLine?: boolean | "spoken";
  /** On a genre's page: the genre is only probable for the song, which its credit's end says. */
  readonly probableGenre?: boolean;
  readonly download?: YtDownloadStatus | null | undefined;
  readonly fileNotFound?: boolean;
  readonly unavailable?: boolean;
  readonly disabled?: boolean;
  /** False suppresses remote covers when YT Music is off. Local files still display. */
  readonly remoteArtwork?: boolean;
  /** The language the row reads in; English unless given. */
  readonly language?: AppLanguage | undefined;
  /**
   * On an album's page, the album's credit: a track credited exactly as it (`oneLine`) shows
   * number, title and length on one line.
   */
  readonly album?: AlbumCredit | undefined;
}

/** The credit of the album a row is listed on, as written, and whether it's a compilation. */
export interface AlbumCredit {
  readonly credit: string;
  readonly compilation: boolean;
}

/**
 * Whether a track credited [credit] on [album] leaves its credit out (the album page's back
 * cover): only when it is the album's credit exactly, the same names in the same order with the
 * same features, and never on a compilation, whose tracks each name their artist.
 */
const creditIsAlbums = (credit: string, album: AlbumCredit | undefined): boolean =>
  album !== undefined && !album.compilation && credit === album.credit;

export interface SongRowView {
  readonly key: string;
  readonly recycleType: SongRowRecycleType;
  readonly title: string;
  /** Empty on a `oneLine` row with nothing but the album's credit to say. */
  readonly secondLine: string;
  /**
   * What ends the second line after its credit and is never cut short ("Probable"); null without
   * it, or while the line says something else (a download, a missing file).
   */
  readonly secondLineNote: string | null;
  /**
   * The row is one line tall (an album's track credited as the album, `SongRowState.album`, that
   * isn't unavailable). It follows the credit alone, so a download or a missing file still shows
   * its line under the title.
   */
  readonly oneLine: boolean;
  /**
   * Where a downloaded song's mark sits: on its second line, or beside its title when a one-line
   * row has no second line; null when it isn't downloaded.
   */
  readonly downloadedMark: "title" | "secondLine" | null;
  readonly trailingText: string;
  readonly badges: { readonly explicit: boolean; readonly downloaded: boolean };
  readonly artwork: SongRowArtwork;
  readonly dimmed: boolean;
  readonly disabled: boolean;
  readonly downloadLine: string | null;
  /**
   * Search's lead song's last line (`lead`): its kind, whether it isn't on the phone (or its
   * download's stage; its mark says a downloaded one is), then its length. Null for every other row.
   */
  readonly leadLine: string | null;
  readonly progress: number | null;
  readonly fileNotFound: boolean;
  readonly fileNotFoundIcon: "leading" | "trailing" | null;
  readonly playing: boolean;
  readonly starred: boolean;
  readonly selecting: boolean;
  readonly leading:
    | Exclude<SongRowLeading, { readonly kind: "rank" | "rankedCover" }>
    | { readonly kind: "rank"; readonly number: number; readonly top: boolean }
    | { readonly kind: "rankedCover"; readonly number?: number | undefined; readonly top: boolean };
  readonly accessibilityState:
    | { readonly disabled: boolean; readonly selected: boolean }
    | { readonly disabled: boolean; readonly checked: boolean };
  readonly accessibilityLabel: string;
  readonly accessibilityRole: "button" | "checkbox" | "header" | "text";
}

const localArtwork = ({ thumbPath, mediumPath, artworkPath }: SongRowFiles): SongRowArtwork =>
  thumbPath || mediumPath || artworkPath
    ? {
        kind: "file",
        files: {
          ...(thumbPath ? { thumbPath } : {}),
          ...(mediumPath ? { mediumPath } : {}),
          ...(artworkPath ? { artworkPath } : {}),
        },
      }
    : { kind: "placeholder" };

interface RowContent {
  readonly key: string;
  readonly trackId: string;
  readonly title: string;
  readonly credit: string;
  readonly durationMs: number | null;
  readonly explicit: boolean;
  readonly artwork: SongRowArtwork;
  readonly missing: boolean;
  readonly unavailable: boolean;
  readonly disabled: boolean;
}

const contentOf = (source: SongRowSource, language: AppLanguage = "en"): RowContent => {
  switch (source.kind) {
    case "library":
    case "librarySummary":
    case "missing": {
      const { song } = source;
      const missing =
        source.kind === "missing" ||
        (source.kind === "library"
          ? source.song.path === null
          : source.kind === "librarySummary" && !source.song.hasFile);
      return {
        key: String(song.id),
        trackId: String(song.id),
        title: song.title,
        credit: song.artist,
        durationMs: song.durationMs,
        explicit: showsExplicitBadge(song.explicit),
        artwork: localArtwork(song),
        missing,
        unavailable: false,
        disabled: false,
      };
    }
    case "ytMusic":
    case "unsearched":
    case "unavailable": {
      const { song } = source;
      const key =
        source.kind === "ytMusic"
          ? ytTrackId(source.song.videoId)
          : source.kind === "unsearched"
            ? unsearchedTrackId(song)
            : playlistSongKey({ source: "unavailable", song: source.song });
      return {
        key,
        trackId: key,
        title: song.title,
        credit:
          source.kind === "unavailable"
            ? unavailableEntryView(source.song, language).line
            : ytSongCredit(song),
        durationMs: song.durationMs,
        explicit: source.kind === "ytMusic" && showsExplicitBadge(source.song.explicit),
        artwork: song.artworkUrl
          ? { kind: "remote", url: song.artworkUrl, size: "thumbnail" }
          : { kind: "placeholder" },
        missing: false,
        unavailable: source.kind === "unavailable",
        disabled: false,
      };
    }
    case "queue":
      return {
        key: source.entry.key,
        trackId: source.track === undefined ? "" : source.entry.trackId,
        title: source.track?.title ?? " ",
        credit: source.track?.artist ?? " ",
        durationMs: null,
        explicit: false,
        artwork: localArtwork(source.track ?? {}),
        missing: source.missing === true,
        unavailable: false,
        disabled: false,
      };
    case "history":
      return {
        key: `play:${source.id}`,
        trackId: source.trackId ?? `history:${source.id}`,
        title: source.title,
        credit: source.artist,
        durationMs: source.durationMs,
        explicit: showsExplicitBadge(source.explicit ?? false),
        artwork: source.artwork ?? { kind: "placeholder" },
        missing: source.missing === true,
        unavailable: source.unavailable === true,
        disabled: source.disabled === true,
      };
  }
};

/**
 * The id a row's song goes by in the queue, for its playing flag, star and
 * download; null for a slot that isn't a song. A queue entry whose song is
 * gone from the Library has none (""), so it never shows as playing.
 */
export const songRowTrackId = (source: SongListRowSource): string | null =>
  source.kind === "discHeader" || source.kind === "loading" ? null : contentOf(source).trackId;

/** What a list needs of a row before drawing it: its recycle pool and its height in lines. */
export interface SongRowShape {
  readonly recycleType: SongRowRecycleType;
  readonly oneLine: boolean;
}

const recycleTypeOf = (source: SongRowSource): SongRowRecycleType => {
  switch (source.kind) {
    case "library":
    case "librarySummary":
    case "missing":
      return "librarySong";
    case "ytMusic":
    case "unsearched":
      return "ytSong";
    case "unavailable":
      return "unavailableEntry";
    case "queue":
      return source.history ? "queueHistory" : "queueSong";
    case "history":
      return source.trackId === undefined ? "ytSong" : "librarySong";
  }
};

/** The credit a row's one-line test weighs: a streamed track numbered on its album page names its artists alone. */
const baseCreditOf = (source: SongRowSource, state: SongRowState, row: RowContent): string =>
  source.kind === "ytMusic" && state.leading?.kind === "trackNumber"
    ? ytSongArtist(source.song)
    : row.credit;

/**
 * Whether [source]'s row is one line (`SongRowView.oneLine`). Only an album page's rows can be,
 * so [row] (its text) is worked out only for them.
 */
const oneLineOf = (source: SongRowSource, state: SongRowState, row: () => RowContent): boolean => {
  if (
    state.album === undefined ||
    state.leading?.kind === "lead" ||
    source.kind === "queue" ||
    state.kindLine ||
    state.unavailable === true
  )
    return false;
  const content = row();
  return !content.unavailable && creditIsAlbums(baseCreditOf(source, state, content), state.album);
};

/**
 * [source]'s `recycleType` and `oneLine`, which `songRowView` gives too, without its text (#2399):
 * a list sizes and pools every row of a playlist of thousands before it draws any, and the
 * whole view's credit, length and spoken label cost that many times over.
 */
export const songRowShape = (source: SongListRowSource, state: SongRowState = {}): SongRowShape => {
  if (source.kind === "discHeader") return { recycleType: "discHeader", oneLine: false };
  if (source.kind === "loading") return { recycleType: "loadingRow", oneLine: false };
  return {
    recycleType: recycleTypeOf(source),
    oneLine: oneLineOf(source, state, () => contentOf(source, state.language ?? "en")),
  };
};

/** Computes display values only: no stores, callbacks, queries or native dependencies. */
export const songRowView = (source: SongListRowSource, state: SongRowState = {}): SongRowView => {
  const language = state.language ?? "en";
  const text = catalogueOf(language).library;
  const playing = state.playing === true;
  const selection = state.selection ?? "off";
  const selecting = selection !== "off";
  const leading: SongRowView["leading"] =
    state.leading?.kind === "rank" || state.leading?.kind === "rankedCover"
      ? { ...state.leading, top: state.leading.number === 1 }
      : (state.leading ?? { kind: "artwork" as const });
  if (source.kind === "discHeader" || source.kind === "loading") {
    const title = source.kind === "discHeader" ? source.label : "";
    return {
      key: source.key,
      recycleType: source.kind === "discHeader" ? "discHeader" : "loadingRow",
      title,
      secondLine: "",
      secondLineNote: null,
      oneLine: false,
      downloadedMark: null,
      trailingText: "",
      badges: { explicit: false, downloaded: false },
      artwork: { kind: "placeholder" },
      dimmed: false,
      disabled: true,
      downloadLine: null,
      leadLine: null,
      progress: null,
      fileNotFound: false,
      fileNotFoundIcon: null,
      playing: false,
      starred: false,
      selecting: false,
      leading,
      accessibilityState: { disabled: true, selected: false },
      accessibilityRole: source.kind === "discHeader" ? "header" : "text",
      accessibilityLabel:
        source.kind === "discHeader" ? (source.spokenLabel ?? title) : text.row.loadingSong,
    };
  }
  const row = contentOf(source, language);
  const unavailable = row.unavailable || state.unavailable === true;
  const fileNotFound = state.fileNotFound === true;
  const downloaded =
    !unavailable &&
    trackRowDownloaded({ trackId: row.trackId, missing: row.missing, fileNotFound });
  const queue = source.kind === "queue";
  const queueSpoken =
    source.kind === "queue"
      ? `${source.track?.title ?? text.row.song}, ${source.track?.artist ?? ""}${downloaded ? `, ${text.row.downloaded}` : ""}`
      : "";
  const remoteSong = source.kind === "ytMusic" || source.kind === "unsearched";
  const download = row.missing || remoteSong ? (state.download ?? null) : null;
  const downloadLine = ytDownloadLine(download, catalogueOf(language));
  const baseCredit = baseCreditOf(source, state, row);
  const kindCredit = state.kindLine ? text.songRow(baseCredit) : baseCredit;
  const shownKindCredit = state.kindLine === "spoken" ? baseCredit : kindCredit;
  const remoteDownload = remoteSong && downloadLine !== null;
  const credit = remoteDownload ? downloadLine : kindCredit;
  const shownCredit = remoteDownload ? downloadLine : shownKindCredit;
  const stats = catalogueOf(language).stats;
  const trailingText =
    state.trailingLabel ??
    trackRowTrailing({ durationMs: row.durationMs, countedPlays: state.countedPlays }, language);
  const disabled =
    row.disabled || state.disabled === true || fileNotFound || selection === "disabled";
  // The lead keeps its credit on the second line; its kind and availability go on the last.
  const lead = leading.kind === "lead";
  const availability =
    downloadLine ??
    (unavailable
      ? text.row.unavailableLine
      : fileNotFound
        ? text.row.fileNotFound
        : downloaded
          ? null
          : text.row.notDownloadedLine);
  const oneLine = oneLineOf(source, state, () => row);
  const secondLine = lead
    ? baseCredit
    : fileNotFound
      ? text.row.fileNotFound
      : (downloadLine ?? (oneLine ? "" : shownCredit));
  const probable = state.probableGenre === true ? text.row.probableGenre : null;
  return {
    key: source.key ?? (source.occurrence ? `${row.key}:occurrence:${source.occurrence}` : row.key),
    recycleType: recycleTypeOf(source),
    title: row.title,
    secondLine,
    secondLineNote: fileNotFound || downloadLine !== null || lead ? null : probable,
    oneLine,
    downloadedMark: !downloaded ? null : secondLine === "" ? "title" : "secondLine",
    trailingText,
    badges: { explicit: row.explicit, downloaded },
    artwork:
      state.remoteArtwork === false && row.artwork.kind === "remote"
        ? { kind: "placeholder" }
        : row.artwork,
    dimmed: row.missing || unavailable || (queue && source.history === true),
    disabled,
    downloadLine,
    leadLine: lead ? [text.row.song, availability, trailingText].filter(Boolean).join(" · ") : null,
    progress: ytDownloadProgress(download),
    fileNotFound,
    fileNotFoundIcon: !fileNotFound
      ? null
      : leading.kind === "trackNumber" || leading.kind === "rank"
        ? "leading"
        : "trailing",
    playing,
    starred: state.starred === true,
    selecting,
    leading,
    accessibilityRole: selecting ? "checkbox" : "button",
    accessibilityState: selecting
      ? { disabled, checked: selection === "checked" }
      : { disabled, selected: playing },
    accessibilityLabel: queue
      ? // An Up Next song of a collaborative playlist ends its spoken label with who added it;
        // a DJ Jam's song ends it with whose orbits it came from.
        source.fromOrbits !== undefined && source.fromOrbits.length > 0
        ? `${queueSpoken}, ${catalogueOf(language).playbackText.fromOrbits(source.fromOrbits)}`
        : source.requestedBy
          ? `${queueSpoken}, ${catalogueOf(language).party.requestedSong(source.requestedBy)}`
          : spokenWithAdder(queueSpoken, source.addedBy, language)
      : [
          row.title,
          credit,
          ...(probable === null ? [] : [probable]),
          ...(state.trailingLabel === undefined ? [] : [state.trailingLabel]),
          ...(row.explicit ? [text.row.explicit] : []),
          // The plays the cell shows compact, said in full; a trailing label replaces them.
          ...(state.countedPlays === undefined || state.trailingLabel !== undefined
            ? []
            : [stats.plays(state.countedPlays)]),
          ...(downloaded ? [text.row.downloaded] : []),
          ...(row.missing ? [downloadLine ?? text.row.notDownloaded] : []),
          ...(unavailable ? [text.row.unavailable] : []),
          ...(playing ? [text.row.nowPlaying] : []),
        ].join(", "),
  };
};
