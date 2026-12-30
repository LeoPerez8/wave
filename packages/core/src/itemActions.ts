/**
 * The actions Wave offers on library items, as one list shared by the
 * long-press menu (one item) and the selection bar (one or more checked
 * items), so a new menu entry shows up in selection too. Entries that only
 * make sense for a single target (Go to Album, Rename Playlist…) are offered
 * whenever the items still meet that condition.
 */

import { albumMenu, type AlbumMenuEntry } from "./albumMenu.ts";
import { artistMenu } from "./artistMenu.ts";
import { playlistMenu } from "./playlistMenu.ts";
import { en } from "./catalogueEn.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import {
  missingSongsDownloadActions,
  type MissingSongsDownloadAction,
} from "./missingSongDownload.ts";
import { isDetailPath } from "./navigation.ts";
import {
  libraryArtistKey,
  streamedArtistKeys,
  streamedArtistLink,
  type StreamedArtistContext,
  type StreamedArtistLink,
} from "./streamedArtist.ts";
import { ytDownloadActions, type YtDownloadAction, type YtDownloadStatus } from "./ytDownloads.ts";

/**
 * What kind of library item the actions are about. `mixed` is items of
 * several kinds checked together (an artist page's albums and songs, Home's
 * songs, albums, artists and playlists): they get only Play Next, Add to
 * Queue and Add to Playlist.
 */
export type ItemKind = "track" | "album" | "artist" | "playlist" | "genre" | "mixed";

/** The kind of items checked together: theirs when they're all one kind, otherwise `mixed`. */
export const commonKind = (kinds: readonly Exclude<ItemKind, "mixed">[]): ItemKind => {
  const first = kinds[0];
  return first !== undefined && kinds.every((kind) => kind === first) ? first : "mixed";
};

/** Where the actions show: an item's long-press menu, or the bar of a list in selection mode. */
export type ActionSurface = "menu" | "selection";

/** What the actions need to know about each item; kinds fill in what applies to them. */
export interface ActionItem {
  /** The item's album (a track's). */
  readonly albumId?: number | undefined;
  /**
   * The artists the item is credited to, primary first: each artist a track's
   * credit names, each album artist an album's credit names.
   */
  readonly artistIds?: readonly number[] | undefined;
  /**
   * A starred track, or a starred streamed song (a favorite without a
   * file).
   */
  readonly favorite?: boolean | undefined;
  /** A disliked song (Core's `dislikes.ts`): its entry reads Remove dislike. */
  readonly disliked?: boolean | undefined;
  /** A track shown in a playlist, which it can be removed from. */
  readonly inPlaylist?: boolean | undefined;
  /**
   * A song shown in a smart playlist it can be taken out of (Core's `isSmartRulesId`): Remove from
   * This Playlist takes it out of that one only (`smartTakenOut.ts`).
   */
  readonly takesOut?: boolean | undefined;
  /** An entry of Now Playing's Up Next, which it can be removed from. */
  readonly upNext?: boolean | undefined;
  /**
   * A missing song: a track the Wave account has and this phone has no file
   * for. It can't be queued, deleted or written to, only downloaded or
   * removed from the Library.
   */
  readonly missing?: boolean | undefined;
  /** Where a missing song's download is (`ytDownloadStatus`); null or undefined when never asked for. */
  readonly download?: YtDownloadStatus | null | undefined;
  /** A playlist shown with an image of its own instead of its mosaic. */
  readonly hasImage?: boolean | undefined;
  /** A playlist of the Playlists list, and whether it's pinned to its top; none where pins don't exist. */
  readonly pinned?: boolean | undefined;
  /**
   * A collaborative playlist (docs/spec.md, "Collaborative playlists"): the account signed in
   * owns it, or is another member.
   */
  readonly collaboration?: "owner" | "member" | undefined;
  /**
   * A YT Music song checked beside the Library's (Search, a playlist's
   * entry…): streamed, not a file. It joins the queue and playlists, can be
   * downloaded, and starred (which downloads it); what acts on files (Fix
   * Song, Delete) isn't for it.
   */
  readonly streamed?: boolean | undefined;
  /** A streamed song's artists, as YouTube Music credits them. */
  readonly artistNames?: readonly string[] | undefined;
  /** The browse id (`MPREb_…`) of a streamed song's YT Music album, when it has one. */
  readonly ytAlbum?: string | null | undefined;
  /** A streamed song the Library has a file of since it was listed: nothing left to download. */
  readonly downloaded?: boolean | undefined;
  /**
   * A playlist's unsearched entry (a song a Spotify import listed, not
   * searched yet), streamed as a YT Music entry is: it queues, joins
   * playlists and downloads (its download searches it first). It has no
   * video to star yet, so songs checked with it offer no Favorite, only
   * Remove from Favorites when all are starred (a favorite without a file).
   */
  readonly unsearched?: boolean | undefined;
  /**
   * A song Fix Song can do something for: it lacks lyrics, a track number, a
   * year, a genre or a checked explicit flag (`canFixSong`).
   */
  readonly fixable?: boolean | undefined;
  /** A missing recording profile, independent of file tags. */
  readonly needsSound?: boolean;
  /**
   * An album's missing songs, each as where its download is (null when never
   * asked for): the album offers to download them.
   */
  readonly missingSongs?: readonly (YtDownloadStatus | null)[] | undefined;
  /**
   * An album's songs on their way (its download group, #1475): running offers Pause Downloads,
   * paused Resume Downloads (`albumMenu`).
   */
  readonly downloads?: "running" | "paused" | undefined;
  /** An album all of which is downloaded: it offers Remove Downloads (`albumMenu`). */
  readonly allDownloaded?: boolean | undefined;
  /** An artist the account follows: its menu's Follow reads Following (`artistMenu`). */
  readonly followed?: boolean | undefined;
  /**
   * A collection's songs (an album's, artist's, playlist's or genre's), each
   * as a song's facts: Fix Songs runs on those that are files missing
   * something, so one of them is enough to offer it.
   */
  readonly songs?: readonly ActionItem[] | undefined;
  /**
   * A collection whose songs its menu hasn't read yet (#1644): Fix Songs keeps its place, a
   * reserved slot that settles once they're read (`collectionFixable`).
   */
  readonly songsUnread?: boolean | undefined;
}

