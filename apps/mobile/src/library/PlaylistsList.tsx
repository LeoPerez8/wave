import { useRenderCost } from "@/lib/renderCost";
import { LibraryInvites } from "@/collaboration/LibraryInvites";
import { useScreenContent } from "@/lib/screenTiming";
import { useLibraryQueryState } from "./sharedQueries";
import IconPlaylist from "@tabler/icons-react-native/IconPlaylist";
import {
  importProgressLine,
  importRing,
  withinDragGroup,
  type Catalogue,
  type PlaylistLayout,
  type ShownPlaylists,
} from "@wave/core";
import { useCallback, useMemo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ScrollView,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type ScrollViewInstance,
} from "react-native";

import { PlaylistCard, PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { playlistCardRowHeight } from "@/catalog/playlistTileSize";
import { EmptyState } from "@/components/EmptyState";
import { useLargeTitleTop } from "@/components/LargeTitleScreen";
import { useChromeInset } from "@/chrome/chrome";
import { TextButton } from "@/components/TextButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { openPlaylistActions } from "@/playback/ActionsMenu";
import type { ActionItems } from "@/playback/actionTargets";
import { selectableRow } from "@/selection/selectableRow";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";

import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { ArrangeablePlaylists, TILE_GRIP_INSET } from "./ArrangeablePlaylists";
import { FavoritesExportLine } from "./FavoritesExportLine";
import { useShownCollaborations } from "./collaborativePlaylists";
import { ImportBatchLine } from "./ImportBatchLine";
import { openPlaylistImport } from "./importPlaylistLink";
import { useImportProgress } from "./importProgress";
import type { PlaylistRow } from "@wave/client";
import { usePlaylistLayout } from "./playlistLayout";
import { moveShownPlaylist, pinnedPlaylists } from "./playlistOrder";
import { emptyPlaylistRow } from "./playlists";
import { newPlaylist } from "./PlaylistSheets";
import { useShownPlaylists } from "./playlistSort";
import { openPlaylist } from "./routes";
import { songCount } from "./TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { SmartInPlaylists } from "@/madeForYou/SmartInPlaylists";
import { useRenderCount, perfMark } from "@/perf/perf";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useListDownloadProgress } from "@/ytmusic/listDownloadProgress";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import { playlistBrowseTabs, type PlaylistBrowseTab } from "./playlistBrowseTabs";
const PlaylistViewportExperiment =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" &&
  process.env.EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST_VIEWPORT === "1"
    ? (require("./PlaylistViewportExperiment") as typeof import("./PlaylistViewportExperiment"))
        .PlaylistViewportExperiment
    : null;

/** Makes an empty playlist and opens it. */
const createAndOpen = (): void => {
  void newPlaylist().then((created) => {
    if (created !== null) openPlaylist(created.id, emptyPlaylistRow(created.id, created.name));
  });
};

// Keep the control build free of native view registration and extra row subscriptions.
const PlaylistReferenceView =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST === "1"
    ? (require("./PlaylistReferenceView") as typeof import("./PlaylistReferenceView"))
        .PlaylistReferenceView
    : null;

/** The large title's room and the head's (the count and its buttons), at their least. */
const TITLE_ROOM = CELL * 8;
const HEAD_ROOM = CELL * 7;

const keyOf = (playlist: PlaylistRow): string => String(playlist.id);

/** In selection mode the actions act on the checked playlists (their songs, by Core's `groupSongs`). */
const playlistsOf = (playlists: readonly PlaylistRow[]): ActionItems => ({
  kind: "playlist",
  items: playlists,
});

/**
 * Tap opens the playlist; long-press opens its menu, which offers Select.
 * While selecting, taps check and uncheck.
 */
const playlistPress = (playlist: PlaylistRow, selection: ListSelection<PlaylistRow>) =>
  selectableRow(
    playlist,
    selection,
    () => openPlaylist(playlist.id, playlist),
    (options) => openPlaylistActions(playlist, options),
  );

