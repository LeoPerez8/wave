import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import IconPlus from "@tabler/icons-react-native/IconPlus";

import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  discoverSongs,
  discoverTrackId,
  MOTION_MS,
  RADIUS,
  relatedPages,
  relatedHeadings,
  relatedRowsThatFit,
  relatedWithoutPlaying,
  type QueueContext,
  type YtArtistCandidate,
} from "@wave/core";
import {
  cloneElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";

import Animated, {
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Crossfade } from "@/motion/Crossfade";
import { MotionPresence } from "@/motion/MotionPresence";
import { rowTransition } from "@/motion/rowTransition";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { ArtistImage } from "@/catalog/ArtistImage";
import { Artwork } from "@/catalog/Artwork";
import { CardTile } from "@/catalog/cards/CardParts";
import { CoverRow } from "@/catalog/CoverRow";
import { CELL, compactRowHeight, grid } from "@/catalog/grid";
import { CompactTrackSkeletons } from "@/catalog/Skeletons";
import { IconButton } from "@/components/IconButton";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { chrome } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { useDragSelectPreview } from "@/library/dragSelectPreview";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { Press } from "@/motion/Press";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { playListedNow } from "@/playback/actions";
import type { PlaybackState } from "@/playback/Player";
import { listedTrackItem, tracksTarget, type ActionItems } from "@/playback/actionTargets";
import { useListSelection } from "@/selection/useListSelection";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  type ListedSong,
} from "@/songs/mixedSongs";
import type { SongRowActions } from "@/songs/SongRow";
import { occurrenceKeys } from "@/songs/songRowState";
import { activeTiming, beginTiming, timingLinkNavigated } from "@/lib/timing";
import { openFollowedArtist } from "@/library/openFollowedArtist";
import { showError } from "@/overlay/alert";
import { useLibraryFinder } from "@/ytmusic/libraryFinder";

import { RelatedCarousel, RelatedHeading, relatedHeadingHeight } from "./RelatedCarousel";
import { RelatedDragArea } from "./RelatedPanel";
import { useRelatedSongs } from "./relatedSongs";
import type { ScreenPages } from "./ScreenPages";
import { closeNowPlayingForLink, failNowPlayingLink } from "./sheet";
import { useBackToStart } from "./useBackToStart";

const NO_SONGS: readonly NativeYtSong[] = [];
const NO_ARTISTS: readonly YtArtistCandidate[] = [];

/** A similar artist's circle: smaller than a shelf's, so the row fits under the songs. */
const ARTIST_TILE = CELL * 14;
/** Its cell at font scale 1, wider than the circle so the name under it stays whole. */
const ARTIST_CELL = CELL * 15;
/** Footnote text's line height at font scale 1. */
const ARTIST_NAME_LINE = 18;

/** Where a related song plays from: Play Now keeps the queue's own context. */
const RELATED: QueueContext = { kind: "related", id: null };

const playNow = (song: ListedSong): void => void playListedNow(song);
/** The + button: the row's own menu's Add to Queue, with its toast, as a swipe elsewhere runs it. */
const addToQueue = (song: ListedSong): void => runMixedSongSwipe(song, "addToQueue");
const titleOf = (song: ListedSong): string =>
  song.source === "library" ? song.track.title : song.song.title;
/** The checked songs, the Library's or streamed, as the selection bar acts on them. */
const relatedTarget = (songs: readonly ListedSong[]): ActionItems =>
  tracksTarget(songs.map(listedTrackItem));

/** The header's drag area reaches the screen's sides; its arrow lines up with the sheet's chevron. */
const HEADER = { marginHorizontal: -grid.margin, paddingHorizontal: grid.margin } as const;
const ARROW = { marginLeft: -12 } as const;
/** The +'s glyph, not its 48dp target, ends at the page's right edge. */
const PLUS = { marginRight: -12 } as const;
/** What the + takes off its row: its 48dp target less what hangs into the margin. */
const PLUS_ROOM = CELL * 6 - 12;
/** Under the songs and the artists, so the last of them clears the screen's bottom edge. */
const BOTTOM = CELL * 2;
const FILLS = { flex: 1 } as const;