/** A Library artist, as streamed songs' artists resolve to them. */
export interface LibraryArtistRef {
  readonly id: number;
  readonly name: string;
}

/**
 * What tells a streamed song's artists apart (Core's `streamedArtistLink`,
 * the page you're on aside): which names the Library has, and whether YT
 * Music is on.
 */
export type StreamedArtists<A extends LibraryArtistRef> = Omit<StreamedArtistContext<A>, "here">;

export interface ActionSubject<A extends LibraryArtistRef = LibraryArtistRef> {
  /** Explicitly false hides discovery actions. Omitted retains the caller's legacy behavior. */
  readonly ytMusic?: boolean | undefined;
  readonly kind: ItemKind;
  /** The items acted on: one for a menu, the checked ones (in list order) for the bar. */
  readonly items: readonly ActionItem[];
  /** Defaults to the menu. */
  readonly surface?: ActionSurface | undefined;
  /** The menu was opened from a list that can select: it offers Select. */
  readonly selectable?: boolean | undefined;
  /** Settings allows looking songs up online: songs missing something offer Fix Song. */
  readonly onlineLookups?: boolean | undefined;
  /** At least one selected recording lacks sound, including saved streams. */
  readonly missingSound?: boolean;
  /**
   * The song is the one playing (its card from the mini player's long press
   * or Now Playing's Song menu): Play Next and Add to Queue don't apply to
   * it, so its menu leaves them out and offers Party Requests in their
   * place, then, with YouTube Music on ([ytMusic] true), Related, which opens
   * Now Playing's Related view on it.
   */
  readonly playing?: boolean | undefined;
  /**
   * The song's menu starts a Magic Queue of its own (an Other orbits song's, which follows that
   * person's taste): Magic Queue is offered for any one song, a streamed or unsearched one too.
   */
  readonly ownMagicQueue?: boolean | undefined;
  /**
   * The items are plays checked in Listening History: the bar offers Remove from History, alone
   * when none of the plays has a song to act on ([items] is empty).
   */
  readonly plays?: boolean | undefined;
  /** The current route, so Go to doesn't lead to the page you're on. */
  readonly here: string;
  /** The browse id of the YT Music album page you're on, so Go to Album doesn't lead to it. */
  readonly ytAlbumHere?: string | null | undefined;
  /**
   * How streamed songs' artists resolve, so Go to Artist can offer the
   * artists they share with the other items; without it, they offer none.
   */
  readonly streamedArtists?: StreamedArtists<A> | undefined;
}

export type ItemAction =
  | "playNext"
  | "addToQueue"
  | "magicQueue"
  | "addToPlaylist"
  | "pinPlaylist"
  | "unpinPlaylist"
  | "favorite"
  | "unfavorite"
  | "dislike"
  | "removeDislike"
  | "removeFromPlaylist"
  | "takeOut"
  | "removeFromQueue"
  | "removeFromHistory"
  | "goToAlbum"
  | "goToArtist"
  | "follow"
  | "following"
  | "renamePlaylist"
  | "changeImage"
  | "adjustImage"
  | "removeImage"
  | "share"
  | "deletePlaylist"
  | "deletePlaylists"
  | "makeCollaborative"
  | "collaboration"
  | "leavePlaylist"
  | "fixSong"
  | "fixSongs"
  | "editSong"
  | "releaseDate"
  | "select"
  | "delete"
  | "removeFromLibrary"
  | "download"
  | "cancelDownload"
  | "retryDownload"
  | "downloadMissingSongs"
  | "retryFailed"
  | "pauseDownloads"
  | "resumeDownloads"
  | "removeDownloads"
  | "partyRequests"
  | "related";

/**
 * Where a link to an item's artists leads (Go to Artist, Now Playing's artist
 * line): straight to the one artist, or a choice of several.
 */
export type ArtistLink =
  | { readonly kind: "open"; readonly artistId: number }
  | { readonly kind: "choose"; readonly artistIds: readonly number[] };