/**
 * Move up and Move down for screen readers, on the playlist at [index] of the
 * [list] on screen, inside its own group (the pinned ones, or the rest): they
 * arrange the list by hand, so under another sort they switch it to Custom from
 * the order shown. None unless
 * [arrangeable] (not while selecting, nor while Find narrows the list).
 */
const moveActions = (
  index: number,
  list: ShownPlaylists<PlaylistRow>,
  arrangeable: boolean,
  strings: Catalogue,
) => {
  if (!arrangeable) return {};
  const moves = (to: number): boolean =>
    to >= 0 && to < list.playlists.length && withinDragGroup(index, to, list.pinnedCount) === to;
  return {
    accessibilityActions: [
      ...(moves(index - 1) ? [{ name: "moveUp", label: strings.playlists.moveUp }] : []),
      ...(moves(index + 1) ? [{ name: "moveDown", label: strings.playlists.moveDown }] : []),
    ],
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      const action = event.nativeEvent.actionName;
      if (action === "moveUp") moveShownPlaylist(list, index, index - 1);
      else if (action === "moveDown") moveShownPlaylist(list, index, index + 1);
    },
  };
};

/**
 * One playlist as [layout] shows it: a row with a small mosaic (list), a tile
 * with its count (grid), or a full-width card (large), each cover plain (no
 * sleeves, unlike Home and Search), a tile's name leaving
 * room for the drag handle over its end. While selecting, it shows a check.
 */
function PlaylistView({
  playlist,
  index,
  list,
  pinned,
  layout,
  tile,
  selection,
  arrangeable,
  collaboration,
}: {
  playlist: PlaylistRow;
  /** Collaborative here: the mark before its count, and whether another device changed it. */
  collaboration?: { readonly unseen: boolean } | undefined;
  /** Its place in the [list] on screen (among what's found while Find narrows it). */
  index: number;
  list: ShownPlaylists<PlaylistRow>;
  /** Pinned to the top of the list: the pin before its count. */
  pinned: boolean;
  /** Whether it can be moved: not while selecting, nor while Find narrows the list. */
  arrangeable: boolean;
  layout: PlaylistLayout;
  /** The cover's side for this layout's tiles. */
  tile: number;
  selection: ListSelection<PlaylistRow>;
}) {
  const { language, strings } = useLocalisation();
  const press = playlistPress(playlist, selection);
  const moves = moveActions(index, list, arrangeable, strings);
  // An importing playlist says what its import is doing instead of its count, and shows a
  // ring over its cover (Core's `importProgressLine`, `importRing`).
  const progress = useImportProgress(playlist.id);
  const download = useListDownloadProgress("playlist", playlist.id);
  const collaborative = collaboration !== undefined;
  const count = songCount(playlist.trackCount, strings);
  const detail =
    download ??
    (progress === null
      ? collaborative
        ? strings.collaborativePage.libraryDetail(count)
        : count
      : importProgressLine(progress, language));
  const ring = importRing(progress);
  const marks = { pinned, collaborative, changed: collaboration?.unseen === true };
  const card =
    layout === "list" ? (
      <PlaylistCardRow
        name={playlist.name}
        detail={detail}
        plainDetail={download !== null || (collaborative && progress === null)}
        paths={playlist.thumbPaths}
        ring={ring}
        sleeves={false}
        {...marks}
        {...press}
        {...moves}
      />
    ) : (
      <PlaylistCard
        name={playlist.name}
        detail={detail}
        paths={playlist.thumbPaths}
        ring={ring}
        size={tile}
        sleeves={false}
        nameInset={TILE_GRIP_INSET}
        {...marks}
        {...press}
        {...moves}
      />
    );
  if (PlaylistReferenceView === null || selection.selecting) return card;
  return (
    <PlaylistReferenceView
      playlist={playlist}
      detail={detail}
      moves={
        moves.accessibilityActions?.map(({ name, label }) => ({
          action: name,
          label,
          onPress: () => moveShownPlaylist(list, index, index + (name === "moveUp" ? -1 : 1)),
        })) ?? []
      }
      onOpen={press.onPress}
      onSelect={() => selection.start(playlist)}
    >
      {card}
    </PlaylistReferenceView>
  );
}

