import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import IconPlus from "@tabler/icons-react-native/IconPlus";

import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  discoverSongs,
  discoverTrackId,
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
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useWindowDimensions, View, type LayoutChangeEvent } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CardTile } from "@/catalog/cards/CardParts";
import { CoverRow } from "@/catalog/CoverRow";
import { CELL, grid } from "@/catalog/grid";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { IconButton } from "@/components/IconButton";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { chrome } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { HeldScrollView } from "@/motion/HeldScrollLock";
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

import { RelatedCarousel, RelatedHeading } from "./RelatedCarousel";
import { RelatedDragArea } from "./RelatedPanel";
import { useRelatedSongs } from "./relatedSongs";
import type { ScreenPages } from "./ScreenPages";
import { closeNowPlayingForLink, failNowPlayingLink } from "./sheet";
import { Artwork } from "@/catalog/Artwork";
import { Press } from "@/motion/Press";

const NO_SONGS: readonly NativeYtSong[] = [];
const NO_ARTISTS: readonly YtArtistCandidate[] = [];

/** A similar artist's circle: smaller than a shelf's, so the row fits under the songs. */
const ARTIST_TILE = CELL * 10.5;
/** Its column, wider than the circle so the name has room. */
const ARTIST_CELL = CELL * 12.5;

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
/** A section heading: its line and the room around it. */
const HEADING = CELL * 6.5;
/** Prototype only: the canvas marks its sample streams unavailable. */
const SAMPLE = { dimmed: false, disabled: false } as object;
/** Prototype only: the real text goes in the catalogues. */
const fromSong = (title: string): string =>
  currentLocalisation().language === "pt-BR" ? `de ${title}` : `from ${title}`;
/** Under the songs and the artists, so the last of them clears the screen's bottom edge. */
const BOTTOM = CELL * 2;

/**
 * Now Playing's Related screen, inside its panel (`RelatedPanel`): an arrow
 * and the playing song's header (a tap on either, or a drag down on them,
 * returns to the player), then the songs YouTube Music's
 * Related tab gives for it ([videoId]; null for a song without one, undefined
 * while it isn't known; [findAgain] is Try Again's search for a Library song
 * none was found for, `usePlayingVideoId`), without the playing song in any version (Core's
 * `relatedWithoutPlaying`). A song the Library has lists and plays as the Library's. The list sits
 * clear over Now Playing's colours. A tap plays it now and keeps Up Next; rows
 * long-press as anywhere and have no swipe actions. A + on each row's right adds the song to the
 * end of the queue as its menu's Add to Queue does; the row and its + stay, so a second tap adds
 * it again. The menu offers Select: while selecting, taps check rows, which show no +, and Now
 * Playing's selection header and bar act on the checked songs; back on the player it ends.
 * Offline or on a failure it says "Couldn't load the related songs" with Try Again. Each song's
 * answer is kept for the session.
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
}: {
  item: NonNullable<PlaybackState["item"]>;
  videoId: string | null | undefined;
  findAgain: () => void;
  pages: ScreenPages;
}) {
  const { strings } = useLocalisation();
  const { send } = pages;
  const arrowBack = useCallback(() => void send({ type: "show", screen: "player" }), [send]);
  const headerTap = useCallback(() => void send({ type: "headerTap" }), [send]);
  const { shown, retry } = useRelatedSongs(videoId, findAgain);
  const find = useLibraryFinder(shown.status === "loaded");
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
      : relatedRowsThatFit(space.height - HEADING - under - BOTTOM, grid.row);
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
  // Back on the player or the Queue, the checked rows are out of sight: selection ends.
  const here = pages.screen === "related";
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
            // The glyph, not its 48dp target, ends on the margin.
            style={{ marginRight: -CELL * 1.5 }}
            label={strings.playbackText.addValueToQueue(titleOf(song))}
            onPress={() => addToQueue(song)}
          />,
        ]),
      ),
    [songs, strings],
  );
  const withPlus = useCallback(
    (row: ReactElement, song: ListedSong): ReactNode =>
      // While selecting a tap checks the row, so it shows no +.
      selecting
        ? cloneElement(row as ReactElement<SongRowActions>, { compact: true, ...SAMPLE })
        : cloneElement(row as ReactElement<SongRowActions>, {
            compact: true,
            ...SAMPLE,
            accessory: pluses.get(song),
          }),
    [pluses, selecting],
  );
  return (
    <View className="flex-1">
      <RelatedDragArea pages={pages} style={HEADER}>
        <View className="flex-row items-center" style={{ height: CELL * 8, gap: CELL / 2 }}>
          <View style={{ marginLeft: -12 }}>
            <IconButton
              icon={IconChevronDown}
              tone="secondary"
              label={strings.playbackText.showPlayer}
              onPress={arrowBack}
            />
          </View>
          <Press
            accessibilityRole="button"
            accessibilityLabel={strings.playbackText.showPlayer}
            onPress={headerTap}
            haptic="selection"
            depth={0.015}
            className="min-w-0 flex-1 flex-row items-center"
            style={{ gap: CELL * 1.5 }}
          >
            <View className="flex-1">
              <Text variant="title3">{strings.playbackText.related}</Text>
              <Text variant="footnote" tone="secondary" numberOfLines={1}>
                {fromSong(item.title ?? strings.playbackText.unknownTitle)}
              </Text>
            </View>
            <Artwork uri={item.artworkUri ?? undefined} size={CELL * 5.5} radius={RADIUS.row} />
          </Press>
        </View>
      </RelatedDragArea>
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
          {artists.length > 0 && <RelatedArtists artists={artists} />}
        </View>
      ) : (
        <HeldScrollView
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
          {headings.songs && (shown.status === "loading" || fit === null) && (
            <RelatedHeading label={strings.playbackText.songs} />
          )}
          {fit === null || space === null ? null : shown.status === "loading" ? (
            <TrackSkeletons count={fit} trailing="queue" />
          ) : (
            <RelatedCarousel
              // A new answer, or a new page size, starts on the first page.
              key={`${keyOf(paged[0]!)}:${pageSize}`}
              pageSize={pageSize}
              width={space.width - 2 * grid.margin}
              heading={strings.playbackText.songs}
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
          {artists.length > 0 && (
            <View onLayout={measureArtists}>
              {headings.artists && <RelatedHeading label={strings.playbackText.artists} />}
              <RelatedArtists artists={artists} />
            </View>
          )}
        </HeldScrollView>
      )}
    </View>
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
 * The Related tab's similar artists, below the songs' pages: a row that scrolls
 * sideways, each artist's photo over their name. A tap opens their page;
 * TalkBack reads each as a button with the artist's name.
 */
function RelatedArtists({ artists }: { artists: readonly YtArtistCandidate[] }) {
  const { fontScale } = useWindowDimensions();
  const cell = Math.round(ARTIST_CELL * Math.max(1, fontScale));
  return (
    // The first circle, not its wider column, stands on the margin.
    <View style={{ paddingTop: CELL / 2, marginLeft: (ARTIST_TILE - cell) / 2 }}>
      <CoverRow gap={CELL / 2}>
        {artists.map((artist) => (
          <CardTile
            key={artist.browseId}
            width={cell}
            label={artist.name}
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
              <Text variant="footnote" numberOfLines={2} style={{ textAlign: "center" }}>
                {artist.name}
              </Text>
            </View>
          </CardTile>
        ))}
      </CoverRow>
    </View>
  );
}