/**
 * Now Playing's Related screen, inside its panel (`RelatedPanel`): a one-row
 * header (an arrow, the screen's title over the playing song's, and its cover;
 * a tap or a drag down on it returns to the player), then the songs YouTube Music's
 * Related tab gives for it ([videoId]; null for a song without one, undefined
 * while it isn't known; [findAgain] is Try Again's search for a Library song
 * none was found for, `usePlayingVideoId`), without the playing song in any version (Core's
 * `relatedWithoutPlaying`). A song the Library has lists and plays as the Library's. The list sits
 * clear over Now Playing's colours, its rows compact (`songRowPresentation`). A tap plays it now
 * and keeps Up Next; rows long-press as anywhere and have no swipe actions. A + on each row's right adds the song to the
 * end of the queue as its menu's Add to Queue does; the row and its + stay, so a second tap adds
 * it again. The menu offers Select: while selecting, taps check rows, which show no +, and Now
 * Playing's selection header and bar act on the checked songs; back on the player it ends.
 * Offline or on a failure it says "Couldn't load the related songs" with Try Again. Each song's
 * answer is kept for the session.
 *
 * Not [inUse], it waits out of sight with its loading look or the songs it keeps
 * (`RelatedScreen`): back at their start, and following the Library no more.
 *
 * The songs sit in a carousel of full pages (`RelatedCarousel`), sized by Core's `relatedPages`
 * from the rows that fit after both section headings and the similar artists (`relatedRowsThatFit`),
 * so the artists row under them (left out with none) shows without scrolling. When even 4 rows
 * don't fit with it, pages have 4 and the screen scrolls. Loading shows one page of skeleton rows.
 */