/** The cover's side in [layout]: two columns between the margins, or the full width between them. */
const useTileSize = (layout: PlaylistLayout): number => {
  const { width } = useWindowDimensions();
  const across = width - grid.margin * 2;
  return layout === "grid" ? Math.floor((across - grid.gutter) / 2) : Math.floor(across);
};

/** A row's height in [layout] with [tile] covers, at the font scale: plain covers, no sleeves. */
const rowHeight = (layout: PlaylistLayout, tile: number, fontScale: number): number =>
  layout === "list" ? twoLineRowHeight(fontScale) : playlistCardRowHeight(tile, fontScale, false);

/**
 * The Playlists list (Library › Playlists and the Playlists tab): every
 * playlist in the order picked under Sort by, the pinned ones on top, in
 * the layout picked from the title's long press, with Import Playlists and New Playlist above them
 * whatever the order. Each playlist's handle drags it to a new place, which
 * under another sort switches the list to Custom from the order on screen.
 * Find in Playlists, above them all, narrows the list by name (see
 * `ArrangeablePlaylists`). Personal and smart playlists are separate tabs. While a batch of playlists imports, its line
 * ("Importing playlists · 12 of 80") sits under the field, whatever the query.
 */
export function PlaylistsList({ empty }: { empty: string }) {
  useRenderCount("PlaylistsList");
  useRenderCost("PlaylistsList");
  const { strings } = useLocalisation();
  const [browseTab, setBrowseTab] = useState<PlaylistBrowseTab>("personal");
  const list = useShownPlaylists();
  const { playlists } = list;
  const pins = pinnedPlaylists.useValue();
  const read = useLibraryQueryState("playlists");
  useScreenContent(read === "ready");
  const layout = usePlaylistLayout();
  const bottomInset = useChromeInset();
  const tile = useTileSize(layout);
  const { fontScale } = useWindowDimensions();
  const titleTop = useLargeTitleTop();
  const selection = useListSelection({ items: playlists, keyOf, target: playlistsOf });
  const endSelection = selection.end;
  const selectBrowseTab = useCallback(
    (tab: PlaylistBrowseTab) => {
      endSelection();
      setBrowseTab(tab);
    },
    [endSelection],
  );
  const smartScroll = useRef<ScrollViewInstance>(null);
  useTabScrollToTop(smartScroll);
  useLayoutEffect(() => {
    if (process.env.EXPO_PUBLIC_WAVE_PERF === "1" && selection.selecting)
      perfMark("playlist.selected");
  }, [selection.selecting]);
  const header = useMemo(
    () => (
      <PlaylistsHeader
        count={playlists.length}
        selected={browseTab}
        onSelect={selectBrowseTab}
        footer={<FavoritesExportLine />}
      />
    ),
    [playlists.length, browseTab, selectBrowseTab],
  );
  const lead = useMemo(() => <ImportBatchLine />, []);
  const collaborations = useShownCollaborations();
  const renderPlaylist = useCallback(
    (playlist: PlaylistRow, index: number, arrangeable: boolean) => (
      <PlaylistView
        playlist={playlist}
        index={index}
        list={list}
        pinned={pins.includes(playlist.id)}
        layout={layout}
        tile={tile}
        selection={selection}
        arrangeable={arrangeable}
        collaboration={collaborations.get(playlist.id)}
      />
    ),
    [list, pins, layout, tile, selection, collaborations],
  );

  if (browseTab === "smart") {
    return (
      <ScrollView
        ref={smartScroll}
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <PlaylistBrowseHeader selected={browseTab} onSelect={selectBrowseTab} />
        <SmartInPlaylists
          layout={layout}
          tile={tile}
          selecting={false}
          empty={
            <EmptyState
              icon={IconPlaylist}
              title={strings.library.nothingHereYet}
              message={strings.playlists.noSmartPlaylists}
            />
          }
        />
      </ScrollView>
    );
  }

  if (playlists.length === 0 && read !== "ready")
    return (
      <View>
        <View style={{ paddingHorizontal: grid.margin }}>
          <PlaylistBrowseHeader selected={browseTab} onSelect={selectBrowseTab} />
        </View>
        <LibraryReadFeedback queryKey="playlists" state={read} list="playlists" />
      </View>
    );

  if (playlists.length === 0) {
    return (
      <View style={{ paddingHorizontal: grid.margin }}>
        <PlaylistBrowseHeader selected={browseTab} onSelect={selectBrowseTab} />
        <EmptyState
          icon={IconPlaylist}
          title={strings.playlists.noPlaylists}
          message={empty}
          action={
            <View>
              <PlaylistsActions />
              <FavoritesExportLine />
            </View>
          }
        />
      </View>
    );
  }

  // Internal viewport candidate. It stays opt-in until Find, selection, drag ordering,
  // artwork and accessibility parity have been verified on the reference device.
  if (PlaylistViewportExperiment && (layout === "list" || layout === "grid")) {
    return (
      <View className="flex-1">
        <PlaylistViewportExperiment
          collaborations={collaborations}
          selection={selection}
          header={header}
          lead={lead}
          list={list}
          layout={layout}
          onOpen={(playlist) => openPlaylist(playlist.id, playlist)}
          onSelect={(playlist) => selection.start(playlist)}
        />
      </View>
    );
  }

  return (
    <ArrangeablePlaylists
      // A new layout lays the list out afresh: its cells change size and shape.
      key={layout}
      list={list}
      layout={layout}
      tile={tile}
      rowHeight={rowHeight(layout, tile, fontScale)}
      above={titleTop + TITLE_ROOM + HEAD_ROOM}
      selecting={selection.selecting}
      header={header}
      lead={lead}
      renderPlaylist={renderPlaylist}
    />
  );
}

