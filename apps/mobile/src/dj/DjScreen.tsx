import Animated, {
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { MotionGlyph } from "@/motion/MotionGlyph";
import { MotionPresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap, MotionTint } from "@/motion/MotionSwap";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useListScroll } from "@/lib/useListScroll";
import {
  ARTIST_MIX_COUNT,
  djCanStart,
  djClearSelection,
  djCells,
  djGridLoadMore,
  djGridRefresh,
  djOpened,
  djOpenedTiles,
  djOpeningGrid,
  djOpeningWork,
  djPagesNeeded,
  djReduce,
  djReopened,
  djRestoredGrid,
  djSeedTiles,
  djSelectable,
  djSelected,
  djSelectionRestored,
  djSettingsChanged,
  djSettingsSummary,
  djNewToYou,
  jamTasteMembers,
  type DjArtistTile,
  type DjMode,
  type DjOpeningGrid,
  type DjSettings,
  type DjState,
  type DjTile,
  type DjTileKey,
  identityKey,
  ICON,
  MOTION_MS,
  fullRadius,
} from "@wave/core";
import IconAdjustmentsHorizontal from "@tabler/icons-react-native/IconAdjustmentsHorizontal";
import IconArrowLeft from "@tabler/icons-react-native/IconArrowLeft";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { type ReactNode, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CardDetail, CardTile, CardTitle, titleLineHeight } from "@/catalog/cards/CardParts";
import { CELL, grid, widthOf } from "@/catalog/grid";
import { SkeletonGroup } from "@/catalog/Skeletons";
import { SkeletonLine } from "@/catalog/SkeletonLine";
import { BACKDROP } from "@/chrome/chrome";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { IconButton } from "@/components/IconButton";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { Glass } from "@/glass/Glass";
import { useBuiltArtistMixes } from "@/home/discoverMixes";
import { magicQueueGrid } from "@/home/homeOpening";
import type { MixIndexes } from "@/home/mixKnown";
import { recommendationSnapshot } from "@/home/recommendationSnapshot";
import { savedYtArtist } from "@/home/ytArtistPage";
import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { freeTurn, inSlice } from "@/lib/backgroundWork";
import { router } from "@/lib/timingRouter";
import { appRuntime } from "@/library/runtime";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { addScreenBackHandler } from "@/overlay/back";
import { online } from "@/native/waveNative";
import { openNowPlaying } from "@/nowPlaying/sheet";
import { latestTasteProfile } from "@/playback/TasteProfile";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { useThemeColor } from "@/theme/useThemeColor";
import { fetchArtist } from "@/ytmusic/artistSection";
import type { ArtistRow } from "@wave/client";

import { DjAdjustScrim, DjAdjustSheet, useDjAdjustSheet } from "./DjAdjust";
import {
  gridSources,
  preparedDjOpening,
  readDjGridCandidates,
  readDjOpening,
  type DjOpeningRead,
} from "./djOpening";
import { DjGrid } from "./DjGrid";
import { DjSearch } from "./DjSearch";
import { setDjMode, useDjMode, useJamGrid } from "./djJam";
import { DjJamGrid, JamSelectionRow } from "./DjJamGrid";
import { createDjCandidateReader } from "./djCandidateRead";
import { djDone, type DjDone, type DjDoneRunner } from "./djDone";
import { djRemembered } from "./djRemembered";
import { djSelectionCleared, jamSelectionCleared } from "./djSelectionCleared";
import { startDj, startJam } from "./startDj";
import { djGridMemory } from "./djGridMemory";
import { DjSelectionRow, DjTilePicture } from "./DjSelection";
import { readDjSimilar } from "./djSimilar";
import { createScrollHold } from "@/motion/scrollHold";
import { SimilarName, SimilarPicture } from "./SimilarOut";

/** The bottom bar's height: Search and Adjust are circles this wide, Play a pill this tall. */
const BAR = CELL * 8;

/** The dot on Adjust's icon while a choice is off its default (Core's `djSettingsChanged`). */
const CHANGED_DOT = 9;

/** The height of Play's selection count badge. */
const COUNT = CELL * 3;

/** The Library's artists by id, for the tiles that show one's image. */
type LibraryArtists = ReadonlyMap<number, ArtistRow>;

/** The Library part of the recommendation snapshot, or "failed" when it couldn't be read. */
type DjLibrary = MixIndexes | "failed" | null;

/** The Library's artists while its part of the snapshot isn't read, or couldn't be. */
const NO_ARTISTS: MixIndexes["artists"] = [];