export function RelatedView({
  item,
  videoId,
  findAgain,
  pages,
  inUse,
}: {
  item: NonNullable<PlaybackState["item"]>;
  videoId: string | null | undefined;
  findAgain: () => void;
  pages: ScreenPages;
  inUse: boolean;
}) {
  const { strings } = useLocalisation();
  const { shown, retry } = useRelatedSongs(videoId, findAgain);
  // Out of use the songs stay as they were; the next open finds the Library's again.
  const current = useLibraryFinder(inUse && shown.status === "loaded");
  const [find, setFind] = useState(() => current);
  if (inUse && find !== current) setFind(() => current);
  const answered = shown.status === "loaded" ? shown.answer.songs : NO_SONGS;
  // The playing song in any version (another album's, a live one) isn't related to itself.
  const read = useMemo(
    () =>
      relatedWithoutPlaying(
        item.title === null ? null : { title: item.title, artist: item.artist ?? "" },
        answered,
      ),
    [item.title, item.artist, answered],
  );
  const artists = shown.status === "loaded" ? shown.answer.artists : NO_ARTISTS;
  const songs = useMemo((): readonly ListedSong[] => discoverSongs(read, find), [read, find]);
  const entry = useCallback((song: ListedSong) => mixedSongEntry(song), []);
  // Rows key by song, a second related video of the same Library song by its occurrence.
  const keys = useMemo(() => occurrenceKeys(songs, discoverTrackId), [songs]);
  const keyOf = useCallback((song: ListedSong) => keys.get(song) ?? discoverTrackId(song), [keys]);
  const { fontScale } = useWindowDimensions();
  const rowHeight = compactRowHeight(fontScale);
  // The space under the header, and how much of it the artists row takes once it is laid out.
  const [space, setSpace] = useState<{ width: number; height: number } | null>(null);
  const [artistsHeight, setArtistsHeight] = useState<number | null>(null);
  const measureSpace = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSpace((was) => (was?.width === width && was.height === height ? was : { width, height }));
  }, []);
  const measureArtists = useCallback(
    (event: LayoutChangeEvent) => setArtistsHeight(event.nativeEvent.layout.height),
    [],
  );
  const headings = relatedHeadings(
    shown.status,
    shown.status === "loaded" && songs.length > 0,
    artists.length > 0,
  );
  const under = headings.artists ? artistsHeight : 0;
  // Null until both are measured: the songs wait a frame for it, so they never change pages.
  const fit =
    space === null || under === null
      ? null
      : relatedRowsThatFit(
          space.height - relatedHeadingHeight(fontScale) - under - BOTTOM,
          rowHeight,
        );
  // A cached answer still needs measuring. Only a new answer swaps the content.
  const waiting = shown.status === "loading" || fit === null;
  const reserved = shown.status === "loading" ? fit : null;
  const { pageSize, shown: songsShown } = relatedPages(songs.length, fit ?? 0);
  const paged = useMemo(() => songs.slice(0, songsShown), [songs, songsShown]);
  // Selection in Now Playing: the sheet shows its header and bar, and closing it ends it.
  const listSelection = useListSelection({
    items: paged,
    keyOf,
    target: relatedTarget,
    place: "nowPlaying",
  });
  const { selecting, end } = listSelection;
  const scroll = useRef<ScrollViewInstance>(null);
  useBackToStart(scroll, inUse);
  useDragSelectPreview({
    rows: paged,
    keyOf,
    start: listSelection.start,
    selection: listSelection,
    ready: paged.length > 0,
  });
  // Back on the player or the Queue, the checked rows are out of sight: selection ends.
  const here = pages.screen === "related";
  const reduced = useReducedMotion();
  const moving = here && !reduced;
  useEffect(() => {
    if (!here) end();
  }, [here, end]);
  // Each row's +, kept while the songs and the language stay, so the rows aren't drawn again.
  const pluses = useMemo(
    () =>
      new Map(
        songs.map((song): [ListedSong, ReactNode] => [
          song,
          <IconButton
            key="plus"
            icon={IconPlus}
            tone="secondary"
            style={PLUS}
            label={strings.playbackText.addValueToQueue(titleOf(song))}
            onPress={() => addToQueue(song)}
          />,
        ]),
      ),
    [songs, strings],
  );
  const withPlus = useCallback(
    (row: ReactElement, song: ListedSong): ReactNode =>
      // While selecting a tap checks the row, so its + leaves.
      cloneElement(row as ReactElement<SongRowActions>, {
        accessory: (
          <MotionPresence shown={!selecting} owner={keyOf(song)} space={PLUS_ROOM}>
            {pluses.get(song)}
          </MotionPresence>
        ),
        accessoryWidth: selecting ? 0 : PLUS_ROOM,
      }),
    [pluses, selecting, keyOf],
  );
  return (
    <View className="flex-1">
      <RelatedHeader item={item} pages={pages} covered={selecting} />
      <Crossfade
        active={moving}
        swapKey={
          shown.status === "loaded" && songs.length === 0
            ? "empty"
            : shown.status === "failed"
              ? "failed"
              : "songs"
        }
        duration={MOTION_MS.searchCrossfade}
        style={FILLS}
      >
        {shown.status === "failed" ? (
          <RecommendationsFailed
            message={strings.playbackText.couldntLoadTheRelatedSongs}
            onRetry={retry}
            style={{ paddingTop: CELL * 2 }}
          />
        ) : shown.status === "loaded" && songs.length === 0 ? (
          // A song whose watch page has no Related tab: nothing to read again.
          <View>
            <Text
              accessibilityLiveRegion="polite"
              variant="subheadline"
              tone="secondary"
              style={{ paddingTop: CELL * 2 }}
            >
              {strings.playbackText.couldntLoadTheRelatedSongs}
            </Text>
            {headings.artists && <RelatedArtists artists={artists} inUse={inUse} />}
          </View>
        ) : (
          <HeldScrollView
            ref={scroll}
            className="flex-1"
            // To the screen's sides, so the next page and the artists run off the edge.
            style={{ marginHorizontal: -grid.margin }}
            onLayout={measureSpace}
            showsVerticalScrollIndicator={false}
            // While selecting, the last songs and the artists clear the selection bar.
            contentContainerStyle={{
              paddingHorizontal: grid.margin,
              paddingBottom: selecting ? BOTTOM + chrome.selectionBar + chrome.gap : BOTTOM,
            }}
          >
            <LayoutAnimationConfig skipEntering>
              <Animated.View
                key={shown.status}
                entering={moving ? enterContent : undefined}
                exiting={moving ? leaveContent : undefined}
              >
                {waiting ? (
                  <>
                    <RelatedHeading label={strings.playbackText.songs} />
                    {reserved !== null && <CompactTrackSkeletons count={reserved} />}
                  </>
                ) : (
                  <RelatedCarousel
                    // A new answer, or a new page size, starts on the first page.
                    key={`${keyOf(paged[0]!)}:${pageSize}`}
                    pageSize={pageSize}
                    inUse={inUse}
                    screenWidth={space?.width ?? 0}
                    heading={strings.playbackText.songs}
                    compact
                    data={paged}
                    keyExtractor={keyOf}
                    song={entry}
                    context={RELATED}
                    onPlay={playNow}
                    onMenu={openMixedSongActions}
                    decorateRow={withPlus}
                    selection={listSelection}
                  />
                )}
              </Animated.View>
            </LayoutAnimationConfig>
            <LayoutAnimationConfig skipEntering>
              {headings.artists && (
                <Animated.View
                  layout={moving ? rowTransition : undefined}
                  onLayout={measureArtists}
                  entering={moving ? enterContent : undefined}
                  exiting={moving ? leaveContent : undefined}
                >
                  <RelatedArtists artists={artists} inUse={inUse} />
                </Animated.View>
              )}
            </LayoutAnimationConfig>
          </HeldScrollView>
        )}
      </Crossfade>
    </View>
  );
}

/**
 * Related's one-row header: the arrow, the screen's title over the playing song's, and its cover.
 * A tap or a drag down on it returns to the player. [covered] while a selection's heading lies
 * over it: that is 8dp shorter, so the row hides or its foot would show under it.
 */