/**
 * One entry, in the order shown; Go to entries carry where they lead. Go to
 * Artist on items that include streamed songs leads where a streamed song's
 * artist link does (`streamedArtistLink`).
 */
export type ItemActionEntry<A extends LibraryArtistRef = LibraryArtistRef> =
  | { readonly action: Exclude<ItemAction, "goToAlbum" | "goToArtist" | "editSong"> }
  | SongEditEntry
  | { readonly action: "goToAlbum"; readonly albumId: number }
  /** A streamed song's YT Music album page, by its browse id (`MPREb_…`). */
  | { readonly action: "goToAlbum"; readonly album: string }
  | { readonly action: "goToArtist"; readonly artists: ArtistLink }
  | {
      readonly action: "goToArtist";
      readonly streamedArtists: Exclude<StreamedArtistLink<A>, { readonly kind: "here" }>;
    };

/** The edits one song's Song Details card offers, beside its file's details. */
export type SongEditAction = "fixSong" | "releaseDate";
export interface SongEditEntry {
  readonly action: "editSong";
  readonly edits: readonly SongEditAction[];
}

/** The edits that apply to a song: Release Date always, Fix Song before it when it lacks something. */
const songEdits = (fixable: boolean): SongEditEntry => ({
  action: "editSong",
  edits: fixable ? ["fixSong", "releaseDate"] : ["releaseDate"],
});

/**
 * [entries] with Song Details's edits standing apart in its place, for what has no Song Details card:
 * the desktop's menus, and a row's swipe, which runs Fix Song itself.
 */
export const separateSongEdits = <E extends { readonly action: string }>(
  entries: readonly (E | SongEditEntry)[],
): (Exclude<E, SongEditEntry> | { readonly action: SongEditAction })[] =>
  entries.flatMap((entry): (Exclude<E, SongEditEntry> | { readonly action: SongEditAction })[] =>
    "edits" in entry
      ? entry.edits.map((action) => ({ action }))
      : [entry as Exclude<E, SongEditEntry>],
  );

/** What each entry says, in English (`strings.itemActions.labels` in the app's language). */
export const ITEM_ACTION_LABELS: { readonly [A in ItemAction]: string } = en.itemActions.labels;

/**
 * Entries that delete something for good, shown in the destructive colour:
 * a song's file, a song from the Library, a playlist (its menu's Delete
 * Playlist) or several (the selection bar's Delete Playlists), and a
 * collaborative playlist's Leave Playlist.
 */
export const isDestructiveAction = (action: ItemAction): boolean =>
  action === "delete" ||
  action === "removeFromLibrary" ||
  action === "deletePlaylist" ||
  action === "deletePlaylists" ||
  action === "leavePlaylist";

/**
 * Entries that ask before acting: selection mode stays until the question is
 * answered, so Cancel leaves the checked items as they were.
 */
export const confirmsFirst = (action: ItemAction): boolean =>
  action === "delete" ||
  action === "removeFromLibrary" ||
  action === "deletePlaylist" ||
  action === "deletePlaylists" ||
  action === "leavePlaylist";

/**
 * A song with no file here yet (missing, or streamed, an unsearched one
 * included): Download fetches it.
 */
export const needsDownload = (item: ActionItem): boolean =>
  item.missing === true || (item.streamed === true && item.downloaded !== true);

/** The value every item has, or undefined when they differ or any lacks one. */
const shared = (values: readonly (number | undefined)[]): number | undefined => {
  const first = values[0];
  return first !== undefined && values.every((value) => value === first) ? first : undefined;
};

/**
 * Where a link to artists [artistIds] (an item's, primary first) leads from
 * the page [here]: the page you're on is left out, a single artist opens
 * straight away, several are a choice. Undefined when none is left.
 */
export const artistLink = (artistIds: readonly number[], here: string): ArtistLink | undefined => {
  const offered = [...new Set(artistIds)].filter((id) => !isDetailPath(here, "artist", id));
  const [first] = offered;
  if (first === undefined) return undefined;
  return offered.length === 1
    ? { kind: "open", artistId: first }
    : { kind: "choose", artistIds: offered };
};

/** The artists every item is credited to, as the first lists them; none when they differ. */
const sharedArtists = (items: readonly ActionItem[]): readonly number[] => {
  const first = items[0]?.artistIds ?? [];
  const set = new Set(first);
  const same = (ids: readonly number[] | undefined): boolean =>
    ids !== undefined &&
    ids.length > 0 &&
    new Set(ids).size === set.size &&
    ids.every((id) => set.has(id));
  return items.every((item) => same(item.artistIds)) ? first : [];
};

/**
 * Go to Artist on items that include streamed songs: when every item is by
 * the same artists (a streamed song's names resolved as its menu resolves
 * them), it leads where the first streamed song's link does. None with YT
 * Music off, as a streamed song's menu has none.
 */
