/**
 * Other orbits' songs as menus and selection see them (spec #1965): each is
 * the song a tap would play (`orbitQueueSeeds`), the Library's song of the
 * same recording, else the YouTube Music song by its video, else the song as
 * an unsearched entry, which YouTube Music is searched for only on a choice
 * that needs its video.
 */
import { orbitQueueSeeds, type MagicTasteAccount } from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { pressedElement, runPressedAt } from "@/motion/pressedRect";
import { followUp } from "@/overlay/overlay";
import { openYtSongActions } from "@/ytmusic/YtSongActions";

import { openTrackActions, openUnsearchedActions } from "./ActionsMenu";
import { trackItem, ytTrackItem, type MixedItem } from "./mixedItems";
import { orbitLibraryId, readOrbitLibrary } from "./orbitLibrary";

/** An orbit song as a Home tile: a song item. */
export type OrbitTile = Extract<MixedItem, { readonly kind: "track" }>;

/** An orbit's songs as tiles, by place; null for a Library song that couldn't be read. */
export type OrbitTiles = readonly (OrbitTile | null)[];

/** Reads [owner]'s orbit songs as tiles: this phone's songs of the summary, then their rows. */
const orbitTiles = (owner: MagicTasteAccount) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    yield* readOrbitLibrary(owner);
    const { seeds } = orbitQueueSeeds(owner.summary, "all", {
      playableId: orbitLibraryId(owner),
      ytMusic: true,
    });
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

/** [owner]'s orbit songs as tiles; null when they couldn't be read. */
export const readOrbitTiles = (owner: MagicTasteAccount): Promise<OrbitTiles | null> =>
  appRuntime.runPromise(orbitTiles(owner)).catch(() => null);

/**
 * Opens [tile]'s song menu, whose Magic Queue runs [magicQueue] (the orbit's, as a tap starts
 * it), offering Select when [onSelect] is given.
 */
const openTileActions = (
  tile: OrbitTile,
  options: { readonly magicQueue: () => void; readonly onSelect: (() => void) | undefined },
): void => {
  const { item } = tile;
  if ("song" in item) openTrackActions(item.song, options);
  else if ("ytSong" in item) openYtSongActions(item.ytSong, options);
  else openUnsearchedActions(item.unsearched, options);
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
): void => {
  const pressed = pressedElement();
  void followUp(() =>
    readOrbitTiles(owner).then((tiles) => {
      const tile = tiles?.[index];
      if (tiles === null || tile == null) return;
      if (pressed?.menuAllowed?.() === false) return;
      runPressedAt(
        pressed?.rect,
        () =>
          openTileActions(tile, {
            magicQueue,
            onSelect: select === undefined ? undefined : () => select(tiles, tile),
          }),
        {
          key: pressed?.key ?? 0,
          onChrome: pressed?.onChrome ?? false,
          radius: pressed?.radius,
          ...(pressed?.menuAllowed ? { menuAllowed: pressed.menuAllowed } : {}),
        },
      );
    }),
  );
};
