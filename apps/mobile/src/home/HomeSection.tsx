import IconDisc from "@tabler/icons-react-native/IconDisc";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconStar from "@tabler/icons-react-native/IconStar";
import IconUser from "@tabler/icons-react-native/IconUser";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import { useSmartCaption } from "@/madeForYou/smartRules";
import { useMadeForYouCards } from "@/madeForYou/madeForYou";
import { useReleasesForYouRefresh } from "@/madeForYou/releasesForYou";
import { openSmartPlaylist } from "@/madeForYou/routes";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import { RenderCost } from "@/lib/renderCost";
import { HomeFollowProvider, useHomeFollowPresence } from "./useHomeFollow";
import { useLocalisation } from "@/localisation/localisation";
import { NewReleases } from "./NewReleases";
import { UpcomingShows } from "./UpcomingShows";
import {
  ICON,
  discoverMixCaption,
  discoverMixRowsToBuild,
  discoverRowTitle,
  mobileHomeSectionTitle,
  artistPhotoName,
  inYourOrbitTileUnavailable,
  listMounts,
  MAGIC_QUEUE_PICKS,
  magicQueueCarouselPage,
  magicQueueCarouselPageLabel,
  madeForYouCardName,
  madeForYouName,
  streamedSongCover,
  ytSongArtist,
  ytTrackId,
  type BlendedDiscoverMix,
  type DiscoverMixesSection,
  type HomeSectionId,
  type MagicQueueSeed,
  type YtAlbumSong,
} from "@wave/core";
import { router } from "@/lib/timingRouter";
import { useStagedCount } from "@/lib/stagedCount";
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { AccessibilityInfo, View, useWindowDimensions } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { COMPACT_SHELF, COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { playHomeMix } from "./playHomeMix";
import { PlaylistCard } from "@/catalog/cards/PlaylistCard";
import { CrossfadeCoverRow } from "@/catalog/CrossfadeCoverRow";
import { SongCard } from "@/catalog/cards/SongCard";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { SkeletonGroup, SongCardSkeleton } from "@/catalog/Skeletons";
import { TitledSection } from "@/catalog/TitledSection";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { openPlaylist, openStatsSeeAll } from "@/library/routes";
import { songCount } from "@/library/TrackList";
import type { PlayableSongRow, PlaylistRow } from "@wave/client";
import { MotionSlot } from "@/motion/MotionSlot";
import { ShelfSlot } from "./ShelfSlot";
import { Crossfade } from "@/motion/Crossfade";
import { menuLongPress } from "@/motion/menuLongPress";
import { openPlaylistActions, openTrackActions } from "@/playback/ActionsMenu";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import type { Ranked } from "@/stats/Stats";
import { openDiscoverMix } from "@/ytmusic/routes";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { discoverMixItem, playlistItem, trackItem, ytTrackItem } from "@/playback/mixedItems";
import { type HomeSelection, useHomeTiles } from "@/selection/useHomeSelection";

import { refreshMixes, useDiscoverMixes, useDiscoverMixesFocus } from "./discoverMixes";
import { openDiscoverMixActions } from "./DiscoverMixActions";
import { DiscoverMixesSkeleton } from "./DiscoverMixesSkeleton";
import { DjCard } from "./DjCard";
import { useHomeRefresh } from "./HomeRefreshControl";
import { discoverRefreshAccessibility, type DiscoverRefresh } from "./discoverRefresh";
import {
  startMagicQueueFrom,
  useMagicQueueSection,
  type MagicQueueSection,
} from "./magicQueueSection";
import { useHomeDiscoverRows } from "./homeDiscoverRows";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useFromYourLibrary } from "./fromYourLibrary";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";
import { useReleaseMixes } from "./useReleaseMixes";
import { useHomeArrangement } from "./homeArrangement";
import { tapInYourOrbit, useInYourOrbit } from "./inYourOrbit";
import { OtherOrbitsSection } from "./OtherOrbits";
import { useMostPlayedOfAllTime } from "./mostPlayedOfAllTime";
import { ArtistMixesContext, MagicQueueContext } from "./homeDiscoverRowsContext";

import {
  AlbumShelf,
  ArtistShelf,
  MixedSongRows,
  MostPlayedRows,
  MostPlayedAlbumRows,
  MostPlayedArtistRows,
  countedPlays,
} from "./HomeSections";
import { HomeStats } from "./HomeStats";
import { ShortcutPages } from "./ShortcutPages";
import { ShortcutTabs } from "./ShortcutTabs";
import { RecentlyPlayedShelf } from "./RecentlyPlayedShelf";
import { HomeSongGrid } from "./HomeSongGrid";
import { StreamedTile } from "./StreamedTile";
import { HomeSectionSpace } from "./HomeSectionSpace";
import { noteCarouselPage, snapshotCarouselPage } from "./homeSnapshot";
import {
  MOST_PLAYED_PREVIEW,
  shortcutHeight,
  SHORTCUT_DOTS,
  homeOpeningState,
  homeSectionWaiting,
  sameHomeSection,
  DISCOVER_ROW_HEAD,
  homeSongGrid,
  QUEUE_FOOTER,
  SECTION_GAP,
  type HomeContent,
} from "./homeOpening";

/** Songs played from Home's lists are queued from the section they were in. */
const MOST_PLAYED_CONTEXT = { kind: "home", id: "most-played" } as const;
const FAVORITES_CONTEXT = { kind: "home", id: "favorites" } as const;

/** A ranking's entries with their counted plays, as the rows Home's sections take. */
const withPlays = <A,>(ranking: readonly Ranked<A>[] | undefined) =>
  (ranking ?? []).map((entry) => ({ ...entry.item, countedPlays: entry.countedPlays }));

