/**
 * What DJ remembers (docs/spec.md, DJ): the last selection and Adjust
 * choices a queue was started with, kept on the phone under one setting so
 * DJ reopens with them.
 */
import {
  DJ_MAX_SELECTED,
  djAlbumTile,
  djArtistTile,
  djLibraryArtistTilesSteps,
  djGenreTile,
  djOpened,
  type DjAlbum,
  type DjState,
  type DjTile,
  type DjTileKey,
} from "./dj.ts";
import { finishSteps } from "./buildSteps.ts";
import type { GenreMixDjCandidate, GenreMixLibrary } from "./genreMixes.ts";
import {
  DEFAULT_DJ_SETTINGS,
  parseDjSettings,
  storedDjSettingsRecord,
  type DjSettings,
} from "./djSettings.ts";
import { isRecord, readStoredRecord } from "./storedJson.ts";
import type { TasteProfile } from "./tasteProfile.ts";

/** Where DJ's last selection and Adjust choices are kept, on this device only (not synced). */
export const DJ_REMEMBERED_SETTING = "dj.remembered";

/** The DJ a queue was last started with. */
export interface DjRemembered {
  /** The selected tiles, in the order they were selected. */
  readonly tiles: readonly DjTile[];
  readonly settings: DjSettings;
}

/**
 * [tile] as it's kept: its kind and what that kind needs to be drawn again.
 * An album keeps its album artist, its YT Music page and its cover too.
 */
const storedTile = (tile: DjTile): Readonly<Record<string, unknown>> =>
  tile.kind === "album"
    ? {
        kind: tile.kind,
        name: tile.name,
        artist: tile.artist,
        browseId: tile.browseId,
        cover: tile.cover,
      }
    : { kind: tile.kind, name: tile.name };

const sameSettings = (a: DjSettings, b: DjSettings): boolean =>
  a.variety === b.variety &&
  a.newMusic === b.newMusic &&
  a.faithfulness === b.faithfulness &&
  a.popularity === b.popularity &&
  a.mood.length === b.mood.length &&
  a.mood.every((mood, at) => mood === b.mood[at]);

/** What to keep for [remembered]: null (nothing) with no selection and the default choices. */
export const storedDjRemembered = ({ tiles, settings }: DjRemembered): string | null =>
  tiles.length === 0 && sameSettings(settings, DEFAULT_DJ_SETTINGS)
    ? null
    : JSON.stringify({
        version: 1,
        tiles: tiles.map(storedTile),
        settings: storedDjSettingsRecord(settings),
      });

/** How each kind of tile is read back from what `storedTile` kept; null for one that can't be drawn. */
const TILE_READERS: { readonly [K in DjTile["kind"]]: (kept: StoredTile) => DjTile | null } = {
  // The Library's artist is found again as DJ reopens (`djReopened`): an id kept here could go stale.
  artist: ({ name }) => (typeof name === "string" ? djArtistTile(name) : null),
  // A family keeps its Genre mixes name; its current artist seeds are rebuilt when DJ opens.
  genre: ({ name }) => (typeof name === "string" ? djGenreTile(name) : null),
  // The Library's album is found again too: only what YT Music knows it by is kept.
  album: ({ name, artist, browseId, cover }) =>
    typeof name === "string" && typeof artist === "string"
      ? djAlbumTile({
          title: name,
          artist,
          browseId: typeof browseId === "string" ? browseId : null,
          cover: typeof cover === "string" ? cover : null,
        })
      : null,
};

type StoredTile = Readonly<Record<string, unknown>>;

/** A kept tile, by its kind; null for a kind this Wave doesn't know or a tile it can't draw. */
const readTile = (kept: unknown): DjTile | null => {
  if (!isRecord(kept) || typeof kept["kind"] !== "string") return null;
  if (!Object.hasOwn(TILE_READERS, kept["kind"])) return null;
  return TILE_READERS[kept["kind"] as DjTile["kind"]](kept);
};

/**
 * DJ's last selection and Adjust choices as kept on the phone ([stored],
 * null for none). Nothing stored, or a value that can't be read, is no
 * selection and the default choices. A tile that can't be drawn, of a kind
 * this Wave doesn't know or kept twice is left out, as is any past
 * `DJ_MAX_SELECTED`; a choice that isn't one reads as its default.
 */