/**
 * Library › Playlists' head: how many playlists there are, with Import
 * Playlists and New Playlist beside it while all three fit the width. When
 * they don't, the two buttons go together onto their own line under the
 * count, side by side, still labelled (as Search's Library | Online toggle).
 * Under them, [footer] (Favorites' export line).
 */
function PlaylistsHeader({
  count,
  footer,
  selected,
  onSelect,
}: {
  count: number;
  footer: ReactNode;
  selected: PlaylistBrowseTab;
  onSelect: (tab: PlaylistBrowseTab) => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingBottom: CELL }}>
      <PlaylistBrowseHeader selected={selected} onSelect={onSelect} />
      <View className="flex-row flex-wrap items-center" style={{ columnGap: CELL * 3 }}>
        <View style={{ flexGrow: 1 }}>
          <CatalogLine>{strings.playlists.playlistCount(count)}</CatalogLine>
        </View>
        <PlaylistsActions />
      </View>
      {footer}
    </View>
  );
}

/** Invitations stay above the personal/smart switch in either view. */
function PlaylistBrowseHeader({
  selected,
  onSelect,
}: {
  selected: PlaylistBrowseTab;
  onSelect: (tab: PlaylistBrowseTab) => void;
}) {
  const { strings } = useLocalisation();
  const labels = {
    personal: strings.playlists.personalTab,
    smart: strings.playlists.smartTab,
  };
  return (
    <View style={{ paddingBottom: CELL }}>
      <LibraryInvites />
      <SegmentedControl
        role="tab"
        fill
        label={strings.tabs.playlists}
        selected={selected}
        onSelect={onSelect}
        segments={playlistBrowseTabs(labels)}
      />
    </View>
  );
}

/**
 * Import Playlists (From a Link or From Files; with YT Music off, M3U files
 * at once) and New Playlist, side by side.
 */
function PlaylistsActions() {
  const ytMusic = useYtMusicEnabled();
  const { strings } = useLocalisation();
  return (
    <View className="flex-row flex-wrap items-center" style={{ columnGap: CELL * 3 }}>
      <TextButton
        label={strings.playlists.importPlaylists}
        opensMenu={ytMusic}
        onPress={openPlaylistImport}
        style={{ flexShrink: 0 }}
      />
      <TextButton
        label={strings.playlists.newPlaylist}
        opensMenu
        onPress={createAndOpen}
        style={{ flexShrink: 0 }}
      />
    </View>
  );
}