const streamedGoToArtist = <A extends LibraryArtistRef>(
  items: readonly ActionItem[],
  { here, streamedArtists: context }: ActionSubject<A>,
): ItemActionEntry<A> | undefined => {
  if (context === undefined || !context.enabled) return undefined;
  const keysOf = (item: ActionItem): ReadonlySet<string> =>
    new Set(
      item.streamed === true
        ? streamedArtistKeys(item.artistNames ?? [], context.libraryArtist)
        : (item.artistIds ?? []).map(libraryArtistKey),
    );
  const [first, ...rest] = items.map(keysOf);
  if (first === undefined || first.size === 0) return undefined;
  const same = (keys: ReadonlySet<string>): boolean =>
    keys.size === first.size && [...keys].every((key) => first.has(key));
  if (!rest.every(same)) return undefined;
  const lead = items.find((item) => item.streamed === true);
  const link = streamedArtistLink(lead?.artistNames ?? [], { ...context, here });
  return link === undefined || link.kind === "here"
    ? undefined
    : { action: "goToArtist", streamedArtists: link };
};

/**
 * The YT Music album page Go to Album opens for a streamed song: its [album], with YT Music on;
 * none for a song without one, or on that page ([here]).
 */
export const ytAlbumLink = (
  album: string | null | undefined,
  here: string | null | undefined,
  ytMusic: boolean | undefined,
): string | undefined =>
  ytMusic === true && album !== undefined && album !== null && album !== "" && album !== here
    ? album
    : undefined;

/** Where one song's menu leads for a streamed song's YT Music album (`ytAlbumLink`). */
const menuYtAlbum = <A extends LibraryArtistRef>({
  kind,
  items,
  surface = "menu",
  ytAlbumHere,
  ytMusic,
}: ActionSubject<A>): string | undefined =>
  kind === "track" && surface === "menu" && items.length === 1 && items[0]?.streamed === true
    ? ytAlbumLink(items[0].ytAlbum, ytAlbumHere, ytMusic)
    : undefined;

/** An album's download entries, by what each stands for in Settings' Download All. */
const ALBUM_DOWNLOAD_ACTIONS: {
  readonly [A in MissingSongsDownloadAction]:
    "downloadMissingSongs" | "retryFailed" | "cancelDownload";
} = {
  downloadAll: "downloadMissingSongs",
  retryFailed: "retryFailed",
  cancel: "cancelDownload",
};

/** The kinds whose items hold songs Fix Songs can run on. */
export type CollectionKind = Extract<ItemKind, "album" | "artist" | "playlist" | "genre">;

const COLLECTIONS: ReadonlySet<ItemKind> = new Set<CollectionKind>([
  "album",
  "artist",
  "playlist",
  "genre",
]);

/** Whether [kind]'s items hold songs (an album, artist, playlist or genre). */
export const isCollectionKind = (kind: ItemKind): kind is CollectionKind => COLLECTIONS.has(kind);

/** A playable recording missing tags or sound. */
const fixableSong = (song: ActionItem): boolean =>
  song.missing !== true &&
  song.unsearched !== true &&
  (song.needsSound === true || (song.fixable === true && song.streamed !== true));

/** Whether a collection's [songs] give Fix Songs something to do: one Library file missing something. */
export const collectionFixable = (songs: readonly ActionItem[]): boolean => songs.some(fixableSong);

/**
 * Whether a menu starts a Magic Queue from its item: one Library song with a
 * file here, album, artist or playlist (the seeds a Magic Queue grows from
 * the Library); not a genre, nor the selection bar. The playing song's card
 * offers it for a streamed song too, which grows from its radio, so only with
 * YT Music on (story 37a), as `ytSongActions` does. An unsearched entry has no
 * video to grow from.
 */
const offersMagicQueue = <A extends LibraryArtistRef>({
  kind,
  items,
  surface = "menu",
  ytMusic,
  playing,
  ownMagicQueue,
}: ActionSubject<A>): boolean => {
  const [only] = items;
  if (ytMusic === false) return false;
  if (surface !== "menu" || items.length !== 1 || only === undefined) return false;
  if (kind === "track") {
    if (ownMagicQueue === true) return true;
    if (only.streamed === true)
      return playing === true && ytMusic === true && only.unsearched !== true;
    return only.missing !== true;
  }
  return kind === "album" || kind === "artist" || kind === "playlist";
};

/**
 * The playlist's image entries, which tapping its cover offers (not the menu): Change Image, and
 * Adjust Image and Remove Image once it has an image of its own.
 */
export const playlistCoverActions = (
  hasImage: boolean,
): ("changeImage" | "adjustImage" | "removeImage")[] =>
  hasImage ? ["changeImage", "adjustImage", "removeImage"] : ["changeImage"];

/**
 * Whether [subject]'s collections offer Fix Songs: online lookups are on and a song needs sound,
 * their songs aren't read yet (its slot waits for them), or one of them is a file to fix.
 */
const collectionOffersFixSongs = <A extends LibraryArtistRef>({
  kind,
  items,
  onlineLookups,
  missingSound,
}: ActionSubject<A>): boolean =>
  isCollectionKind(kind) &&
  onlineLookups === true &&
  (missingSound === true ||
    items.some((item) => item.songsUnread === true || collectionFixable(item.songs ?? [])));

/** A Library album's menu entry as an item action: none is a streamed album's download. */
const libraryAlbumEntry = <A extends LibraryArtistRef>(
  entry: AlbumMenuEntry<ArtistLink>,
): ItemActionEntry<A>[] => {
  if (entry.action === "goToArtist") return [{ action: "goToArtist", artists: entry.artists }];
  const { action } = entry;
  return action === "downloadAlbum" || action === "cancelAlbumDownload" ? [] : [{ action }];
};