function RelatedHeader({
  item,
  pages,
  covered,
}: {
  item: NonNullable<PlaybackState["item"]>;
  pages: ScreenPages;
  covered: boolean;
}) {
  const { strings } = useLocalisation();
  const { send } = pages;
  const from = strings.playbackText.fromSong(item.title ?? strings.playbackText.unknownTitle);
  const reduced = useReducedMotion();
  const inSight = pages.screen === "related";
  const fades = inSight && !reduced;
  const clear = useSharedValue(covered ? 0 : 1);
  useLayoutEffect(() => {
    const to = covered ? 0 : 1;
    clear.set(fades ? withTiming(to, timingConfig(motionDuration(MOTION_MS.tabSwitch))) : to);
  }, [covered, fades, clear]);
  const uncovered = useAnimatedStyle(() => ({ opacity: clear.get() }));
  return (
    <RelatedDragArea pages={pages} style={HEADER}>
      <Animated.View
        className="flex-row items-center"
        style={[{ minHeight: CELL * 8, gap: CELL / 2 }, uncovered]}
        pointerEvents={covered ? "none" : "auto"}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      >
        <IconButton
          icon={IconChevronDown}
          tone="secondary"
          style={ARROW}
          label={strings.playbackText.showPlayer}
          onPress={() => void send({ type: "show", screen: "player" })}
        />
        <Press
          accessibilityRole="button"
          accessibilityLabel={`${strings.playbackText.related}, ${from}`}
          accessibilityHint={strings.playbackText.showPlayer}
          onPress={() => void send({ type: "headerTap" })}
          haptic="selection"
          depth={0.015}
          // The whole row takes the tap, not just the text and the cover.
          className="min-w-0 flex-1 flex-row items-center self-stretch"
          style={{ gap: CELL * 1.5 }}
        >
          <View className="flex-1">
            <Text variant="title3" numberOfLines={1}>
              {strings.playbackText.related}
            </Text>
            <Crossfade active={inSight} swapKey={from}>
              <Text variant="footnote" tone="secondary" numberOfLines={1}>
                {from}
              </Text>
            </Crossfade>
          </View>
          <Crossfade opaque active={inSight} swapKey={item.id}>
            <Artwork uri={item.artworkUri ?? undefined} size={CELL * 5.5} radius={RADIUS.row} />
          </Crossfade>
        </Press>
      </Animated.View>
    </RelatedDragArea>
  );
}

/**
 * Opens the similar artist [artist]'s page as Now Playing's artist line does:
 * the sheet slides away over it, onto the Library's page when the Library
 * has an artist of that name, else their YouTube Music page.
 */
const openRelatedArtist = (artist: YtArtistCandidate): void => {
  beginTiming("artistLink", artist.name);
  closeNowPlayingForLink(() => {
    const timingId = activeTiming()?.id;
    openFollowedArtist({ name: artist.name, ytBrowseId: artist.browseId }).then(
      () => timingLinkNavigated(timingId),
      (error: unknown) => {
        failNowPlayingLink(timingId);
        void showError(currentLocalisation().strings.library.couldntOpenArtist, error);
      },
    );
  });
};

/**
 * The Related tab's similar artists under their heading: a row that scrolls
 * sideways, each artist's photo over their name on up to two lines. A cell
 * widens with the font, so a name stays whole. A tap opens their page;
 * TalkBack reads each as a button with the artist's name.
 */
function RelatedArtists({
  artists,
  inUse,
}: {
  artists: readonly YtArtistCandidate[];
  inUse: boolean;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  useBackToStart(scroll, inUse);
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const cell = Math.round(ARTIST_CELL * Math.max(1, fontScale));
  // Two lines of name, always: the row keeps its height as the song changes, and so do the pages.
  const names = Math.ceil(ARTIST_NAME_LINE * 2 * fontScale);
  // The first circle, not its wider cell, stands on the margin, while its name clears the edge.
  const first = Math.max(-grid.margin, (ARTIST_TILE - cell) / 2);
  return (
    <>
      <RelatedHeading label={strings.playbackText.artists} />
      <View style={{ paddingTop: CELL / 2, marginLeft: first }}>
        <CoverRow gap={CELL / 2} scroll={scroll}>
          {artists.map((artist) => (
            <CardTile
              key={artist.browseId}
              width={cell}
              label={strings.library.artistLabel(artist.name)}
              onPress={() => openRelatedArtist(artist)}
            >
              <View className="items-center" style={{ gap: CELL }}>
                <ArtistImage
                  artist={{
                    name: artist.name,
                    thumbPath: null,
                    artworkPath: null,
                    imageUrl: artist.artworkUrl,
                  }}
                  size={ARTIST_TILE}
                  large
                />
                <Text
                  variant="footnote"
                  numberOfLines={2}
                  style={{ textAlign: "center", minHeight: names }}
                >
                  {artist.name}
                </Text>
              </View>
            </CardTile>
          ))}
        </CoverRow>
      </View>
    </>
  );
}
