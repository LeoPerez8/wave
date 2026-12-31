import IconStack2 from "@tabler/icons-react-native/IconStack2";
import {
  albumPageItems,
  discHeadText,
  ytTrackId,
  type AlbumCredit,
  type AlbumPageItem,
  type AlbumPageSong,
  type Catalogue,
  type QueueContext,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useCallback, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { useAlbumLanding } from "@/catalog/albumLanding";
import { useAlbumOpening } from "@/catalog/albumOpening";
import { AlbumBackCover, type BackCoverArtist } from "@/catalog/AlbumBackCover";
import { grid } from "@/catalog/grid";
import { useFootSwap } from "@/catalog/footSwap";
import { QuietFooter } from "@/catalog/QuietFooter";
import { QuietState } from "@/catalog/QuietState";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { useChromeInset } from "@/chrome/chrome";
import {
  CompactTitleFrame,
  CompactTitleHead,
  useCompactTitleTopList,
} from "@/components/CompactTitle";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { openDiscActions } from "@/library/DiscActions";
import { useDragSelectPreview } from "@/library/dragSelectPreview";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { FlightFade } from "@/motion/FlightFade";
import { usePageFlight } from "@/motion/pageFlight";
import { useRowArrivals } from "@/motion/rowArrivals";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playPage } from "@/playback/actions";
import {
  listedTrackItem,
  trackItemKey,
  tracksTarget,
  type TrackItem,
} from "@/playback/actionTargets";
import { usePlayPage } from "@/playback/hooks";
import { dragRowsThrough } from "@/selection/dragRows";
import { useDragSelect } from "@/selection/useDragSelect";
import { useListSelection } from "@/selection/useListSelection";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  songSelection,
  type ListedSong,
} from "@/songs/mixedSongs";
import { SongList } from "@/songs/SongList";
import type { SongListEntry } from "@/songs/songListSources";
import { listDownloadAction, type YtListDownload } from "@/ytmusic/YtSongList";

/** A song of an album's page, the Library's or streamed (Core's `AlbumPageSong`). */
export type AlbumSong = AlbumPageSong<NativeYtSong, SongRow>;

type Item = AlbumPageItem<NativeYtSong, SongRow>;

/** What the album's head shows once anything is known: from the tapped tile while it loads. */
export interface AlbumPageHead {
  readonly title: string;
  readonly artworkUri: string | undefined;
  readonly artist: BackCoverArtist | null;
}

/** Why the album, or what it reads online, couldn't be read, and what asks again (null: nothing). */
export interface AlbumPageQuiet {
  readonly reason: "offline" | "failed" | "notFound";
  readonly retry: (() => void) | null;
}

/**
 * An album as its page draws it, whatever it was read from (docs/spec.md, Album page): every
 * reader (the Library's, YouTube Music's) fills this in, and the page never asks which.
 */
export interface AlbumPageModel {
  /** Loading: nothing read yet but what the tapped tile knew ([head]); gone: left the Library. */
  readonly status: "loading" | "loaded" | "gone";
  readonly head: AlbumPageHead | undefined;
  /** The page-top gradient's cover (`PageTopGradient`): a local cover path, or the playing song's. */
  readonly cover: string | null | "loading" | undefined;
  /**
   * The info line (Core's `albumInfoLine`); null until known. Play and Shuffle come with it: a
   * press before the songs are read plays them once they are (`usePlayPage`).
   */
  readonly info: string | null;
  /** The credit a one-line row matches (Core's `albumPageCredit`). */
  readonly credit: AlbumCredit | undefined;
  /** Its songs in release order; undefined until read. */
  readonly songs: readonly AlbumSong[] | undefined;
  /** More songs on their way (YouTube Music's joining in): skeleton rows after the songs. */
  readonly reading: boolean;
  readonly quiet: AlbumPageQuiet | null;
  readonly context: QueueContext;
  readonly download: YtListDownload;
}

const NO_SONGS: readonly AlbumSong[] = [];