/** The entries to offer on [subject]'s items, in order. */
export const itemActions = <A extends LibraryArtistRef = LibraryArtistRef>(
  subject: ActionSubject<A>,
): ItemActionEntry<A>[] => {
  const { kind, items, here } = subject;
  const removePlays =
    subject.plays === true && subject.surface === "selection"
      ? [{ action: "removeFromHistory" } as const]
      : [];
  if (items.length === 0) return removePlays;
  const surface = subject.surface ?? "menu";
  // One album's menu is the one every album has, whatever its source (`albumMenu`).
  const [one] = items;
  if (kind === "album" && surface === "menu" && items.length === 1 && one !== undefined)
    return albumMenu({
      source: {
        kind: "library",
        missingSongs: one.missingSongs ?? [],
        fixSongs: collectionOffersFixSongs(subject),
      },
      downloads: one.downloads,
      allDownloaded: one.allDownloaded,
      artists: artistLink(one.artistIds ?? [], here),
      ytMusic: subject.ytMusic !== false,
      selectable: subject.selectable,
    }).flatMap((entry) => libraryAlbumEntry<A>(entry));
  // One artist's menu is the one every artist has, whatever its source (`artistMenu`).
  if (kind === "artist" && surface === "menu" && items.length === 1 && one !== undefined)
    return artistMenu({
      source: { kind: "library", fixSongs: collectionOffersFixSongs(subject) },
      followed: one.followed === true,
      ytMusic: subject.ytMusic !== false,
      selectable: subject.selectable,
    });
  // One playlist's menu is the one every playlist has, owned here (`playlistMenu`).
  if (kind === "playlist" && surface === "menu" && items.length === 1 && one !== undefined)
    return playlistMenu({
      source: {
        kind: "owned",
        collaboration: one.collaboration,
        fixSongs: collectionOffersFixSongs(subject),
        pinned: one.pinned,
      },
      ytMusic: subject.ytMusic !== false,
      selectable: subject.selectable,
    }).flatMap(({ action }): ItemActionEntry<A>[] =>
      // An owned playlist's download entries are its menu's reserved slot's (`downloadSlot`).
      action === "downloadPlaylist" ||
      action === "cancelPlaylistDownload" ||
      action === "removeDownloads"
        ? []
        : [{ action }],
    );
  const playingMenu =
    subject.playing === true && surface === "menu" && kind === "track" && items.length === 1;
  // Missing songs have no file: they don't play, and there's none to delete or write to.
  const missing = items.filter((item) => item.missing === true).length;
  // Streamed songs have no file either: starring one downloads it, and there's none to delete.
  const streamed = items.filter((item) => item.streamed === true).length;
  const files = items.length - missing - streamed;
  const [only] = items;
  // A missing song's menu leads with its download, as a YT Music song's offers it.
  const download =
    surface === "menu" && kind === "track" && items.length === 1 && only?.missing === true
      ? ytDownloadActions(only.download ?? null, { inLibrary: false })
      : [];
  const entries: ItemActionEntry<A>[] = [
    ...download.map((action) => ({ action })),
    // Songs checked in Up Next are mostly checked to take them out of it.
    ...(surface === "selection" && kind === "track" && items.every((item) => item.upNext === true)
      ? [{ action: "removeFromQueue" } as const]
      : []),
    ...removePlays,
    // The playing song's card offers Party Requests where the queue entries were (ideas round 3,
    // #48), and opens Now Playing's Related view, which shows the playing song's related songs.
    ...(subject.playing === true && surface === "menu" && kind === "track" && items.length === 1
      ? [
          { action: "partyRequests" } as const,
          ...(subject.ytMusic === true ? [{ action: "related" } as const] : []),
        ]
      : []),
    ...(missing < items.length && subject.playing !== true
      ? [{ action: "playNext" } as const, { action: "addToQueue" } as const]
      : []),
    ...(offersMagicQueue(subject) ? [{ action: "magicQueue" } as const] : []),
    { action: "addToPlaylist" },
  ];
  // Kinds checked together (Home's songs, albums, artists and playlists; an artist page's albums
  // and songs) share only the queue and playlist entries, whatever else their items have in common.
  if (kind === "mixed") return entries;
  // Albums' missing songs download as Settings' Download All does them, only theirs.
  if (kind === "album")
    entries.push(
      ...missingSongsDownloadActions(items.flatMap((item) => item.missingSongs ?? [])).map(
        (action) => ({ action: ALBUM_DOWNLOAD_ACTIONS[action] }),
      ),
    );
  if (kind === "track") {
    // An unsearched entry has no video yet: nothing to star or dislike it by. One that is a
    // favorite already (Favorites' rows) can still be unstarred.
    const unsearched = items.some((item) => item.unsearched === true);
    const starred = items.every((item) => item.favorite);
    if (!playingMenu && (!unsearched || starred))
      entries.push({ action: starred ? ("unfavorite" as const) : ("favorite" as const) });
    if (!unsearched)
      entries.push({ action: items.every((item) => item.disliked) ? "removeDislike" : "dislike" });
    if (items.every((item) => item.inPlaylist)) entries.push({ action: "removeFromPlaylist" });
    if (items.every((item) => item.takesOut === true)) entries.push({ action: "takeOut" });
  }
  // In selection, Download fetches the checked songs that aren't the Library's files yet.
  if (surface === "selection" && kind === "track" && items.some(needsDownload))
    entries.push({ action: "download" });
  const albumId = shared(items.map((item) => item.albumId));
  if (albumId !== undefined && !isDetailPath(here, "album", albumId))
    entries.push({ action: "goToAlbum", albumId });
  const ytAlbum = menuYtAlbum(subject);
  if (ytAlbum !== undefined) entries.push({ action: "goToAlbum", album: ytAlbum });
  if (streamed > 0) {
    const goToArtist = streamedGoToArtist(items, subject);
    if (goToArtist !== undefined) entries.push(goToArtist);
  } else {
    const artists = artistLink(sharedArtists(items), here);
    if (artists !== undefined) entries.push({ action: "goToArtist", artists });
  }
  // One checked playlist renames from the bar; its menu is `playlistMenu`'s, above.
  if (kind === "playlist" && items.length === 1) entries.push({ action: "renamePlaylist" });
  // Looks up online what the songs lack and writes it into their files; it
  // works on the checked songs missing something, so one of them is enough.
  const fixable =
    kind === "track" &&
    subject.onlineLookups === true &&
    (subject.missingSound ||
      items.some((item) => item.needsSound && fixableSong(item)) ||
      (files === items.length && items.some(fixableSong)));
  const oneSongMenu = surface === "menu" && kind === "track" && items.length === 1;
  if (fixable && !oneSongMenu)
    entries.push({ action: items.length === 1 ? "fixSong" : "fixSongs" });
  // Collections can also prepare saved streams without touching their tags.
  if (collectionOffersFixSongs(subject)) entries.push({ action: "fixSongs" });
  // Another member leaves where the owner deletes; the bar deletes only playlists the account owns.
  if (kind === "playlist" && items.length === 1 && only?.collaboration === "member")
    entries.push({ action: "leavePlaylist" });
  else if (kind === "playlist" && !items.some((item) => item.collaboration === "member"))
    entries.push({ action: items.length === 1 ? "deletePlaylist" : "deletePlaylists" });
  // One song's menu edits it (Fix Song, and Release Date, where the owner types the date the song
  // first came out) and shares it as a card (the song share sheet), whatever kind of song it is.
  if (oneSongMenu) entries.push(songEdits(fixable), { action: "share" });
  if (surface === "menu" && subject.selectable === true) entries.push({ action: "select" });
  // Last, and destructive (after asking): deletes the songs' files from the
  // phone, or takes missing songs out of the Library.
  if (kind === "track" && files === items.length) entries.push({ action: "delete" });
  if (kind === "track" && missing === items.length) entries.push({ action: "removeFromLibrary" });
  return entries;
};

