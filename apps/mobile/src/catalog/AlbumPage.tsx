import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import {
  MOTION_MS,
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
import { rowTransition } from "@/motion/rowTransition";
import Animated, {
  type LayoutAnimationFunction,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useCallback, useMemo, useState, useRef, useLayoutEffect, type ReactElement } from "react";
import { View } from "react-native";

import { AlbumBackCover, type BackCoverArtist } from "@/catalog/AlbumBackCover";
import { grid } from "@/catalog/grid";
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
import type { NativeYtSong } from "@/native/waveYtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { albumArtworkTag } from "@/motion/sharedArtwork";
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

/** One clock per read, shared by the rows staged over the following frames.
 * A recycled cell joins at the current opacity, never starting another fade. */
function useAlbumRows(items: readonly Item[]) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  const [batch, setBatch] = useState(() => ({ items, added: new Set<string>() }));
  if (items !== batch.items) {
    const previous = new Set(batch.items.map(itemKey));
    const added = new Set(items.map(itemKey).filter((key) => !previous.has(key)));
    // Saving the first disc layout publishes the same tracks again.
    setBatch({
      items,
      added: added.size === 0 && items.length === previous.size ? batch.added : added,
    });
  }
  const previous = useRef(batch.added);
  useLayoutEffect(() => {
    const changed = previous.current !== batch.added;
    previous.current = batch.added;
    if (!changed || reduced || batch.added.size === 0) {
      opacity.set(1);
      return;
    }
    opacity.set(0);
    opacity.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch))));
  }, [batch.added, reduced, opacity]);
  // Legend owns the positions outside the song view. Keep its animated
  // container installed across reads, including when animations are removed.
  const moveRow = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return reduced ? { initialValues: {}, animations: {} } : rowTransition(frame);
    },
    [reduced],
  );
  const decorateRow = useCallback(
    (row: ReactElement, item: Item) => (
      <Animated.View style={batch.added.has(itemKey(item)) ? { opacity } : undefined}>
        {row}
      </Animated.View>
    ),
    [batch.added, opacity],
  );
  return { decorateRow, moveRow };
}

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
      </View>
    </CompactTitleFrame>
  );
}

function AlbumSongs({ model, sharedAlbumId }: { model: AlbumPageModel; sharedAlbumId?: number }) {
  const { strings } = useLocalisation();
  const { context, credit, head, quiet } = model;
  const songs = model.songs ?? NO_SONGS;
  const items = useMemo(() => albumPageItems(songs), [songs]);
  const { decorateRow, moveRow } = useAlbumRows(items);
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

  return (
    <SongList
      {...listProps}
      ref={list}
      className="flex-1"
      stagedRows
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
      ListHeaderComponent={
        <CompactTitleHead>
          {/* With nothing known and nothing read, the quiet state stands alone. */}
          {!(quietInPlace && head === undefined) && (
            <AlbumBackCover
              title={head?.title}
              artworkUri={head?.artworkUri}
              artist={head?.artist ?? null}
              sharedTransitionTag={
                sharedAlbumId === undefined ? undefined : albumArtworkTag(sharedAlbumId)
              }
              furniture={model.info}
              loading={headLoading}
              download={loading ? null : listDownloadAction(model.download.button)}
              progress={model.download}
              onPlay={headLoading || quietInPlace ? null : play}
            />
          )}
          {quietInPlace && <QuietState offline={quiet.reason === "offline"} retry={quiet.retry} />}
        </CompactTitleHead>
      }
      ListFooterComponent={
        loading || model.songs === undefined || model.reading ? (
          <TrackSkeletons leading="number" />
        ) : quiet !== null && !quietInPlace ? (
          <QuietFooter line={quietLine(quiet.reason, strings)} retry={quiet.retry} />
        ) : null
      }
    />
  );
}