/**
 * The "Fans might also like" list of [name]'s YouTube Music page, for the row
 * their tile opened (`readDjSimilar`). A page that's asked for is read and
 * saved under the artist's name as a Library album's page reads it
 * (`fetchArtist`, the page alone), so it feeds the artist graph. Only the
 * name and the artist's browse id are sent.
 */
const similarOf = (name: string) =>
  readDjSimilar({
    saved: () => appRuntime.runPromise(savedYtArtist(name)),
    canAsk: () => ytMusicEnabled() && online(),
    ask: (saved) =>
      appRuntime.runPromise(fetchArtist(name, identityKey(name), saved, { allSongs: false })),
    now: Date.now,
  });

/**
 * DJ's grid, drawn once per opening from what the phone already has: no
 * derivation and no request is waited for. Only a snapshot whose Library
 * part was never read (DJ opened before Home's mixes asked for it) is read
 * first, from the local database, and then its snapshot. Core chooses its source (`djOpeningGrid`):
 * the last taste profile and artist graph, or with no taste signal the chart
 * artists of the Artist mixes. [state] is null until the grid has tiles;
 * until then [opening] says what stands in their place (null while the
 * Library part is read). The tiles the last DJ was started from are selected
 * in it, and are in it whether or not it would show them (Core's
 * `djReopened`), with the last queue's artists selected. The first tiles stay for the whole opening. A tile
 * selected for the first time, whichever source it came from, opens its
 * similar artists from the last artist graph; a row that isn't full reads the
 * artist's page once (Core's `djPagesNeeded`), one read at a time per
 * artist, and whatever comes of it settles every row waiting for it. A result of the grid's search joins the grid selected
 * ([add]), opening its row the same way; over a grid that has nothing to
 * pick, it's the first tile.
 */