/**
 * A key two one-song menus share only when `itemActions` plans the same entries for both, in
 * the same order: a list of thousands of songs plans each key once and every row with it shares
 * that plan (#2252). It names what the plan turns on, not the song: an album or artists count
 * only as whether Go to leads anywhere from [ActionSubject.here]. Null for any other subject (a
 * selection, several items, another kind), which is planned on its own.
 */
export const songMenuKey = <A extends LibraryArtistRef>(
  subject: ActionSubject<A>,
): string | null => {
  const { kind, items, here } = subject;
  const [only] = items;
  const surface = subject.surface ?? "menu";
  if (kind !== "track" || items.length !== 1 || only === undefined || surface !== "menu")
    return null;
  const streamed = only.streamed === true;
  const goToArtist = streamed
    ? streamedGoToArtist(items, subject) !== undefined
    : artistLink(sharedArtists(items), here) !== undefined;
  return [
    subject.ytMusic === undefined ? "u" : +subject.ytMusic,
    +(subject.selectable === true),
    +(subject.onlineLookups === true),
    +(subject.missingSound === true),
    +(subject.playing === true),
    +(subject.ownMagicQueue === true),
    +!!only.favorite,
    +!!only.disliked,
    +!!only.inPlaylist,
    +(only.takesOut === true),
    +(only.upNext === true),
    only.missing === true
      ? `m${ytDownloadActions(only.download ?? null, { inLibrary: false }).join("+")}`
      : "f",
    +streamed,
    +(only.unsearched === true),
    +fixableSong(only),
    +(only.albumId !== undefined && !isDetailPath(here, "album", only.albumId)),
    +(menuYtAlbum(subject) !== undefined),
    +goToArtist,
  ].join("");
};

/** What one batched read found lacking sound among a list's songs (#2252). */
export interface MenuSoundGaps {
  /** Library songs, by id. */
  readonly ids: ReadonlySet<number>;
  /** YT Music songs, by video. */
  readonly videos: ReadonlySet<string>;
}

