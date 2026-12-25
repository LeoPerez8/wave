import { artworkUri } from "@wave/client/artworkUri";
import { songRowShape, songRowView, type SongListRowSource, type SongRowState } from "@wave/core";

/** Android resolves raw cover paths itself when binding a recycled row. */
export function nativeSongRowPresentation(
  id: number,
  source: SongListRowSource,
  state: SongRowState,
) {
  const row = songRowView(source, state);
  const art = row.artwork;
  const cover =
    art.kind === "remote"
      ? art.url
      : art.kind === "file"
        ? (art.files.thumbPath ?? art.files.mediumPath ?? art.files.artworkPath)
        : null;
  return {
    id,
    title: row.title,
    detail: [row.secondLine, row.secondLineNote].filter(Boolean).join(" · "),
    description: row.accessibilityLabel,
    covers: cover ? [cover] : [],
    dimmed: row.dimmed,
    disabled: row.disabled,
    playing: row.playing,
    starred: row.starred,
    downloaded: row.badges.downloaded,
    explicit: row.badges.explicit,
    trailing: row.trailingText,
    checkable: source.kind !== "unavailable",
    progress: row.progress,
  };
}

/** The memoized leaf receives only display primitives and keyed action handlers. */
export const songRowPresentation = (
  source: SongListRowSource,
  state: SongRowState = {},
  key?: string,
  compact = false,
) => {
  const view = songRowView(source, state);
  const credit =
    "song" in source
      ? source.song
      : source.kind === "queue"
        ? source.track
        : source.kind === "history"
          ? source
          : undefined;
  const queueRow = view.recycleType === "queueSong" || view.recycleType === "queueHistory";
  const fadedCover = view.recycleType === "queueHistory";
  return {
    rowKey: key ?? view.key,
    recycleType: view.recycleType,
    title: view.title,
    coverArtist: credit && ("artist" in credit ? credit.artist : credit.artists.join(", ")),
    coverAlbum:
      credit && "album" in credit && typeof credit.album === "string" ? credit.album : undefined,
    coverVideo:
      credit && "videoId" in credit && typeof credit.videoId === "string"
        ? credit.videoId
        : undefined,
    secondLine: view.secondLine,
    /** Ends the second line whole, the credit before it cut short first ("Probable"). */
    secondLineNote: view.secondLineNote,
    oneLine: view.oneLine,
    trailingText: view.trailingText,
    explicit: view.badges.explicit,
    downloaded: view.badges.downloaded,
    downloadedMark: view.downloadedMark,
    artworkUri:
      view.artwork.kind === "file"
        ? artworkUri(view.artwork.files, "thumbnail")
        : view.artwork.kind === "remote"
          ? view.artwork.url
          : undefined,
    /** The whole row at 45%; History in the Queue fades only its cover and title. */
    dimmed: view.dimmed && !fadedCover,
    fadedCover,
    /** The star and length cells; a Queue row has its own controls there. */
    trailing: !queueRow && !compact,
    disabled: view.disabled,
    progress: view.progress,
    /** Search's lead song's kind, availability and length, under its credit (`lead`). */
    leadLine: view.leadLine,
    fileNotFound: view.fileNotFound,
    fileNotFoundIcon: view.fileNotFoundIcon,
    playing: view.playing,
    starred: view.starred,
    selecting: view.selecting,
    checked: "checked" in view.accessibilityState ? view.accessibilityState.checked : false,
    leading: view.leading.kind,
    number: "number" in view.leading ? view.leading.number : undefined,
    top: (view.leading.kind === "rank" || view.leading.kind === "rankedCover") && view.leading.top,
    /** The trailing cell: a length, a ranking by plays' compact plays ("5×"), or a wider label. */
    trailingWidth:
      state.trailingLabel !== undefined
        ? ("wide" as const)
        : state.countedPlays !== undefined
          ? ("count" as const)
          : ("length" as const),
    accessibilityRole: view.accessibilityRole,
    // A compact row draws no length, so its label says it.
    accessibilityLabel:
      compact && view.trailingText !== ""
        ? `${view.accessibilityLabel}, ${view.trailingText}`
        : view.accessibilityLabel,
    /**
     * Related's row: no star or length cell, smaller type and a smaller cover, so names get the
     * room. A favorite's star sits beside its credit.
     */
    ...(compact ? { compact: true } : {}),
  };
};
export type SongRowPresentation = ReturnType<typeof songRowPresentation>;

const sameFields = (a: object | null | undefined, b: object | null | undefined): boolean => {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
};
/**
 * Two row sources with the same fields, a plain object among them (a Queue row's entry, built
 * afresh on every render) compared field by field too (#1441).
 */
const sameSource = (a: SongListRowSource, b: SongListRowSource): boolean => {
  if (a === b) return true;
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => {
      const before = left[key];
      const after = right[key];
      return (
        before === after ||
        (isPlainObject(before) && isPlainObject(after) && sameFields(before, after))
      );
    })
  );
};
const isPlainObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
const sameState = (a: SongRowState, b: SongRowState): boolean =>
  sameFields(a.leading, b.leading) &&
  sameFields(a.download, b.download) &&
  sameFields(
    { ...a, leading: undefined, download: undefined },
    { ...b, leading: undefined, download: undefined },
  );

/**
 * Keeps only nearby rows; a long scroll cannot retain the whole Library. A [compact] list's rows
 * are all compact (`songRowPresentation`).
 */
export const createSongListModel = (limit = 256, compact = false) => {
  const cache = new Map<
    string,
    { source: SongListRowSource; state: SongRowState; shown: SongRowPresentation }
  >();
  return {
    /**
     * The row's recycle type and height in lines alone (Core's `songRowShape`), from what its
     * entry states (an album's credit), for the list to pool and size every row before it draws
     * any (#2399): no key, no text. The stores a row follows never change its height.
     */
    shape: songRowShape,
    /** [key] is the list's key for the row; the presentation's `rowKey` is it. */
    row(source: SongListRowSource, state: SongRowState = {}, key?: string): SongRowPresentation {
      const cacheKey = key ?? songRowView(source).key;
      const previous = cache.get(cacheKey);
      if (
        previous !== undefined &&
        sameSource(previous.source, source) &&
        sameState(previous.state, state)
      )
        return previous.shown;
      const shown = songRowPresentation(source, state, cacheKey, compact);
      cache.delete(cacheKey);
      cache.set(cacheKey, { source, state, shown });
      if (cache.size > limit) cache.delete(cache.keys().next().value!);
      return shown;
    },
  };
};