const useDjGrid = () => {
  // Similar artists that arrive mid-scroll wait: they may let places go, which moves the grid.
  const [scrollHold] = useState(createScrollHold);
  const artistMixes = useBuiltArtistMixes();
  const [keptGrid] = useState(() => djGridMemory.get());
  const [library, setLibrary] = useState<DjLibrary>(() => recommendationSnapshot.peek().library);
  const [state, setState] = useState<(DjState & { appended?: ReadonlySet<string> }) | null>(() =>
    keptGrid === null ? null : djRestoredGrid(keptGrid, djRemembered.get().tiles),
  );
  const seen = useRef(new Set<DjTileKey>(keptGrid?.map((tile) => tile.key) ?? []));
  const gridOperation = useRef<"page" | "refresh" | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [candidateReader] = useState(createDjCandidateReader);
  const waiting = library === null;
  const work = djOpeningWork({ keptGrid: keptGrid !== null, libraryReady: !waiting });
  useEffect(() => {
    if (!work.readLibrary) return;
    let current = true;
    void appRuntime
      .runPromise(recommendationSnapshot.library)
      .then((read) => {
        if (current) setLibrary(read);
      })
      .catch(() => {
        if (current) setLibrary("failed");
      });
    return () => {
      current = false;
    };
  }, [work.readLibrary]);
  // The Library snapshot's families and albums, read once per snapshot outside render; the
  // one startup prepared opens DJ on its tiles (`djOpening.ts`, #1352).
  const [read, setRead] = useState<DjOpeningRead | null>(() =>
    library === null || library === "failed" ? null : preparedDjOpening(library),
  );
  useEffect(() => {
    if (!work.buildGrid || library === null || library === "failed") return;
    let current = true;
    void readDjOpening(library).then((opening) => {
      if (current) setRead(opening);
    });
    return () => {
      current = false;
    };
  }, [library, work.buildGrid]);
  const ready = read !== null && read.library === library ? read : null;
  const opening = useMemo((): DjOpeningGrid | null => {
    if (keptGrid !== null) return null;
    if (library === null) return null;
    if (library === "failed") return { kind: "nothing" };
    if (ready === null) return null;
    // The grid was ranked in background steps with the opening (#1437).
    return djOpeningGrid({
      ...gridSources(ready.library, ready.families),
      taste: ready.taste,
      graph: ready.graph,
      albums: ready.albums,
      grid: ready.grid,
      artistMixes,
    });
  }, [keptGrid, library, ready, artistMixes]);
  const ensureCandidates = useCallback(
    (): Promise<readonly DjTile[]> =>
      candidateReader.read(async () => {
        await freeTurn("DJ grid candidates");
        let openingRead = ready;
        if (openingRead === null) {
          const currentLibrary =
            recommendationSnapshot.peek().library ??
            (await appRuntime.runPromise(recommendationSnapshot.library));
          openingRead = preparedDjOpening(currentLibrary) ?? (await readDjOpening(currentLibrary));
        }
        const full = await readDjGridCandidates(openingRead);
        if (full.length > 0) return full;
        const chart =
          opening ??
          inSlice("DJ grid candidates", () =>
            djOpeningGrid({
              ...gridSources(openingRead.library, openingRead.families),
              albums: openingRead.albums,
              // No candidates: the taste grid, their first page, is empty too.
              grid: [],
              artistMixes,
            }),
          );
        return chart?.kind === "tiles" ? chart.tiles : [];
      }),
    [candidateReader, ready, opening, artistMixes],
  );
  const libraryArtists = library === null || library === "failed" ? NO_ARTISTS : library.artists;
  if (state === null && opening !== null && opening.kind !== "skeleton") {
    // The tiles the last DJ was started from are selected, and in the grid
    // even when it has nothing else to show.
    const grid = opening.kind === "tiles" ? opening.tiles : [];
    const remembered = djRemembered.get().tiles;
    // Reopened in background steps with the opening (#1437) when the grid is its grid; the
    // chart artists' grid, small, reopens here.
    const reopened =
      ready !== null &&
      ready.remembered === remembered &&
      (grid === ready.grid || (grid.length === 0 && ready.grid.length === 0))
        ? ready.reopened
        : djReopened({
            grid,
            remembered,
            artists: libraryArtists,
            albums: ready?.albums ?? [],
            genreCandidates: ready?.families ?? null,
            taste: latestTasteProfile(),
          });
    if (reopened.tiles.length > 0) setState(reopened);
  }
  const skipInitialGridWrite = useRef(keptGrid !== null);
  useEffect(() => {
    if (skipInitialGridWrite.current) {
      skipInitialGridWrite.current = false;
      return;
    }
    if (state !== null) {
      for (const tile of state.tiles) seen.current.add(tile.key);
      djGridMemory.set(state.tiles);
    }
  }, [state]);
  const artists = useMemo(
    (): LibraryArtists => new Map(libraryArtists.map((artist) => [artist.id, artist])),
    [libraryArtists],
  );
  const toggle = useCallback(
    (key: DjTileKey): void =>
      setState(
        (current) =>
          current &&
          djReduce(current, {
            type: "toggle",
            key,
            graph: recommendationSnapshot.peek().graph,
            library: libraryArtists,
          }),
      ),
    [libraryArtists],
  );
  const clearSelection = useCallback(
    (): void => setState((current) => (current === null ? current : djClearSelection(current))),
    [],
  );
  // The Undo of Clear puts the selection back where it's remembered, whichever visit cleared it.
  useEffect(
    () =>
      djRemembered.subscribe(() => {
        const { tiles } = djRemembered.get();
        setState((current) => current && djSelectionRestored(current, tiles));
      }),
    [],
  );
  const add = (tile: DjTile): void =>
    setState((current) =>
      djReduce(current ?? djOpened([]), {
        type: "add",
        tile,
        graph: recommendationSnapshot.peek().graph,
        library: libraryArtists,
      }),
    );
  const loadMore = useCallback((): void => {
    if (gridOperation.current !== null || state === null) return;
    gridOperation.current = "page";
    setLoadingMore(true);
    void ensureCandidates()
      .then((candidates) => {
        setState((current) => {
          if (current === null) return current;
          const page = djGridLoadMore(candidates, current.tiles, [...seen.current]);
          return page.page.length === 0
            ? current
            : {
                ...current,
                tiles: page.tiles,
                appended: new Set(page.page.map((tile) => tile.key)),
              };
        });
      })
      .catch(() => undefined)
      .finally(() => {
        setLoadingMore(false);
        requestAnimationFrame(() => {
          gridOperation.current = null;
        });
      });
  }, [ensureCandidates, state]);
  const refresh = useCallback(async (): Promise<void> => {
    if (gridOperation.current !== null) return;
    gridOperation.current = "refresh";
    try {
      const candidates = await ensureCandidates();
      setState((current) => {
        if (current === null) return current;
        const known = new Set([...seen.current, ...current.tiles.map((tile) => tile.key)]);
        const result = djGridRefresh(candidates, current.tiles, current.selected, [...known]);
        return { ...current, tiles: result.tiles };
      });
    } finally {
      requestAnimationFrame(() => {
        gridOperation.current = null;
      });
    }
  }, [ensureCandidates]);
  // The artists whose page is being read, by `identityKey`: one read at a time per artist.
  const asked = useRef(new Set<string>());
  const skipInitialPages = useRef(keptGrid !== null);
  useEffect(() => {
    if (state === null) return;
    if (skipInitialPages.current) {
      skipInitialPages.current = false;
      return;
    }
    for (const page of djPagesNeeded(state)) {
      if (asked.current.has(page.key)) continue;
      asked.current.add(page.key);
      const settle = (similar: Awaited<ReturnType<typeof similarOf>>): void => {
        scrollHold.run(() => {
          asked.current.delete(page.key);
          setState(
            (current) =>
              current &&
              djReduce(current, {
                type: "similar",
                artist: page.artist,
                artists: similar,
                library: libraryArtists,
              }),
          );
        });
      };
      void similarOf(page.artist).then(settle, () => settle(null));
    }
  }, [state, libraryArtists, scrollHold]);
  const visibleOpening = state === null ? opening : { kind: "tiles" as const, tiles: state.tiles };
  return {
    state,
    opening: visibleOpening,
    artists,
    toggle,
    clearSelection,
    add,
    loadMore,
    refresh,
    loadingMore,
    scrollHold,
  };
};