type SectionProps = {
  /** Home's lists (`useHome`), read once for every section that shows them. */
  home: HomeContent;
  /** The section's title in Core's catalogue. */
  title: string;
  /** One checked set shared by every Home section. */
  selection: HomeSelection;
  /** The Library's denser shelf (#2367): only Recently added draws it. */
  compact?: boolean;
};

function MostPlayedAlbums({ title, selection }: SectionProps) {
  const { strings } = useLocalisation();
  const ranking = useMostPlayedOfAllTime();
  const albums = useMemo(() => withPlays(ranking?.albums), [ranking?.albums]);
  if (ranking === undefined) return <HomeSectionSpace id="most-played-albums" />;
  if (albums.length === 0) return null;
  return (
    <TitledSection
      title={title}
      action={{ label: strings.home.seeAll, onPress: () => openStatsSeeAll("albums", "all") }}
      selecting={selection.selecting}
    >
      <AlbumShelf
        albums={albums}
        detail={(album) => strings.stats.plays(album.countedPlays)}
        selection={selection}
      />
    </TitledSection>
  );
}

/** Home owns the mix work shared by its two independently shown sections. */
export function HomeDiscoverRowsProvider({
  home,
  children,
}: {
  readonly home: HomeContent;
  readonly children: ReactNode;
}) {
  const { artistMixes, magicQueue } = useHomeDiscoverRows(home);
  return (
    <ArtistMixesContext.Provider value={artistMixes}>
      <MagicQueueContext.Provider value={magicQueue}>{children}</MagicQueueContext.Provider>
    </ArtistMixesContext.Provider>
  );
}

/** Home shares its Discover reads. A standalone Library shelf runs its own. */
function MagicQueueHomeSection(props: SectionProps) {
  const section = useContext(MagicQueueContext);
  return section === null ? (
    <StandaloneDiscoverRowSection {...props} row="magic-queue" />
  ) : (
    <QueueShelf section={section} selection={props.selection} />
  );
}

function ArtistMixesHomeSection(props: SectionProps) {
  const section = useContext(ArtistMixesContext);
  return section === null ? (
    <StandaloneDiscoverRowSection {...props} row="artist-mixes" />
  ) : (
    <HomeShortcuts section={section} selection={props.selection} />
  );
}

/** Outside Home's provider (the Library's shelf), the section runs the mix work itself. */
function StandaloneDiscoverRowSection({
  home,
  selection,
  row,
}: SectionProps & { readonly row: "magic-queue" | "artist-mixes" }) {
  const ytMusic = useYtMusicEnabled();
  const { played, empty } = homeOpeningState(home);
  const { discoverRows } = useHomeArrangement();
  const builds = discoverMixRowsToBuild(discoverRows, { empty });
  useDiscoverMixesFocus(ytMusic, played, empty);
  // An empty Library's Magic Queue builds Artist mixes even when the row is removed.
  const artistMixes = useDiscoverMixes(
    "artist-mixes",
    empty,
    builds.includes("artist-mixes"),
    discoverRows.includes("artist-mixes"),
  );
  const magicQueueOn = ytMusic && discoverRows.includes("magic-queue");
  const magicQueue = useMagicQueueSection(magicQueueOn, artistMixes);
  if (!ytMusic) return null;
  return row === "magic-queue" ? (
    <QueueShelf section={magicQueue} selection={selection} />
  ) : (
    <MixRow section={artistMixes} selection={selection} />
  );
}

function QueueShelf({
  section,
  selection,
}: {
  section: MagicQueueSection;
  selection: HomeSelection;
}) {
  return section.shown.kind === "hidden" ? null : (
    <View style={{ marginTop: SECTION_GAP }}>
      <MagicQueueRow section={section} selection={selection} />
    </View>
  );
}

/**
 * A Discover row's refresh at the label's right (#1696): "Refresh" in the
 * secondary tone, so the label leads, named for screen readers as the row's own refresh.
 */
function RefreshButton({ refresh }: { refresh: DiscoverRefresh }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const lineHeight = DISCOVER_ROW_HEAD.line * Math.max(1, fontScale);
  return (
    <TextButton
      label={strings.discover.refreshShort}
      tone="secondary"
      accessibilityLabel={refresh.label}
      disabled={!refresh.enabled}
      onPress={refresh.run}
      hitSlop={{ top: CELL * 2, bottom: CELL * 2 }}
      labelProps={{ style: { lineHeight } }}
      style={{ minHeight: lineHeight, height: lineHeight, minWidth: CELL * 6 }}
    />
  );
}

/**
 * The label over a row of Discover, one level below the section's title,
 * with a quiet [status] after it ("Updating…" while mixes rebuild), read
 * out as it changes.
 */
function DiscoverRowLabel({
  children,
  status,
  reserveStatus = false,
  refresh,
  busy,
}: {
  children: string;
  reserveStatus?: boolean;
  status?: string | undefined;
  refresh?: DiscoverRefresh | undefined;
  busy?: boolean | undefined;
}) {
  return (
    <View className="flex-row flex-wrap items-baseline" style={{ gap: CELL }}>
      <Text
        accessible
        accessibilityRole="header"
        accessibilityState={{ busy }}
        {...discoverRefreshAccessibility(refresh)}
        variant="title3"
        weight={500}
        tone="foreground"
        className="max-w-full"
      >
        {children}
      </Text>
      {status !== undefined && (
        <Text
          accessibilityLiveRegion={reserveStatus ? "none" : "polite"}
          importantForAccessibility={reserveStatus ? "no-hide-descendants" : "auto"}
          style={reserveStatus ? { opacity: 0 } : undefined}
          variant="footnote"
          tone="secondary"
          className="max-w-full"
        >
          {status}
        </Text>
      )}
    </View>
  );
}

/**
 * A row of Discover: its label over its tiles, its Refresh button at the
 * label's right while [refresh] is given (not while Home's items are selected).
 */