/** What a row checks while selecting: its song; a disc head checks nothing. */
const selectedOf = (item: Item): TrackItem | null =>
  item.type === "disc" ? null : listedTrackItem(item.entry.song);

/** Drag-select's rows: keyed by the song each selects, the disc heads passed over. */
const DRAG_ROWS = dragRowsThrough(selectedOf, trackItemKey);

const songKey = (song: ListedSong): string =>
  song.source === "library" ? String(song.track.id) : ytTrackId(song.song.videoId);

const itemKey = (item: Item): string =>
  item.type === "disc" ? `disc-${item.disc}` : songKey(item.entry.song);

const lengthOf = (song: ListedSong): number | null =>
  song.source === "library" ? song.track.durationMs : song.song.durationMs;

/** The quiet line under the songs about what couldn't be read online. */
const quietLine = (reason: AlbumPageQuiet["reason"], { library }: Catalogue): string =>
  reason === "notFound"
    ? library.notFoundOnline
    : reason === "offline"
      ? library.offlineLibraryOnly
      : library.noAnswerTryLater;

/**
 * The Album page, one for every album (docs/spec.md, Album page): its back cover
 * (`AlbumBackCover`), then its songs by disc and number, a song credited exactly as the album on
 * one line. While it loads, what the opener knew stays, with skeletons for the rest;
 * when it couldn't be read, a quiet state with Try Again takes the songs' place, or a quiet line
 * under them when only what it reads online is missing.
 */
export function AlbumPage({
  model,
  sharedAlbumId,
}: {
  model: AlbumPageModel;
  sharedAlbumId?: number;
}) {
  const { strings } = useLocalisation();
  return (
    <CompactTitleFrame title={model.head?.title}>
      <View className="flex-1 bg-background">
        <PageTopGradient cover={model.cover} />
        <ScreenHeader />
        <Crossfade swapKey={model.status === "gone" ? "gone" : "album"} style={{ flex: 1 }}>
          {model.status === "gone" ? (
            <View style={{ paddingHorizontal: grid.margin }}>
              <EmptyState
                icon={IconStack2}
                title={strings.library.gone.album}
                message={strings.library.filesGone}
              />
            </View>
          ) : (
            <AlbumSongs model={model} sharedAlbumId={sharedAlbumId} />
          )}
        </Crossfade>
      </View>
    </CompactTitleFrame>
  );
}

/**
 * The part of the player's flight in which the words come: once the page's ground covers the screen
 * the closing player uncovers, whose words would be read through them.
 */
const WORDS_COME = [0.5, 0.85] as const;