/**
 * The grid while the chart-seeded Artist mixes build: still placeholder
 * tiles in the artist tiles' shape, one for each mix to come. A screen
 * reader hears one busy element.
 */
function TilesSkeleton({ size, fontScale }: { size: number; fontScale: number }) {
  const { strings } = useLocalisation();
  return (
    <SkeletonGroup label={strings.dj.loadingArtists}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: CELL, rowGap: CELL * 2 }}>
        {Array.from({ length: ARTIST_MIX_COUNT }, (_, index) => (
          <View key={index} style={{ width: size, alignItems: "center" }}>
            <View
              className="bg-fill"
              style={{ width: size, height: size, borderRadius: fullRadius(size) }}
            />
            <View style={{ paddingTop: CELL, width: size, alignItems: "center" }}>
              <SkeletonLine lineHeight={22 * Math.max(1, fontScale)} width="70%" />
            </View>
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );
}

/**
 * A tile's card, [label] to a screen reader, checked once [selected]; dimmed and out of reach
 * while not [selectable], when the seed has no room for it.
 */
function SelectableTile({
  size,
  label,
  selected,
  selectable,
  onPress,
  children,
}: {
  size: number;
  label: string;
  selected: boolean;
  selectable: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(selectable ? 1 : 0.4);
  const opacityStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  useEffect(() => {
    opacity.set(
      reduced
        ? selectable
          ? 1
          : 0.4
        : withTiming(selectable ? 1 : 0.4, timingConfig(motionDuration(MOTION_MS.tap))),
    );
  }, [opacity, reduced, selectable]);
  return (
    <Animated.View
      style={opacityStyle}
      pointerEvents={selectable ? "auto" : "none"}
      accessibilityState={{ disabled: !selectable }}
    >
      <CardTile width={size} label={label} checked={selected} onPress={onPress}>
        {children}
      </CardTile>
    </Animated.View>
  );
}

/**
 * An artist tile: a circle with the artist's image and the name under it,
 * with "New to you" under the name for an artist the Library doesn't have
 * (Core's `djNewToYou`). Once selected, the circle is ringed and checked
 * (`DjTilePicture`). A screen reader hears its kind, its name and whether
 * it's selected. A tile the seed has no room for is dimmed.
 * Memoized with a stable `onToggle`, so a tap redraws the tiles it changes.
 */
const ArtistTile = memo(function ArtistTile({
  active,
  tile,
  artist,
  size,
  selected,
  selectable,
  onToggle,
}: {
  active: boolean;
  tile: DjArtistTile;
  artist: ArtistRow | undefined;
  size: number;
  selected: boolean;
  selectable: boolean;
  onToggle: (key: DjTileKey) => void;
}) {
  const { strings } = useLocalisation();
  const { image } = usePlayedArtist(
    artist ?? { id: tile.key, online: true, name: tile.name, thumbPath: null, artworkPath: null },
    active,
  );
  return (
    <SelectableTile
      size={size}
      label={strings.dj.artistTile(tile.name)}
      selected={selected}
      selectable={selectable}
      onPress={() => onToggle(tile.key)}
    >
      <SimilarPicture>
        <DjTilePicture
          size={size}
          selected={selected}
          picture={(inner) => <ArtistImage artist={image} size={inner} large />}
        />
      </SimilarPicture>
      <SimilarName>
        <View className="items-center" style={{ paddingTop: CELL }}>
          <CardTitle centred>{tile.name}</CardTitle>
          {djNewToYou(tile) && <CardDetail>{strings.dj.newToYou}</CardDetail>}
        </View>
      </SimilarName>
    </SelectableTile>
  );
});

/**
 * The place a row holds while its artist's page loads: a still circle and a
 * title bar, as large as an artist tile, so the grid doesn't jump when the
 * page arrives. Screen readers skip it.
 */
function PlaceholderTile({ size, fontScale }: { size: number; fontScale: number }) {
  return (
    <View
      style={{ width: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        className="bg-fill"
        style={{ width: size, height: size, borderRadius: fullRadius(size) }}
      />
      <View className="items-center" style={{ paddingTop: CELL }}>
        <SkeletonLine lineHeight={titleLineHeight(fontScale)} width="60%" />
      </View>
    </View>
  );
}

/**
 * DJ (docs/spec.md, DJ): the owner picks artists for a Magic Queue.
 * DJ opens with the artists and choices its last
 * queue was started with, kept on this phone (`djRemembered`). A tap selects
 * or unselects a tile, and a tile selected for the first time in an opening
 * opens up to 3 similar artist tiles right after it, sliding out from behind it (`SimilarOut`). The Your selection row under the title
 * shows the selected artists in selection order, a tap on one unselecting it
 * (`DjSelectionRow`). The bottom bar holds three shapes: Search and Adjust as
 * glass circles, and Play as a filled pill in the primary colour, its count
 * of the selection in a badge (read as "Play · 3"). Play reads a new
 * session's first batch and plays it, then opens Now Playing; Back leaves the queue as
 * it is. Adjust, read with the summary of its choices (Core's
 * `djSettingsSummary`) and dotted while one is off its default
 * (`djSettingsChanged`), opens the Adjust sheet over
 * the grid, dimmed behind a scrim (`DjAdjustSheet`): Android's Back, a tap
 * on the scrim or a swipe down on its handle closes it over the grid as it
 * was left, and the sheet's own Play starts the queue as the bar's does,
 * with the choices made there. The bottom bar's search button shows the
 * search in the grid's place (`DjSearch`): a
 * tapped result joins the grid selected and the grid comes back, at its top
 * when the result is a new first tile.
 */
export function DjScreen() {
  // Its own state renders it without the stack's screen span (#1490).
  useRenderCost("DjScreen");
  const moving = !useReducedMotion();
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  // The Look preview bar floats at the bottom: DJ's bar and grid sit above it.
  const previewBarRoom = usePreviewBarRoom();
  const { width, fontScale } = useWindowDimensions();
  const [accent, onAccent, secondary, tertiary, fill] = useThemeColor([
    "accent",
    "on-accent",
    "secondary",
    "tertiary",
    "fill",
  ]);
  const [available, setAvailable] = useState(width - grid.margin * 2);
  const { size } = magicQueueGrid(available, fontScale);
  const {
    state: picked,
    opening,
    artists,
    toggle,
    clearSelection,
    add,
    loadMore,
    refresh,
    loadingMore,
    scrollHold,
  } = useDjGrid();
  const [done, setDone] = useState<DjDone>("idle");
  const { mode, switchable } = useDjMode();
  const jamMode = mode === "jam";
  const jam = useJamGrid();
  const [settings, setSettings] = useState(() => djRemembered.get().settings);
  const [adjusting, setAdjusting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const sheet = useDjAdjustSheet(adjusting);
  const { scrollRef: gridScroll } = useListScroll(0);
  useEffect(() => {
    if (!adjusting && !searching) return;
    return addScreenBackHandler(() => {
      // The sheet opens over the grid, never over the search: Back closes whichever shows.
      if (adjusting) setAdjusting(false);
      else setSearching(false);
      return true;
    });
  }, [adjusting, searching]);
  useScreenContent(opening !== null);
  const state = picked ?? undefined;
  const seed = useMemo(() => (state === undefined ? [] : djSeedTiles(state)), [state]);
  // Keep the visit's selection and choices so closing DJ and reopening it restores the same view.
  // Adjust's choices are both modes', so a Jam keeps them while DJ's grid has none to keep yet.
  useEffect(() => {
    djRemembered.set({
      tiles: state === undefined ? djRemembered.get().tiles : seed,
      settings,
    });
  }, [state, seed, settings]);
  const cells = useMemo(() => (state === undefined ? [] : djCells(state)), [state]);
  const openedTiles = useMemo(
    () => (state === undefined ? new Map() : djOpenedTiles(state)),
    [state],
  );
  const gridShown = !searching && mode !== "jam";
  useEffect(() => {
    if (!gridShown) scrollHold.release();
  }, [gridShown, scrollHold]);
  const onGridScroll = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - size * 3) loadMore();
  };
  const loading = done === "loading";
  // One stable handler for every tile, so a tap redraws only the tiles whose selection changed.
  const onToggle = useCallback(
    (key: DjTileKey): void => {
      setDone("idle");
      toggle(key);
    },
    [toggle],
  );
  // A tile's row, over the tiles a row holds, for mounting the grid a screen at a time.
  const perRow = Math.max(1, Math.floor((available + CELL) / (size + CELL)));
  const cellEstimate = (size + CELL + titleLineHeight(fontScale) + CELL * 2) / perRow;
  const canStart = jamMode ? jam.view.canPlay : state !== undefined && djCanStart(state);
  // What Play starts from: the people picked in Jam, the tiles selected in DJ.
  const count = jamMode ? jam.view.selection.length : seed.length;
  const play = count > 0 ? strings.dj.playCount(count) : strings.dj.play;
  // The badge keeps its last count while it leaves.
  const [badge, setBadge] = useState(count);
  if (count > 0 && badge !== count) setBadge(count);
  const badgeWidth = Math.max(COUNT, CELL * 1.5 + String(badge).length * CELL * 1.25 * fontScale);
  const summary = djSettingsSummary(settings, strings);
  const changed = djSettingsChanged(settings);
  // Play can't start and isn't starting: drawn disabled.
  const idle = !canStart && !loading;
  // Play for this opening; leaving DJ (Back) cancels a start still loading,
  // so it never replaces the queue nor opens Now Playing over another screen.
  const doneRunner = useRef<DjDoneRunner | null>(null);
  useEffect(() => {
    const runner = djDone(setDone, () => {
      router.back();
      openNowPlaying();
    });
    doneRunner.current = runner;
    return () => {
      runner.cancel();
      doneRunner.current = null;
    };
  }, []);
  const jamMembers = jamTasteMembers(jam.grid);
  const start = (): void =>
    void doneRunner.current?.run(async (closed) => {
      if (!jamMode) return startDj(seed, settings, closed);
      return jamMembers === null ? "failed" : startJam(jamMembers, settings, closed);
    });
  const onJamToggle = (id: string): void => {
    setDone("idle");
    jam.toggle(id);
  };
  // The failure line, over the Play that was tapped: the bar's, or the sheet's while it's up.
  const failed = (done === "failed" || done === "empty") && (
    <RecommendationsFailed
      onRetry={start}
      {...(done === "empty" ? { message: strings.dj.noSongsFound } : {})}
    />
  );
  const failure = failed ? done : undefined;
  // The bar's Play and the sheet's: one button, one start.
  const playButton = (
    <TextButton
      label={play}
      variant="text"
      labelVariant={{ variant: "body", weight: 500 }}
      accessibilityLabel={loading ? strings.dj.starting : play}
      accessibilityState={{ busy: loading }}
      disabled={!canStart || loading}
      onPress={start}
      className="items-center"
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          <MotionSwap swapKey={loading ? "loading" : canStart ? "ready" : "idle"} align="center">
            {loading ? (
              <ActivityIndicator size="small" color={color} />
            ) : (
              <IconPlayerPlay
                size={ICON.button.size}
                color={color}
                strokeWidth={ICON.button.stroke}
              />
            )}
          </MotionSwap>
          <MotionSwap swapKey={play} hug>
            <Text variant="body" weight={500} tone="none" style={{ color }}>
              {play}
            </Text>
          </MotionSwap>
        </View>
      )}
    </TextButton>
  );
  const changeSettings = (next: DjSettings): void => {
    // The choices can't change while their first batch is read.
    if (loading) return;
    setDone("idle");
    setSettings(next);
  };
  return (
    <View className="flex-1 bg-background">
      <View className="flex-1 bg-background">
        <View
          // What the Adjust sheet and floating bar's glass show through, its scrim drawn last.
          nativeID={BACKDROP.dj}
          collapsable={false}
          className="flex-1"
          // Screen readers stay in the sheet while it's up.
          importantForAccessibility={adjusting ? "no-hide-descendants" : "auto"}
          accessibilityElementsHidden={adjusting}
        >
          <MotionSlot swapKey={searching ? "back" : "title"}>
            {searching ? (
              <View style={{ paddingTop: insets.top + 4 }}>
                <IconButton
                  icon={IconArrowLeft}
                  label={strings.dj.backToGrid}
                  onPress={() => setSearching(false)}
                />
              </View>
            ) : (
              <>
                <ScreenHeader title={strings.dj.title} />
                {switchable && (
                  <View style={{ paddingHorizontal: grid.margin, paddingBottom: CELL * 3 }}>
                    <SegmentedControl<DjMode>
                      label={strings.dj.modes}
                      fill
                      neutral="screen"
                      disabled={loading}
                      selected={mode}
                      onSelect={(next) => {
                        // The mode can't change while a start is loading.
                        if (loading) return;
                        setDone("idle");
                        setDjMode(next);
                      }}
                      segments={[
                        { id: "dj", label: strings.dj.modeDj },
                        { id: "jam", label: strings.dj.modeJam },
                      ]}
                    />
                  </View>
                )}
              </>
            )}
          </MotionSlot>
          <MotionSlot swapKey={searching ? "search" : undefined}>
            {searching && (
              <DjSearch
                state={state}
                onPick={(tile) => {
                  // A result the grid lacks becomes its first tile: the grid comes back there.
                  if (state?.tiles.every((each) => each.key !== tile.key) ?? true)
                    gridScroll.current?.scrollTo({ y: 0, animated: false });
                  setDone("idle");
                  add(tile);
                  setSearching(false);
                }}
              />
            )}
          </MotionSlot>
          <Animated.ScrollView
            ref={gridScroll}
            onScroll={onGridScroll}
            {...scrollHold.handlers}
            scrollEventThrottle={100}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void refresh()
                    .catch(() => undefined)
                    .finally(() => setRefreshing(false));
                }}
              />
            }
            // Kept under the search, so the grid is where it was left on the way back.
            style={searching ? { display: "none" } : undefined}
            contentContainerStyle={{
              paddingHorizontal: grid.margin,
              paddingBottom: insets.bottom + CELL * 11 + previewBarRoom,
            }}
          >
            <MotionSlot swapKey={jamMode ? "jam-selection" : "artist-selection"}>
              {jamMode ? (
                <View style={{ paddingBottom: CELL * 3 }}>
                  <JamSelectionRow
                    view={jam.view}
                    disabled={loading}
                    onToggle={onJamToggle}
                    onClear={() => {
                      if (loading) return;
                      setDone("idle");
                      jamSelectionCleared(jam.grid.picked);
                    }}
                  />
                </View>
              ) : state !== undefined ? (
                <View style={{ paddingBottom: CELL * 3 }}>
                  <DjSelectionRow
                    tiles={seed}
                    artists={artists}
                    gathering={loading}
                    // A selection can't change while its first batch is read.
                    disabled={loading}
                    onRemove={(key) => {
                      setDone("idle");
                      toggle(key);
                    }}
                    onClear={() => {
                      setDone("idle");
                      clearSelection();
                      djSelectionCleared(seed);
                    }}
                  />
                </View>
              ) : null}
            </MotionSlot>
            <View onLayout={(event) => setAvailable(widthOf(event))}>
              <MotionSlot swapKey={jamMode ? "jam" : "artists"} active={!searching && !adjusting}>
                {jamMode ? (
                  <DjJamGrid
                    view={jam.view}
                    size={size}
                    width={available}
                    disabled={loading}
                    onToggle={onJamToggle}
                  />
                ) : (
                  <DjGrid
                    width={available}
                    estimate={cellEstimate}
                    loading={loadingMore}
                    accent={accent}
                    active={!searching && !adjusting}
                    appended={state?.appended}
                    opened={openedTiles}
                  >
                    {state === undefined && opening?.kind === "skeleton" ? (
                      <TilesSkeleton size={size} fontScale={fontScale} />
                    ) : state === undefined && opening?.kind === "nothing" ? (
                      <Text variant="subheadline" tone="secondary">
                        {strings.dj.nothingToPick}
                      </Text>
                    ) : state === undefined ? null : (
                      cells.map((cell) => {
                        if (cell.kind === "placeholder")
                          return (
                            <PlaceholderTile key={cell.key} size={size} fontScale={fontScale} />
                          );
                        const { tile } = cell;
                        if (tile.kind !== "artist") return null;
                        const picking = {
                          size,
                          selected: djSelected(state, tile.key),
                          // A selection can't change while its first batch is read.
                          selectable: !loading && djSelectable(state, tile.key),
                          onToggle,
                        };
                        return (
                          <ArtistTile
                            active={!searching && !adjusting}
                            key={cell.key}
                            tile={tile}
                            artist={
                              tile.libraryId === null ? undefined : artists.get(tile.libraryId)
                            }
                            {...picking}
                          />
                        );
                      })
                    )}
                  </DjGrid>
                )}
              </MotionSlot>
            </View>
          </Animated.ScrollView>
          {!adjusting && failed && (
            <Animated.View
              key={failure}
              entering={moving ? enterContent : undefined}
              exiting={moving ? leaveContent : undefined}
              className="absolute"
              style={{
                left: grid.margin,
                right: grid.margin,
                bottom: insets.bottom + CELL * 10 + previewBarRoom,
              }}
            >
              {failed}
            </Animated.View>
          )}
        </View>
        <LayoutAnimationConfig skipEntering>
          {!searching && (
            <Animated.View
              entering={moving ? enterContent : undefined}
              exiting={moving ? leaveContent : undefined}
              accessibilityRole="toolbar"
              accessibilityLabel={strings.dj.title}
              pointerEvents="box-none"
              className="absolute flex-row items-center"
              style={{
                left: grid.margin,
                right: grid.margin,
                bottom: insets.bottom + CELL + previewBarRoom,
                height: BAR,
                gap: CELL,
              }}
            >
              <MotionPresence
                shown={!jamMode && (state !== undefined || opening?.kind === "nothing")}
                space={BAR}
                gap={CELL}
              >
                <View style={{ width: BAR, height: BAR }} className="items-center justify-center">
                  <Glass backdropId={BACKDROP.dj} cornerRadius={fullRadius(BAR)} />
                  <IconButton
                    icon={IconSearch}
                    label={strings.dj.search}
                    size={BAR}
                    iconSize={ICON.button.size}
                    strokeWidth={ICON.button.stroke}
                    disabled={loading}
                    onPress={() => setSearching(true)}
                  />
                </View>
              </MotionPresence>
              <Press
                accessibilityRole="button"
                accessibilityLabel={strings.dj.adjustSummary(summary)}
                accessibilityState={{ disabled: loading }}
                disabled={loading}
                onPress={() => setAdjusting(true)}
                className="items-center justify-center"
                // Dimmed as Search is: its icon takes the disabled tone, its glass stays.
                style={{ width: BAR, height: BAR }}
              >
                <Glass backdropId={BACKDROP.dj} cornerRadius={fullRadius(BAR)} />
                <View>
                  <MotionGlyph
                    icon={IconAdjustmentsHorizontal}
                    size={ICON.button.size}
                    color={loading ? tertiary : accent}
                    swapKey={loading ? "tertiary" : "accent"}
                    strokeWidth={ICON.button.stroke}
                  />
                  <MotionPresence
                    shown={changed}
                    className={`absolute rounded-full ${loading ? "bg-tertiary" : "bg-accent"}`}
                    style={{
                      top: -CHANGED_DOT / 3,
                      right: -CHANGED_DOT / 3,
                      width: CHANGED_DOT,
                      height: CHANGED_DOT,
                    }}
                  >
                    {null}
                  </MotionPresence>
                </View>
              </Press>
              <Press
                accessibilityRole="button"
                accessibilityLabel={loading ? strings.dj.starting : play}
                accessibilityState={{ disabled: !canStart || loading, busy: loading }}
                disabled={!canStart || loading}
                onPress={start}
                haptic="impact"
                // Disabled, an opaque fill with graphite ink, so the grid never shows through it.
                className={`flex-1 flex-row items-center justify-center ${idle ? "bg-fill" : "bg-accent"}`}
                style={{ height: BAR, borderRadius: fullRadius(BAR), gap: CELL }}
              >
                <MotionTint
                  color={idle ? fill : accent}
                  swapKey={idle ? "fill" : "accent"}
                  radius={fullRadius(BAR)}
                />
                <MotionSwap swapKey={loading ? "loading" : idle ? "idle" : "ready"} align="center">
                  <View className="flex-row items-center" style={{ gap: CELL }}>
                    {loading ? (
                      <ActivityIndicator size="small" color={onAccent} />
                    ) : (
                      <IconPlayerPlay
                        size={ICON.button.size}
                        color={idle ? secondary : onAccent}
                        strokeWidth={ICON.button.stroke}
                      />
                    )}
                    <Text variant="body" weight={600} tone={idle ? "secondary" : "onAccent"}>
                      {strings.dj.play}
                    </Text>
                  </View>
                </MotionSwap>
                <MotionPresence shown={count > 0} space={badgeWidth} gap={CELL}>
                  <View
                    className={`items-center justify-center ${idle ? "bg-background" : "bg-on-accent"}`}
                    style={{ minHeight: COUNT, borderRadius: fullRadius(COUNT) }}
                  >
                    <MotionSwap swapKey={String(badge)} align="center">
                      <Text variant="subheadline" weight={500} tone={idle ? "secondary" : "accent"}>
                        {String(badge)}
                      </Text>
                    </MotionSwap>
                  </View>
                </MotionPresence>
              </Press>
            </Animated.View>
          )}
        </LayoutAnimationConfig>
        <DjAdjustScrim sheet={sheet} onClose={() => setAdjusting(false)} />
      </View>
      <DjAdjustSheet
        sheet={sheet}
        settings={settings}
        disabled={loading}
        onChange={changeSettings}
        onClose={() => setAdjusting(false)}
      >
        <View>
          <MotionSlot swapKey={failure}>
            {adjusting && failed && <View style={{ paddingBottom: CELL }}>{failed}</View>}
          </MotionSlot>
          {playButton}
        </View>
      </DjAdjustSheet>
    </View>
  );
}