function DiscoverRow({
  control,
  reserveRefresh,
  label,
  status,
  refresh,
  busy,
  children,
}: {
  control?: ReactNode;
  reserveRefresh?: string;
  label: string;
  status?: string | undefined;
  refresh?: DiscoverRefresh | undefined;
  busy?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <View style={{ gap: DISCOVER_ROW_HEAD.gap }}>
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: DISCOVER_ROW_HEAD.line, gap: CELL }}
      >
        <View className="flex-row items-center" style={{ flexShrink: 1, gap: CELL * 1.5 }}>
          <View style={{ flexShrink: 1 }}>
            <DiscoverRowLabel
              status={status}
              reserveStatus={Boolean(reserveRefresh)}
              refresh={refresh}
              busy={busy}
            >
              {label}
            </DiscoverRowLabel>
          </View>
          {control}
        </View>
        {refresh !== undefined && <RefreshButton refresh={refresh} />}
        {reserveRefresh && (
          // Keep the heading's line breaks when switching to personal playlists.
          <View
            importantForAccessibility="no-hide-descendants"
            style={{ opacity: 0, minWidth: CELL * 6 }}
          >
            <Text variant="body" weight={500}>
              {reserveRefresh}
            </Text>
          </View>
        )}
      </View>
      {children}
    </View>
  );
}

/** Home reads both lists, but only the visible source registers selection. */
function HomeShortcuts({
  section,
  selection,
}: {
  section: DiscoverMixesSection;
  selection: HomeSelection;
}) {
  const personal = useFromYourLibrary();
  const releases = useReleaseMixes(selection.selecting);
  const { firstSources } = useHomeArrangement();
  const personalFirst =
    firstSources?.includes("made-for-you") || firstSources?.includes("from-your-library");
  return (
    <MixRow
      section={section}
      selection={selection}
      personal={personal ?? []}
      releases={releases}
      personalFirst={personalFirst ?? false}
    />
  );
}

const NO_ARTIST_MIXES: readonly BlendedDiscoverMix[] = [];