export const readDjRemembered = (stored: string | null): DjRemembered => {
  const { tiles, settings } = readStoredRecord(stored);
  const read = new Map<DjTileKey, DjTile>();
  for (const kept of Array.isArray(tiles) ? tiles : []) {
    if (read.size >= DJ_MAX_SELECTED) break;
    const tile = readTile(kept);
    if (tile !== null && !read.has(tile.key)) read.set(tile.key, tile);
  }
  return { tiles: [...read.values()], settings: parseDjSettings(settings) };
};

/**
 * DJ as it reopens: the fresh [grid] with the [remembered] tiles selected,
 * in the order they were selected. A remembered tile the fresh grid wouldn't
 * show is in it anyway, ahead of the grid's own tiles, so the selection is
 * the first thing seen; it shows the Library's artist when [artists] (the
 * Library's) has them, and an album as [albums] know it (the ones the grid
 * may show and the Library's compilations, which it never shows), the first of two alike. A tile remembered twice is selected once, and no more
 * are selected than a DJ seed holds. Nothing remembered is the grid as it
 * opens (`djOpened`).
 */
export const djReopened = (sources: DjReopenedSources): DjState =>
  finishSteps(djReopenedSteps(sources));

/** What `djReopened` reopens DJ from. */
export interface DjReopenedSources {
  readonly grid: readonly DjTile[];
  readonly remembered: readonly DjTile[];
  readonly artists?: readonly { readonly id: number; readonly name: string }[];
  readonly albums?: readonly DjAlbum[];
  /** Current Genre mixes inputs, used to restore only families that still have seed artists. */
  readonly genreLibrary?: GenreMixLibrary | null;
  /** Genre mixes' families worked out once (`genreMixDjCandidates`), used in place of [genreLibrary]. */
  readonly genreCandidates?: readonly GenreMixDjCandidate[] | null;
  readonly taste?: TasteProfile | null;
}

/** `djReopened` in steps, for the app's background slices (#1437). */
export function* djReopenedSteps({
  grid,
  remembered,
  artists = [],
}: DjReopenedSources): Generator<void, DjState> {
  const artistGrid = grid.filter(
    (tile): tile is Extract<DjTile, { kind: "artist" }> => tile.kind === "artist",
  );
  if (remembered.length === 0) return { ...djOpened([...artistGrid]), selected: [] };
  const fresh = new Set(artistGrid.map((tile) => tile.key));
  const library: Map<string, DjTile> = yield* djLibraryArtistTilesSteps(artists);
  const selected = new Map<DjTileKey, DjTile>();
  for (const rememberedTile of remembered) {
    if (selected.size >= DJ_MAX_SELECTED) break;
    const tile =
      rememberedTile.kind === "genre"
        ? null
        : rememberedTile.kind === "album"
          ? djArtistTile(rememberedTile.artist)
          : rememberedTile;
    if (tile === null || selected.has(tile.key)) continue;
    selected.set(tile.key, library.get(tile.key) ?? tile);
  }
  const added = [...selected.values()].filter((tile) => !fresh.has(tile.key));
  return { ...djOpened([...added, ...artistGrid]), selected: [...selected.keys()] };
}

/**
 * [state] with a cleared selection back: the [cleared] tiles selected in their order, one the grid
 * lost since ahead of its tiles. Unchanged when something is selected by now. No row opens again.
 */
export const djSelectionRestored = (state: DjState, cleared: readonly DjTile[]): DjState =>
  state.selected.length > 0 || cleared.length === 0
    ? state
    : { ...djRestoredGrid(state.tiles, cleared), rows: state.rows };

/** Reopens an already kept grid with a remembered selection, without rebuilding tiles or opening rows. */
export const djRestoredGrid = (grid: readonly DjTile[], remembered: readonly DjTile[]): DjState => {
  const artists = grid.filter(
    (tile): tile is Extract<DjTile, { kind: "artist" }> => tile.kind === "artist",
  );
  const selectedTiles = new Map<DjTileKey, Extract<DjTile, { kind: "artist" }>>();
  for (const rememberedTile of remembered) {
    if (selectedTiles.size >= DJ_MAX_SELECTED) break;
    const tile =
      rememberedTile.kind === "genre"
        ? null
        : rememberedTile.kind === "album"
          ? djArtistTile(rememberedTile.artist)
          : rememberedTile;
    if (tile !== null && !selectedTiles.has(tile.key)) selectedTiles.set(tile.key, tile);
  }
  const fresh = new Set(artists.map((tile) => tile.key));
  const added = [...selectedTiles.values()].filter((tile) => !fresh.has(tile.key));
  return { ...djOpened([...added, ...artists]), selected: [...selectedTiles.keys()] };
};
