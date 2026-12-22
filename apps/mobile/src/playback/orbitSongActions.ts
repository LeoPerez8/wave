/**
 * Other orbits' songs as menus and selection see them (spec #1965): each is
 * the song a tap would play (`orbitQueueSeeds`), the Library's song of the
 * same recording, else the YouTube Music song by its video, else the song as
 * an unsearched entry, which YouTube Music is searched for only on a choice
 * that needs its video. A Listening now line's song (#2134) is found the same
 * way, and a tap on it plays it alone.
 */
import {
  orbitQueueSeeds,
  orbitSongSeed,
  type MagicTasteAccount,
  type OrbitQueueSeed,
  type OrbitSong,
  type QueueContext,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedElement, runPressedAt } from "@/motion/pressedRect";
import { followUp } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { openYtSongActions } from "@/ytmusic/YtSongActions";

import { playPlaylist } from "./actions";
import { openTrackActions, openUnsearchedActions } from "./ActionsMenu";
import { trackEntry, trackItem, ytTrackItem, type MixedItem } from "./mixedItems";
import { orbitLibraryId, readOrbitLibrary } from "./orbitLibrary";

/** An orbit song as a Home tile: a song item. */
export type OrbitTile = Extract<MixedItem, { readonly kind: "track" }>;

/** An orbit's songs as tiles, by place; null for a Library song that couldn't be read. */
export type OrbitTiles = readonly (OrbitTile | null)[];

/** [seeds] as tiles, reading the Library's rows; null for a Library song that couldn't be read. */
const seedTiles = (seeds: readonly OrbitQueueSeed[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const ids = seeds.flatMap((seed) => (seed.from === "library" ? [Number(seed.trackId)] : []));
    const rows = ids.length === 0 ? [] : yield* store.songsByIds(ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return seeds.map((seed): OrbitTile | null => {
      if (seed.from === "library") {
        const row = byId.get(Number(seed.trackId));
        return row === undefined ? null : (trackItem(row) as OrbitTile);
      }
      if (seed.from === "stream") return ytTrackItem({ ...seed.song, albumId: null }) as OrbitTile;
      return { kind: "track", item: { unsearched: seed.song } };
    });
  });

/** Reads [owner]'s orbit songs as tiles: this phone's songs of the summary, then their rows. */
const orbitTiles = (owner: MagicTasteAccount) =>
  Effect.gen(function* () {
    yield* readOrbitLibrary(owner);
    const { seeds } = orbitQueueSeeds(owner.summary, "all", {
      playableId: orbitLibraryId(owner),
      ytMusic: true,
    });
    return yield* seedTiles(seeds);
  });

/**
 * [song] alone as a tile, found as an orbit song is (Core's `orbitSongSeed`): the Library's song
 * of its recording (with [playable], only one with a file), else streamed by its video, else
 * searched for.
 */
const songTile = (song: OrbitSong, playable: boolean) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const tracks = yield* store.recordingTracks([song.recordingKey]);
    const seed = orbitSongSeed(song, (key) => {
      const track = tracks.get(key);
      return track === undefined || (playable && !track.playable) ? undefined : track.id;
    });
    const [tile] = yield* seedTiles([seed]);
    return tile ?? null;
  });

/** [song] alone as a tile ([playable]: see `songTile`); null when it couldn't be read. */
const readSongTile = (song: OrbitSong, playable: boolean): Promise<OrbitTile | null> =>
  appRuntime.runPromise(songTile(song, playable)).catch(() => null);

/** [owner]'s orbit songs as tiles; null when they couldn't be read. */
export const readOrbitTiles = (owner: MagicTasteAccount): Promise<OrbitTiles | null> =>
  appRuntime.runPromise(orbitTiles(owner)).catch(() => null);

/**
 * Opens [tile]'s song menu; its Magic Queue runs [magicQueue] when given (the orbit's, as a tap
 * starts it), and it offers Select when [onSelect] is given.
 */
const openTileActions = (
  tile: OrbitTile,
  options: {
    readonly magicQueue?: (() => void) | undefined;
    readonly onSelect?: (() => void) | undefined;
  },
): void => {
  const { item } = tile;
  if ("song" in item) openTrackActions(item.song, options);
  else if ("ytSong" in item) openYtSongActions(item.ytSong, options);
  else openUnsearchedActions(item.unsearched, options);
};

/**
 * Opens what [read] gives to open (a song's menu), once it's read, next to the pressed element;
 * nothing when it gives null or the press no longer allows a menu.
 */
const openPressedMenu = (read: () => Promise<(() => void) | null>): void => {
  const pressed = pressedElement();
  void followUp(() =>
    read().then((open) => {
      if (open === null) return;
      if (pressed?.menuAllowed?.() === false) return;
      runPressedAt(pressed?.rect, open, {
        key: pressed?.key ?? 0,
        onChrome: pressed?.onChrome ?? false,
        radius: pressed?.radius,
        ...(pressed?.menuAllowed ? { menuAllowed: pressed.menuAllowed } : {}),
        nothingOpened: pressed?.nothingOpened,
      });
    }),
  );
};

/**
 * Opens the long-press menu of [owner]'s orbit song at [index], once its
 * songs are read, next to the pressed song. Its Magic Queue runs
 * [magicQueue], the queue that follows [owner]'s taste, as a tap does. With
 * [select], the menu offers Select, which hands it the songs read and the
 * one pressed.
 */
export const openOrbitSongActions = (
  owner: MagicTasteAccount,
  index: number,
  magicQueue: () => void,
  select?: (tiles: OrbitTiles, tile: OrbitTile) => void,
): void =>
  openPressedMenu(() =>
    readOrbitTiles(owner).then((tiles) => {
      const tile = tiles?.[index];
      if (tiles === null || tile == null) return null;
      return () =>
        openTileActions(tile, {
          magicQueue,
          onSelect: select === undefined ? undefined : () => select(tiles, tile),
        });
    }),
  );

/**
 * Opens [song]'s ordinary menu (a Listening now line's, #2134), once it's found as an orbit song
 * is, next to the pressed line.
 */
export const openOrbitSongMenu = (song: OrbitSong): void =>
  openPressedMenu(() =>
    readSongTile(song, false).then((tile) =>
      tile === null ? null : () => openTileActions(tile, {}),
    ),
  );

/** A song played alone from a Listening now line. */
const LISTENING_CONTEXT: QueueContext = { kind: "listeningNow", id: null };

/**
 * Plays [song] alone (a tap on a Listening now line, #2134), found as an orbit song is: the
 * Library's file of its recording, else streamed by its video, else searched for on YouTube
 * Music. It plays as a tapped song elsewhere does (`playPlaylist`): a toast says why when it
 * can't (YouTube Music off, or the song not found).
 */
export const playOrbitSong = async (song: OrbitSong): Promise<void> => {
  const tile = await readSongTile(song, true);
  const notice =
    tile === null
      ? currentLocalisation().strings.playbackText.couldntPlayTheSong
      : await playPlaylist([trackEntry(tile.item)], 0, LISTENING_CONTEXT);
  if (notice !== null) void showToast(notice);
};