function MixRow({
  releases = [],
  personalFirst = false,
  section,
  selection,
  personal,
}: {
  section: DiscoverMixesSection;
  selection: HomeSelection;
  /** Absent on the Library's standalone shelf. */
  personal?: readonly PlaylistRow[];
  releases?: readonly ReactElement[];
  personalFirst?: boolean;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const [choice, choose] = useState<"artists" | "playlists">(
    personalFirst ? "playlists" : "artists",
  );
  const onHome = personal !== undefined;
  const mixes = section.kind === "mixes" ? section.mixes : NO_ARTIST_MIXES;
  const mixCount = mixes.length + releases.length;
  const artists = mixCount > 0;
  const both = artists && Boolean(personal?.length);
  const showPlaylists = Boolean(personal?.length) && (!artists || choice === "playlists");
  const id = "artist-mixes";
  const refresh = () => refreshMixes(id);
  const updating = section.kind === "skeleton" || (section.kind === "mixes" && section.updating);
  const canRefresh = !showPlaylists && section.kind !== "hidden" && !selection.selecting;
  useHomeRefresh(
    id,
    onHome && canRefresh ? { run: () => refreshMixes(id, false), busy: updating } : undefined,
  );
  const artistCards = useMixCards(mixes, selection, onHome);
  const library = usePersonalCards(personal, selection, true);
  useHomeTiles(selection, showPlaylists ? library.items : artistCards.items);
  const hidden = section.kind === "hidden" && !showPlaylists && !mixCount;
  const label = showPlaylists
    ? strings.home.yourPlaylists
    : onHome
      ? strings.home.artistMixes
      : discoverRowTitle(id, strings);
  const action = canRefresh
    ? { label: strings.discover.refresh[id], run: refresh, enabled: !updating }
    : undefined;
  const includeMixMessages = !showPlaylists || (both && !selection.selecting);
  const status =
    includeMixMessages && section.kind === "mixes" && section.updating
      ? strings.discover.updating
      : undefined;
  const failure = includeMixMessages && section.failed && (
    <RecommendationsFailed onRetry={refresh} reserveOnly={showPlaylists} />
  );
  const longest = Math.max(mixCount, personal?.length ?? 0);
  const frame = (content: ReactNode, dots?: ReactNode) =>
    both ? (
      <View>
        <View style={{ minHeight: shortcutHeight(fontScale, longest) }}>{content}</View>
        {longest > 6 && (
          // Keep the full 44dp adjustable area while sharing the next section's margin.
          <View
            style={{
              alignItems: "center",
              minHeight: CELL * 5.5,
              marginBottom: failure ? 0 : SHORTCUT_DOTS - CELL * 5.5,
            }}
          >
            {dots}
          </View>
        )}
        {failure}
      </View>
    ) : (
      <DiscoverRow
        control={dots}
        label={label}
        status={status}
        busy={!showPlaylists && updating}
        refresh={action}
      >
        {content}
        {failure}
      </DiscoverRow>
    );
  const cards = [...releases, ...artistCards.cards];
  const grid =
    !onHome && artists ? (
      frame(<CrossfadeCoverRow>{artistCards.cards}</CrossfadeCoverRow>)
    ) : showPlaylists || artists ? (
      <ShortcutPages title={label} shortcuts={showPlaylists ? (library.cards ?? []) : cards}>
        {frame}
      </ShortcutPages>
    ) : (
      frame(section.kind === "skeleton" ? <DiscoverMixesSkeleton shortcuts={onHome} /> : null)
    );
  return (
    <ShelfSlot>
      {!hidden && (
        <View style={{ marginTop: SECTION_GAP }}>
          {both ? (
            <DiscoverRow
              label={selection.selecting ? label : strings.home.mixesAndPlaylists}
              {...(showPlaylists && !selection.selecting && section.kind !== "hidden"
                ? { reserveRefresh: strings.discover.refreshShort }
                : {})}
              status={status}
              busy={!showPlaylists && updating}
              refresh={action}
            >
              <ShortcutTabs
                artists={cards}
                playlists={library.cards ?? []}
                selected={choice}
                onSelect={choose}
                selecting={selection.selecting}
              >
                {frame}
              </ShortcutTabs>
            </DiscoverRow>
          ) : (
            grid
          )}
        </View>
      )}
    </ShelfSlot>
  );
}

/**
 * A mix row's cards (Artist mixes, Genre mixes). Each place in
 * the row crossfades its tile when what it shows changes: the level
 * re-blending the mix, or a rebuild saving new mixes (a plain swap with
 * reduce motion). Keyed by place, not by mix, so a new set fades over the
 * old one tile by tile.
 */
function useMixCards(
  mixes: readonly BlendedDiscoverMix[],
  selection: HomeSelection,
  shortcuts: boolean,
) {
  const { strings } = useLocalisation();
  const items = useMemo(() => mixes.map(discoverMixItem), [mixes]);
  const cards = mixes.map((mix, place) => {
    const caption = discoverMixCaption(mix, strings);
    const shows = [mix.id, caption.artworkUrl, caption.title, caption.artists, caption.line];
    const item = items[place]!;
    const actions = {
      label: [caption.title, caption.artists, caption.line].filter(Boolean).join(", "),
      checked: selection.selecting ? selection.isChecked(item) : undefined,
      onPress: () => {
        if (selection.selecting) selection.toggle(item);
        else if (shortcuts) void playHomeMix(mix);
        else openDiscoverMix(mix.id);
      },
      onLongPress:
        selection.selecting || !selection.enabled
          ? undefined
          : () => openDiscoverMixActions(mix, { onSelect: () => selection.start(item) }),
    };
    return (
      <Crossfade key={place} swapKey={shows.join("\n")}>
        <PlaylistCard
          {...actions}
          shortcut={shortcuts}
          playBadge={shortcuts && !selection.selecting}
          name={caption.title}
          detail={caption.line}
          paths={caption.artworkUrl === null ? [] : [caption.artworkUrl]}
          size={shortcuts ? grid.rowCover : COVER_ROW_TILE}
        />
      </Crossfade>
    );
  });
  return { cards, items };
}

/**
 * The page the carousel last showed, kept while the app runs: coming back to
 * Home finds it there. A cold start opens on the snapshot's (#1353).
 */
let keptPage: number | null = snapshotCarouselPage();

/** A page's songs as the tiles of its grid, each under the key its place crossfades by. */
const seedTiles = (
  seeds: readonly MagicQueueSeed<PlayableSongRow>[],
  size: number,
  selection: HomeSelection,
) =>
  seeds.map((seed) =>
    seed.source === "library"
      ? {
          key: String(seed.song.id),
          tile: <LibraryTile song={seed.song} size={size} selection={selection} />,
        }
      : {
          key: ytTrackId(seed.song.videoId),
          tile: <StreamedTile song={seed.song} size={size} selection={selection} />,
        },
  );

/**
 * A page of the Magic Queue row in its grid, [width] wide: the pool's
 * [seeds], or the mixes' [songs] (an empty pool), or placeholder tiles while
 * [skeleton]. Memoized: a swipe changes the dots and the page in
 * sight, not the pages' songs, so their tiles aren't drawn again (#1380).
 */
const MagicQueuePage = memo(function MagicQueuePage({
  seeds,
  songs,
  skeleton,
  size,
  width,
  selection,
}: {
  seeds?: readonly MagicQueueSeed<PlayableSongRow>[] | undefined;
  songs?: readonly YtAlbumSong[] | undefined;
  skeleton: boolean;
  size: number;
  width: number;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const count = seeds?.length ?? songs?.length ?? 0;
  const { columns, height } = homeSongGrid(width, fontScale, count);
  const mounted = useStagedCount(listMounts({ count, perFrame: columns, screen: count }));
  // Register the whole page once, independently of how many rows have painted.
  const items = useMemo(
    () =>
      seeds !== undefined
        ? seeds.map((seed) =>
            seed.source === "library" ? trackItem(seed.song) : ytTrackItem(seed.song),
          )
        : (songs ?? []).map((song) => ytTrackItem(song)),
    [seeds, songs],
  );
  useHomeTiles(selection, items);
  const tiles = useMemo(
    () =>
      seeds !== undefined
        ? seedTiles(seeds, size, selection)
        : (songs ?? []).map((song) => ({
            key: song.videoId,
            tile: <StreamedTile song={song} size={size} selection={selection} />,
          })),
    [seeds, songs, size, selection],
  );
  if (skeleton)
    return (
      <SkeletonGroup label={strings.discover.findingSongs}>
        <HomeSongGrid columns={columns} width={width}>
          {Array.from({ length: MAGIC_QUEUE_PICKS }, (_, place) => (
            <SongCardSkeleton key={place} size={size} />
          ))}
        </HomeSongGrid>
      </SkeletonGroup>
    );
  return (
    <HomeSongGrid columns={columns} width={width} minHeight={mounted < count ? height : undefined}>
      {tiles.slice(0, mounted).map(({ key, tile }, place) => (
        // A place crossfades between its previous and next song.
        <Crossfade key={place} swapKey={key}>
          {tile}
        </Crossfade>
      ))}
    </HomeSongGrid>
  );
});

/**
 * Discover's Magic Queue row, labelled Magic Queue: a carousel of up to three
 * pages swiped sideways (Core's `magicQueuePages`), each up to nine songs in
 * an adaptive grid, all drawn by one rule, so no page has a name. A tap on a
 * song starts a Magic Queue from it, its long-press opens the song's menu.
 * The footer pairs an adjustable page indicator with Refresh. TalkBack
 * hears each move. Refresh draws only the visible page again,
 * with a "New songs" toast and Undo. The row comes back on the page it was
 * left on. With one page there are no dots and nothing to swipe. Pulling
 * Home down draws every page again, and the row stays on the page in sight.
 *
 * With an empty pool the row is one page of the Artist mixes' streamed
 * songs, with placeholder tiles while the first mixes build. Each place
 * crossfades its tile when its song changes. Hidden with YT Music off.
 */
const NativeMagicPage =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_HOME === "1"
    ? (require("./HomeNativeSection") as typeof import("./HomeNativeSection")).NativeMagicQueuePage
    : null;

const MagicQueueRow = memo(function MagicQueueRow({
  section,
  selection,
}: {
  section: MagicQueueSection;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const { width, fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(width - grid.margin * 2);
  const [kept, setKept] = useState(keptPage);
  useEffect(() => {
    if (kept === null) return;
    keptPage = kept;
    noteCarouselPage(kept);
  }, [kept]);
  const { size } = homeSongGrid(available, fontScale);
  const { shown } = section;
  const onHome = useContext(MagicQueueContext) !== null;
  const skeleton = shown.kind === "skeleton";
  const count =
    shown.kind === "pages" ? shown.pages.length : shown.kind === "mixes" || skeleton ? 1 : 0;
  useHomeRefresh(
    "magic-queue",
    !onHome || count === 0 || selection.selecting
      ? undefined
      : {
          run: () => section.refresh("all", false),
          busy: skeleton,
          // Drawn from Artist mixes' songs: their refresh draws it again.
          follows: shown.kind === "pages" ? undefined : "artist-mixes",
        },
  );
  const show = useCallback(
    (next: number) => {
      if (next < 0 || next >= count) return;
      setKept(next);
      AccessibilityInfo.announceForAccessibility(magicQueueCarouselPageLabel(next, count, strings));
    },
    [count, strings],
  );
  if (count === 0) return null;
  const index = magicQueueCarouselPage(count, kept);
  const paged = count > 1;
  const refresh = () => section.refresh(index);
  // The page's songs keep their arrays across a swipe, so its memoized grid isn't drawn again.
  const page = (place: number) =>
    NativeMagicPage && !skeleton ? (
      <NativeMagicPage
        width={available}
        selection={selection}
        seeds={shown.kind === "pages" ? shown.pages[place] : undefined}
        songs={shown.kind === "mixes" ? shown.songs : undefined}
      />
    ) : (
      <MagicQueuePage
        seeds={shown.kind === "pages" ? shown.pages[place] : undefined}
        songs={shown.kind === "mixes" ? shown.songs : undefined}
        skeleton={skeleton}
        size={size}
        width={available}
        selection={selection}
      />
    );
  return (
    <View>
      <View style={{ marginBottom: DISCOVER_ROW_HEAD.gap }}>
        <DiscoverRowLabel
          busy={skeleton}
          refresh={
            selection.selecting
              ? undefined
              : { label: strings.discover.otherSongs, run: refresh, enabled: !skeleton }
          }
        >
          {strings.discover.rows["magic-queue"]}
        </DiscoverRowLabel>
      </View>
      <View
        onLayout={(event) => {
          const measured = event.nativeEvent.layout.width;
          if (measured > 0 && Math.abs(measured - available) >= 1) setAvailable(measured);
        }}
      >
        <MagicQueueCarousel
          pages={Array.from({ length: count }, (_, place) => ({
            key: `page-${place}`,
            content: page(place),
          }))}
          index={index}
          onIndex={show}
          width={available}
        />
      </View>
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: QUEUE_FOOTER, gap: CELL }}
      >
        <MotionSlot>
          {paged && (
            <CarouselPageDots
              count={count}
              index={index}
              label={magicQueueCarouselPageLabel(index, count, strings)}
              onIndex={show}
            />
          )}
        </MotionSlot>
        {!selection.selecting && (
          <TextButton
            label={strings.discover.refreshPage}
            disabled={skeleton}
            onPress={refresh}
            tone="secondary"
            style={{ flexShrink: 1, minHeight: QUEUE_FOOTER }}
          >
            {(color) => (
              <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                <IconRefresh size={ICON.small.size} strokeWidth={ICON.small.stroke} color={color} />
                <Text variant="subheadline" tone="none" style={{ color, flexShrink: 1 }}>
                  {strings.discover.refreshPage}
                </Text>
              </View>
            )}
          </TextButton>
        )}
      </View>
    </View>
  );
});

/** A Library song as a song card in its grid column; a tap starts the Magic Queue from it. */
const NativeSongTarget =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_MENUS === "1"
    ? (
        require("../library/PlaylistReferenceView") as typeof import("../library/PlaylistReferenceView")
      ).NativeSongTarget
    : null;

function LibraryTile({
  song,
  size,
  selection,
}: {
  song: PlayableSongRow;
  size: number;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const item = trackItem(song);
  const card = (
    <SongCard
      overlay
      title={song.title}
      artist={song.artist}
      identity={song}
      artworkUri={artworkUri(song, "medium")}
      size={size}
      label={strings.discover.startMagicQueue(song.title, song.artist, song.album)}
      checked={selection.selecting ? selection.isChecked(item) : undefined}
      onPress={() =>
        selection.selecting ? selection.toggle(item) : startMagicQueueFrom(song, "home")
      }
      onLongPress={
        selection.selecting
          ? undefined
          : () =>
              openTrackActions(song, {
                onSelect: selection.enabled ? () => selection.start(item) : undefined,
              })
      }
    />
  );
  if (!NativeSongTarget || selection.selecting) return card;
  return (
    <NativeSongTarget
      song={song}
      description={card.props.label}
      onOpen={card.props.onPress}
      onSelect={selection.enabled ? () => selection.start(item) : undefined}
    >
      {card}
    </NativeSongTarget>
  );
}

function Favorites({ home, title, selection }: SectionProps) {
  const { strings } = useLocalisation();
  if (home.favorites === undefined || home.favorites.length === 0) return null;
  return (
    <TitledSection
      title={title}
      action={{ label: strings.home.seeAll, onPress: () => router.push("/library/favorites") }}
      selecting={selection.selecting}
    >
      <MixedSongRows rows={home.favorites} context={FAVORITES_CONTEXT} selection={selection} />
    </TitledSection>
  );
}

function MostPlayedArtists({ title, selection }: SectionProps) {
  const { strings } = useLocalisation();
  const ranking = useMostPlayedOfAllTime();
  // One list per ranking, so the shelf reports its tiles only when the ranking changes.
  const artists = useMemo(() => ranking?.artists.map((entry) => entry.item), [ranking]);
  if (artists === undefined) return <HomeSectionSpace id="most-played-artists" />;
  if (artists.length === 0) return null;
  return (
    <TitledSection
      title={title}
      action={{ label: strings.home.seeAll, onPress: () => openStatsSeeAll("artists", "all") }}
      selecting={selection.selecting}
    >
      <ArtistShelf artists={artists} selection={selection} />
    </TitledSection>
  );
}

/**
 * One of In your orbit's songs as a song card: a tap starts a Magic Queue
 * from it, or with YT Music off plays the grid's Library songs from it
 * (`tapInYourOrbit`); a streamed song shows unavailable then. A long press
 * opens its menu.
 */
function OrbitTile({
  seed,
  size,
  ytMusic,
  onPress,
  selection,
}: {
  seed: MagicQueueSeed<PlayableSongRow>;
  size: number;
  ytMusic: boolean;
  onPress: () => void;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const { title, album } = seed.song;
  const artist = seed.source === "library" ? seed.song.artist : ytSongArtist(seed.song);
  const items = useMemo(
    () =>
      [
        seed.source === "library"
          ? trackItem(seed.song)
          : ytTrackItem(seed.song as import("@/native/waveYtMusic").NativeYtSong),
      ] as const,
    [seed],
  );
  const item = items[0];
  useHomeTiles(selection, items);
  return (
    <SongCard
      overlay
      title={title}
      artist={artist}
      identity={{
        title,
        artist,
        album,
        videoId: seed.source === "library" ? undefined : seed.song.videoId,
      }}
      artworkUri={
        seed.source === "library"
          ? artworkUri(seed.song, "medium")
          : ytMusic
            ? streamedSongCover(seed.song)
            : undefined
      }
      size={size}
      label={ytMusic ? strings.discover.startMagicQueue(title, artist, album) : undefined}
      unavailable={inYourOrbitTileUnavailable(seed, ytMusic)}
      checked={selection.selecting ? selection.isChecked(item) : undefined}
      onPress={() => (selection.selecting ? selection.toggle(item) : onPress())}
      onLongPress={
        selection.selecting
          ? undefined
          : () =>
              seed.source === "library"
                ? openTrackActions(seed.song, {
                    onSelect: selection.enabled ? () => selection.start(item) : undefined,
                  })
                : openYtSongActions(seed.song, {
                    onSelect: selection.enabled ? () => selection.start(item) : undefined,
                  })
      }
    />
  );
}

/**
 * Home's nine most played recent songs as a grid laid out as the Magic Queue's
 * is. Its tiles mount a row a frame (#1440), in a grid held as tall as all of them meanwhile.
 */
function InYourOrbit({ title, selection }: SectionProps) {
  const songs = useInYourOrbit();
  const ytMusic = useYtMusicEnabled();
  const { width, fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(width - grid.margin * 2);
  const count = songs?.length ?? 0;
  const { size, columns, height } = homeSongGrid(available, fontScale, count);
  const shown = useStagedCount(listMounts({ count, perFrame: columns, screen: count }));
  if (songs === undefined) return <HomeSectionSpace id="in-your-orbit" />;
  const ownGrid =
    songs.length === 0 ? null : (
      <View onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}>
        <HomeSongGrid
          columns={columns}
          width={available}
          minHeight={shown < count ? height : undefined}
        >
          {songs.slice(0, shown).map((seed, place) => {
            const key =
              seed.source === "library" ? String(seed.song.id) : ytTrackId(seed.song.videoId);
            return (
              // A place crossfades between its previous and next song.
              <Crossfade key={place} swapKey={key}>
                <OrbitTile
                  seed={seed}
                  size={size}
                  ytMusic={ytMusic}
                  onPress={() => tapInYourOrbit(songs, place)}
                  selection={selection}
                />
              </Crossfade>
            );
          })}
        </HomeSongGrid>
      </View>
    );
  return <OtherOrbitsSection title={title} selection={selection} ownGrid={ownGrid} />;
}

/** Hide the switch while selecting so the checked list stays in sight. */
function HomeSwitch<Id extends string>({
  title,
  segments,
  selected,
  onSelect,
  iconsOnly = false,
}: {
  title: string;
  segments: readonly { id: Id; label: string }[];
  iconsOnly?: boolean;
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  return (
    <View style={{ paddingVertical: CELL, marginBottom: CELL }}>
      <SegmentedControl
        fill
        underline
        iconsOnly={iconsOnly}
        label={title}
        segments={segments}
        selected={selected}
        onSelect={onSelect}
      />
    </View>
  );
}

/** Read and register the ranked playlists only in the section that displays them. */
type PersonalCardProps = {
  selection: HomeSelection;
  shortcut: boolean;
  children: (cards: ReactElement[] | undefined) => ReactNode;
};

function PersonalPlaylists({ selection, shortcut, children }: PersonalCardProps) {
  const playlists = useFromYourLibrary();
  const { cards, items } = usePersonalCards(playlists, selection, shortcut);
  useHomeTiles(selection, items);
  return children(cards);
}

function usePersonalCards(
  playlists: readonly PlaylistRow[] | undefined,
  selection: HomeSelection,
  shortcut: boolean,
) {
  const { strings } = useLocalisation();
  const items = useMemo(() => (playlists ?? []).map(playlistItem), [playlists]);
  const library = playlists?.map((playlist, place) => {
    const item = items[place]!;
    return (
      <PlaylistCard
        key={`playlist:${playlist.id}`}
        name={playlist.name}
        detail={songCount(playlist.trackCount, strings)}
        paths={playlist.thumbPaths}
        shortcut={shortcut}
        size={shortcut ? grid.rowCover : COVER_ROW_TILE}
        checked={selection.selecting ? selection.isChecked(item) : undefined}
        onPress={() =>
          selection.selecting ? selection.toggle(item) : openPlaylist(playlist.id, playlist)
        }
        onLongPress={
          selection.selecting
            ? undefined
            : menuLongPress(() =>
                openPlaylistActions(playlist, {
                  onSelect: selection.enabled ? () => selection.start(item) : undefined,
                }),
              )
        }
      />
    );
  });
  return { cards: library, items };
}

function LibraryPlaylists({ title, selection }: SectionProps) {
  const { strings } = useLocalisation();
  const { firstSources } = useHomeArrangement();
  useReleasesForYouRefresh();
  const cards = useMadeForYouCards();
  const caption = useSmartCaption();
  const smart = (cards ?? []).map((card) => {
    const { title } = madeForYouCardName(card.id, strings);
    const detail = caption(card.id);
    return (
      <PlaylistCard
        key={`smart:${card.id}`}
        name={title}
        label={strings.library.playlistLabel(madeForYouName(card.id, strings), detail)}
        detail={detail}
        paths={card.paths}
        size={COVER_ROW_TILE}
        onPress={() => {
          if (!selection.selecting) openSmartPlaylist(card.id);
        }}
        onLongPress={
          selection.selecting ? undefined : menuLongPress(() => openSmartPlaylistActions(card.id))
        }
      />
    );
  });

  return (
    <PersonalPlaylists selection={selection} shortcut={false}>
      {(personal) => {
        if (!personal?.length && !smart.length)
          return personal === undefined || cards === undefined ? (
            <HomeSectionSpace id="made-for-you" />
          ) : null;
        const library = personal ?? [];
        // Library retains its single cover row and migrated source ordering.
        const tiles = firstSources?.includes("made-for-you")
          ? smart.concat(library)
          : library.concat(smart);
        return (
          <TitledSection title={title} selecting={selection.selecting}>
            <CoverRow recycled>{tiles}</CoverRow>
          </TitledSection>
        );
      }}
    </PersonalPlaylists>
  );
}

const rankingIcons = { songs: IconMusic, albums: IconDisc, artists: IconUser, favorites: IconStar };

function MostPlayed({ title, selection, home, compact }: SectionProps) {
  const { strings } = useLocalisation();
  const ranking = useMostPlayedOfAllTime();
  const { firstSources } = useHomeArrangement();
  const mixes = useContext(ArtistMixesContext);
  const { width, fontScale } = useWindowDimensions();
  const [choice, choose] = useState<keyof typeof rankingIcons>();
  const initial =
    !compact && firstSources?.includes("favorites")
      ? "favorites"
      : firstSources?.includes("most-played-albums")
        ? "albums"
        : firstSources?.includes("most-played-artists")
          ? "artists"
          : "songs";
  const albums = useMemo(
    () => withPlays(compact ? ranking?.albums : ranking?.albums.slice(0, MOST_PLAYED_PREVIEW)),
    [ranking?.albums, compact],
  );
  const artists = useMemo(
    () => withPlays(compact ? ranking?.artists : ranking?.artists.slice(0, MOST_PLAYED_PREVIEW)),
    [ranking?.artists, compact],
  );
  const lists = {
    songs: home.mostPlayed ?? [],
    albums,
    artists,
    favorites: compact ? [] : (home.favorites ?? []),
  };
  const visible = (["songs", "albums", "artists", "favorites"] as const).filter(
    (id) => lists[id].length > 0,
  );
  // Keep a full accessible label even when the four names would be squeezed.
  const iconsOnly = width - grid.margin * 2 < visible.length * CELL * 9 * fontScale;
  const segments = visible.map((id) => ({
    id,
    label: id === "favorites" ? strings.home.sections.favorites : strings.stats.facts[id],
    ...(iconsOnly && { icon: rankingIcons[id] }),
  }));
  const selected = segments.find(({ id }) => id === (choice ?? initial))?.id ?? segments[0]?.id;
  if (!selected)
    return ranking === undefined || (!compact && home.favorites === undefined) ? (
      <HomeSectionSpace id="most-played" />
    ) : null;
  const heading =
    selected === "favorites" && segments.length === 1 ? strings.home.sections.favorites : title;
  const immediate = choice !== undefined;
  // Android clamps the scroll offset as soon as the last section shrinks, even for one frame.
  const rowCount = Math.min(
    MOST_PLAYED_PREVIEW,
    Math.max(...visible.map((id) => lists[id].length)),
  );
  const AlbumRows = compact ? AlbumShelf : MostPlayedAlbumRows;
  const ArtistRows = compact ? ArtistShelf : MostPlayedArtistRows;
  return (
    <TitledSection
      title={heading}
      selecting={selection.selecting}
      action={{
        label: strings.home.seeAll,
        onPress: () =>
          selected === "favorites"
            ? router.push("/library/favorites")
            : openStatsSeeAll(selected, "all"),
      }}
    >
      <MotionSlot>
        {!selection.selecting && segments.length >= 2 && (
          <HomeSwitch
            title={title}
            segments={segments}
            selected={selected}
            onSelect={choose}
            iconsOnly={iconsOnly}
          />
        )}
      </MotionSlot>
      <View style={compact ? undefined : { minHeight: rowCount * twoLineRowHeight(fontScale) }}>
        {selected === "favorites" ? (
          <MixedSongRows
            rows={lists.favorites}
            context={FAVORITES_CONTEXT}
            selection={selection}
            limit={MOST_PLAYED_PREVIEW}
            immediate={immediate}
          />
        ) : selected === "songs" ? (
          compact ? (
            <MostPlayedRows
              rows={lists.songs}
              context={MOST_PLAYED_CONTEXT}
              selection={selection}
            />
          ) : (
            <MixedSongRows
              rows={lists.songs}
              context={MOST_PLAYED_CONTEXT}
              plays={countedPlays}
              selection={selection}
              limit={MOST_PLAYED_PREVIEW}
              immediate={immediate}
            />
          )
        ) : selected === "albums" ? (
          <AlbumRows
            albums={albums}
            detail={(album) => strings.stats.plays(album.countedPlays)}
            selection={selection}
          />
        ) : (
          <ArtistRows
            artists={artists}
            detail={(artist: (typeof artists)[number]) => strings.stats.plays(artist.countedPlays)}
            selection={selection}
            below={(artist) => {
              const mix =
                mixes?.kind === "mixes"
                  ? mixes.mixes.find(
                      (m) => artistPhotoName(m.seed.name) === artistPhotoName(artist.name),
                    )
                  : undefined;
              if (!mix || selection.selecting) return null;
              return (
                <TextButton
                  label={strings.home.recentlyPlayed.mixes.mix!}
                  accessibilityLabel={strings.discover.mixTitle(mix.seed.name)}
                  onPress={() => openDiscoverMix(mix.id)}
                />
              );
            }}
          />
        )}
      </View>
    </TitledSection>
  );
}

/**
 * DJ has its own place in Home's arrangement and is unavailable with YT Music
 * off. Like every section it leaves `SECTION_GAP` above itself.
 */
function Dj() {
  return useYtMusicEnabled() ? (
    <View style={DJ_SECTION}>
      <DjCard />
    </View>
  ) : null;
}

const DJ_SECTION = { marginTop: SECTION_GAP } as const;

const libraryPlaylists = (props: SectionProps) =>
  props.compact ? <LibraryPlaylists {...props} /> : null;

const SECTIONS: Record<HomeSectionId, ComponentType<SectionProps>> = {
  dj: Dj,
  discover: () => null,
  "magic-queue": MagicQueueHomeSection,
  "artist-mixes": ArtistMixesHomeSection,
  "in-your-orbit": InYourOrbit,
  "made-for-you": libraryPlaylists,
  "other-orbits": OtherOrbitsSection,
  "from-your-library": libraryPlaylists,
  "community-playlists": () => null,
  "new-releases": (props) => (props.compact ? <NewReleases {...props} /> : null),
  "upcoming-shows": UpcomingShows,
  "recently-added": ({ home, title, selection, compact }) =>
    home.recentlyAdded !== undefined &&
    home.recentlyAdded.length > 0 && (
      <TitledSection
        title={title}
        selecting={selection.selecting}
        top={compact ? COMPACT_SHELF.top : undefined}
      >
        <AlbumShelf albums={home.recentlyAdded} selection={selection} compact={compact} />
      </TitledSection>
    ),
  "recently-played": ({ home, title, selection }) => (
    <ShelfSlot>
      {home.recentlyPlayed !== undefined && home.recentlyPlayed.length > 0 && (
        <RecentlyPlayedShelf title={title} entries={home.recentlyPlayed} selection={selection} />
      )}
    </ShelfSlot>
  ),
  "most-played": MostPlayed,
  "most-played-albums": MostPlayedAlbums,
  "most-played-artists": MostPlayedArtists,
  favorites: Favorites,
  stats: HomeStats,
};

const INERT_HOME_SELECTION: HomeSelection = {
  enabled: false,
  selecting: false,
  selection: null,
  isChecked: () => false,
  start: () => undefined,
  toggle: () => undefined,
  end: () => undefined,
  set: () => undefined,
  show: () => undefined,
  hide: () => undefined,
};

/**
 * The section [id] of Home's catalogue with its data, or nothing when it has
 * nothing to show. Every section leaves `SECTION_GAP` above itself, so it can
 * sit under any screen's content (Home, or the Library under its rows).
 * [home] is `useHome`'s answer. Memoized: a Home render (its arrangement, the
 * window, the opening state) leaves a section whose props kept their identity alone,
 * and a new [home] redraws only the sections whose slice of it changed (`sameHomeSection`).
 * [compact] is the Library's denser shelf; Home leaves it off.
 */
function HomeSectionShown({
  id,
  home,
  selection = INERT_HOME_SELECTION,
  compact = false,
}: {
  id: HomeSectionId;
  home: HomeContent;
  selection?: HomeSelection;
  compact?: boolean;
}) {
  const { strings } = useLocalisation();
  const hasFollowProvider = useHomeFollowPresence();
  if (!hasFollowProvider && (id === "new-releases" || id === "upcoming-shows"))
    return (
      <HomeFollowProvider>
        <HomeSection id={id} home={home} selection={selection} compact={compact} />
      </HomeFollowProvider>
    );
  if (homeSectionWaiting(id, home)) return <HomeSectionSpace id={id} />;
  const Section = SECTIONS[id];
  return (
    <RenderCost name={`HomeSection(${id})`}>
      <Section
        home={home}
        title={mobileHomeSectionTitle(id, strings)}
        selection={selection}
        compact={compact}
      />
    </RenderCost>
  );
}

// A declaration wrapped apart: the compiler can't build a memo's function that names itself.
export const HomeSection = memo(
  HomeSectionShown,
  (before, after) =>
    before.id === after.id &&
    before.selection === after.selection &&
    before.compact === after.compact &&
    sameHomeSection(after.id, before.home, after.home),
);