function AlbumSongs({ model, sharedAlbumId }: { model: AlbumPageModel; sharedAlbumId?: number }) {
  const { strings } = useLocalisation();
  const { context, credit, head, quiet } = model;
  const songs = model.songs ?? NO_SONGS;
  const items = useMemo(() => albumPageItems(songs), [songs]);
  const { arrivalOf, moveRow } = useRowArrivals(items, itemKey);
  const { flight, settle } = useAlbumLanding(context);
  // Only that of a page it opens: one open already has its words in sight.
  const opener = usePageFlight();
  const { rows: openingRows, styleOf, release } = useAlbumOpening(items, itemKey, flight);
  const decorateRow = useCallback(
    (row: ReactNode, item: Item) => {
      const key = itemKey(item);
      return <Animated.View style={arrivalOf(key) ?? styleOf(key)}>{row}</Animated.View>;
    },
    [arrivalOf, styleOf],
  );
  const onScrollBeginDrag = useCallback(() => {
    settle();
    release();
  }, [settle, release]);
  const listed = useMemo(() => songs.map((entry) => entry.song), [songs]);
  const play = usePlayPage(model.songs === undefined ? undefined : listed, context);
  const bottomInset = useChromeInset();
  const { list, listProps, scroll, scrollRef } = useCompactTitleTopList();
  const selectable = useMemo(() => listed.map(listedTrackItem), [listed]);
  const listSelection = useListSelection({
    items: selectable,
    keyOf: trackItemKey,
    target: tracksTarget,
  });
  const discAlbum = useMemo(
    () => ({ title: head?.title ?? "", artworkUri: head?.artworkUri, context }),
    [head?.title, head?.artworkUri, context],
  );
  const source = useCallback(
    (item: Item): SongListEntry => {
      if (item.type === "disc") {
        const text = discHeadText(
          item.disc,
          item.songs.map((entry) => ({ durationMs: lengthOf(entry.song) })),
          strings.library,
        );
        return {
          source: {
            kind: "discHeader",
            key: itemKey(item),
            label: text.line,
            spokenLabel: text.spoken,
            menuLabel: item.songs.length === 0 ? undefined : text.options,
          },
        };
      }
      // A song credited exactly as the album shows on one line (Core's `oneLine`).
      return mixedSongEntry(item.entry.song, {
        leading: { kind: "trackNumber", number: item.entry.number ?? undefined },
        album: credit,
      });
    },
    [strings, credit],
  );
  const rowSelection = useMemo(() => songSelection(listSelection, selectedOf), [listSelection]);
  // Drag-select (A3): no spine here, so only the edges scroll during a drag; a drag passes
  // over the disc heads, which are never checked.
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data: items,
    ...DRAG_ROWS,
    selection: listSelection,
  });
  useDragSelectPreview({
    rows: items,
    keyOf: DRAG_ROWS.keyOf,
    start: rowSelection.start,
    selection: listSelection,
    ready: model.songs !== undefined && items.length > 0,
  });
  const loading = model.status === "loading";
  const headLoading = loading && model.info === null;
  // Nothing to list and nothing coming: the quiet state takes the songs' place.
  const quietInPlace = quiet !== null && songs.length === 0 && !loading;

  const coming = loading || model.songs === undefined || model.reading;
  const line = quiet === null || quietInPlace ? undefined : quietLine(quiet.reason, strings);
  const ends = useFootSwap(
    coming ? `coming:${items.length}` : line,
    coming ? (
      <TrackSkeletons leading="number" />
    ) : line !== undefined ? (
      <QuietFooter line={line} retry={quiet?.retry ?? null} />
    ) : null,
    <CompactTitleHead>
      <>
        {/* With nothing known and nothing read, the quiet state stands alone. */}
        {!(quietInPlace && head === undefined) && (
          <AlbumBackCover
            title={head?.title}
            flight={flight}
            artworkUri={head?.artworkUri}
            artist={head?.artist ?? null}
            transitionKey={sharedAlbumId === undefined ? undefined : `album:${sharedAlbumId}`}
            furniture={model.info}
            loading={headLoading}
            download={loading ? null : listDownloadAction(model.download.button)}
            progress={model.download}
            onPlay={headLoading || quietInPlace ? null : play}
          />
        )}
        {quietInPlace && <QuietState offline={quiet.reason === "offline"} retry={quiet.retry} />}
      </>
    </CompactTitleHead>,
  );

  return (
    <FlightFade flight={opener} window={WORDS_COME} fills>
      <SongList
        {...listProps}
        ref={list}
        className="flex-1"
        stagedRows
        openingRows={openingRows}
        onScrollBeginDrag={onScrollBeginDrag}
        data={items}
        itemLayoutAnimation={moveRow}
        decorateRow={decorateRow}
        extraData={decorateRow}
        keyExtractor={itemKey}
        song={source}
        context={context}
        selection={rowSelection}
        dragSelect={dragSelect}
        onPlay={(item) => {
          if (item.type === "song") void playPage(listed, item.index, context);
        }}
        onMenu={(item, options) => {
          if (item.type === "disc")
            openDiscActions(
              discAlbum,
              item.disc,
              item.songs.map((entry) => entry.song),
            );
          else openMixedSongActions(item.entry.song, options);
        }}
        onSongSwipe={(item, shown) => {
          if (item.type === "song") runMixedSongSwipe(item.entry.song, shown);
        }}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={ends.head}
        ListFooterComponent={ends.foot}
      />
    </FlightFade>
  );
}