/** A song as its menu looks up its sound: a Library song, a streamed one, or an unsearched entry. */
export type MenuSoundSong =
  | { readonly kind: "library"; readonly id: number }
  | { readonly kind: "stream"; readonly videoId: string }
  | { readonly kind: "unsearched" };

/**
 * Whether [song]'s menu opens with its sound missing (`ActionSubject.missingSound`, which offers
 * Fix Song), as its React menu reads it as it opens: only with Settings' [onlineLookups] on, and
 * never for an unsearched entry. A native list reads [gaps] once for all its songs, so its menus
 * are planned with the fact and no hold reads it (#2252).
 */
export const menuMissingSound = (
  song: MenuSoundSong,
  gaps: MenuSoundGaps,
  onlineLookups: boolean,
): boolean =>
  onlineLookups &&
  (song.kind === "library"
    ? gaps.ids.has(song.id)
    : song.kind === "stream" && gaps.videos.has(song.videoId));

/** One entry of a YT Music song's menu; Go to entries carry where they lead. */
export type YtSongActionEntry<A> =
  | SongEditEntry
  | {
      readonly action:
        | "playNext"
        | "addToQueue"
        | "magicQueue"
        | "addToPlaylist"
        | "favorite"
        | "unfavorite"
        | "dislike"
        | "removeDislike"
        | "removeFromPlaylist"
        | "share"
        | "select"
        | "partyRequests"
        | "related";
    }
  /** The song's YT Music album page, by its browse id (`MPREb_…`). */
  | { readonly action: "goToAlbum"; readonly album: string }
  | {
      readonly action: "goToArtist";
      readonly artists: Exclude<StreamedArtistLink<A>, { readonly kind: "here" }>;
    };

/** What a YT Music song's menu needs to know besides where its artists lead. */
export interface YtSongActionOptions {
  readonly missingSound?: boolean;
  /** Shown in a playlist, which it can be removed from. */
  readonly inPlaylist?: boolean | undefined;
  /**
   * Whether the song is starred (a pending favorite, or the Library's song
   * it is by now): it offers Remove from Favorites, else Favorite, which
   * downloads it. Absent, it offers neither.
   */
  readonly favorite?: boolean | undefined;
  /**
   * Whether the song is disliked (by its video, or as the Library's song it
   * is by now): it offers Remove dislike, else Dislike. Absent, it offers
   * neither.
   */
  readonly disliked?: boolean | undefined;
  /** The browse id (`MPREb_…`) of the song's YT Music album, when it has one. */
  readonly album?: string | null | undefined;
  /** The browse id of the YT Music album page you're on, so Go to Album doesn't lead to it. */
  readonly ytAlbumHere?: string | null | undefined;
  /**
   * Whether YT Music is on in Settings: an album page asks YouTube and a
   * Magic Queue grows from the song's radio, so off, there's no Go to Album
   * nor Magic Queue.
   */
  readonly ytMusic?: boolean | undefined;
  /** The menu was opened from a list that can select: it offers Select. */
  readonly selectable?: boolean | undefined;
  /**
   * The song is the one playing (its card): Party Requests instead of Play Next
   * and Add to Queue, then Related with YT Music on.
   */
  readonly playing?: boolean | undefined;
  /** Desktop keeps Favorite in its playing menu; the phone leaves it to Now Playing's star. */
  readonly surface?: "phone" | "desktop" | undefined;
}

/**
 * The entries a YT Music song's long-press menu offers: it can join the
 * queue and playlists beside the Library's songs; it can be starred as a
 * Library song is ([favorite]), the star downloading it; shown in a playlist
 * ([inPlaylist]), it can leave it too; it can be disliked ([disliked]), which
 * keeps it out of what Wave picks on its own; with YT Music on, Go to Album opens
 * its YT Music [album] page (none on that page, or for a song without an
 * album); and, given where its [artists] link leads (Core's
 * `streamedArtistLink`), Go to Artist opens them integrated (none when its
 * only artist is the page you're on); Song Details, with Release Date, where the
 * owner types when it first came out, and Fix Song; Share; last, Select,
 * opened from a list that can select ([selectable]). Playing ([playing]), it's the song already on,
 * so it has no Play Next or Add to Queue, and Party Requests leads instead, then, with
 * YT Music on, Related, which opens Now Playing's Related view. With YT Music on, it starts a
 * Magic Queue from its radio, as a Library song's menu does. The Library's
 * Delete requires a file. Fix Song can prepare a stream's missing sound.
 */
export const ytSongActions = <A>(
  artists?: StreamedArtistLink<A>,
  {
    inPlaylist = false,
    favorite,
    disliked,
    album,
    ytAlbumHere,
    ytMusic = false,
    selectable = false,
    playing = false,
    surface = "phone",
    missingSound = false,
  }: YtSongActionOptions = {},
): YtSongActionEntry<A>[] => {
  const playingCard = playing && surface === "phone";
  const albumLink = ytAlbumLink(album, ytAlbumHere, ytMusic);
  return [
    ...(playing
      ? [{ action: "partyRequests" } as const, ...(ytMusic ? [{ action: "related" } as const] : [])]
      : [{ action: "playNext" } as const, { action: "addToQueue" } as const]),
    ...(ytMusic ? [{ action: "magicQueue" } as const] : []),
    { action: "addToPlaylist" },
    ...(playingCard || favorite === undefined
      ? []
      : [{ action: favorite ? "unfavorite" : "favorite" } as const]),
    ...(disliked === undefined
      ? []
      : [{ action: disliked ? "removeDislike" : "dislike" } as const]),
    ...(inPlaylist ? [{ action: "removeFromPlaylist" } as const] : []),
    ...(albumLink === undefined ? [] : [{ action: "goToAlbum", album: albumLink } as const]),
    ...(artists === undefined || artists.kind === "here"
      ? []
      : [{ action: "goToArtist", artists } as const]),
    songEdits(missingSound),
    { action: "share" },
    ...(selectable ? [{ action: "select" } as const] : []),
  ];
};

/** A YT Music song menu's entry: one of its song entries, or where its download stands. */
export type YtSongMenuEntry<A> = YtSongActionEntry<A> | { readonly action: YtDownloadAction };

/**
 * Every entry a YT Music song's long-press menu offers, worked out once as it opens: its song
 * entries (`ytSongActions`), then its download's (`ytDownloadActions`, given its download's
 * [download] status and whether the Library has it, [inLibrary]).
 */
export const ytSongMenu = <A>(
  artists: StreamedArtistLink<A> | undefined,
  options: YtSongActionOptions,
  download: YtDownloadStatus | null,
  inLibrary: boolean,
): YtSongMenuEntry<A>[] => [
  ...ytSongActions(artists, options),
  ...ytDownloadActions(download, { inLibrary }).map((action) => ({ action })),
];

/**
 * A key two YT Music songs' menus share only when `ytSongMenu` plans the same entries for both,
 * in the same order (#2252): what the plan turns on, not the song (an album only as whether Go
 * to Album shows, its artists only as whether Go to Artist does).
 */
export const ytSongMenuKey = <A>(
  artists: StreamedArtistLink<A> | undefined,
  {
    inPlaylist = false,
    favorite,
    disliked,
    album,
    ytAlbumHere,
    ytMusic = false,
    selectable = false,
    playing = false,
    surface = "phone",
    missingSound = false,
  }: YtSongActionOptions,
  download: YtDownloadStatus | null,
  inLibrary: boolean,
): string =>
  [
    +(artists !== undefined && artists.kind !== "here"),
    +inPlaylist,
    favorite === undefined ? "u" : +favorite,
    disliked === undefined ? "u" : +disliked,
    +(ytAlbumLink(album, ytAlbumHere, ytMusic) !== undefined),
    +ytMusic,
    +selectable,
    +playing,
    surface === "phone" ? "p" : "d",
    +missingSound,
    ytDownloadActions(download, { inLibrary }).join("+"),
  ].join("");

/**
 * What items are mostly selected for, Delete and Remove from Library
 * (songs), and Download Missing Songs (albums): always a button of their own
 * on the bar, never behind More.
 */
const KEPT_ON_BAR: ReadonlySet<ItemAction> = new Set<ItemAction>([
  "playNext",
  "addToQueue",
  "addToPlaylist",
  "favorite",
  "unfavorite",
  "removeFromPlaylist",
  "removeFromQueue",
  "removeFromHistory",
  "delete",
  "removeFromLibrary",
  "downloadMissingSongs",
]);

/**
 * A bar button's caption for [action] in [language]: a shorter one for labels
 * too long for a bar button (whose accessibility label stays the full one),
 * else its menu label.
 */
export const actionBarLabel = (action: ItemAction, language: AppLanguage = "en"): string => {
  const { barLabels, labels } = catalogueOf(language).itemActions;
  return (barLabels as { readonly [A in ItemAction]?: string })[action] ?? labels[action];
};

/** The caption for [action] on a bar with no room for `actionBarLabel`'s (`fitActionBar`). */
export const actionBarShortLabel = (action: ItemAction, language: AppLanguage = "en"): string => {
  const { barShortLabels } = catalogueOf(language).itemActions;
  return (
    (barShortLabels as { readonly [A in ItemAction]?: string })[action] ??
    actionBarLabel(action, language)
  );
};

/**
 * Fits entries into a bar of [slots] buttons: all of them when they fit,
 * otherwise a More button (the last slot) holding the rest. The primary
 * actions (queue, add to a playlist, favorite, remove from the playlist) and
 * Delete always keep a button, the bar growing past [slots] if they need it
 * (a playlist's songs: six, and More); other entries fill what's left before
 * More, in order.
 */
export const splitActionBar = <T extends { readonly action: ItemAction }>(
  entries: readonly T[],
  slots: number,
): { readonly bar: T[]; readonly more: T[] } => {
  if (entries.length <= slots) return { bar: [...entries], more: [] };
  const kept = entries.filter((entry) => KEPT_ON_BAR.has(entry.action)).length;
  let spare = Math.max(0, slots - 1 - kept);
  const bar: T[] = [];
  const more: T[] = [];
  for (const entry of entries) {
    if (KEPT_ON_BAR.has(entry.action)) bar.push(entry);
    else if (spare > 0) {
      bar.push(entry);
      spare -= 1;
    } else more.push(entry);
  }
  return { bar, more };
};
