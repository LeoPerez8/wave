import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { libraryQueryHasContent } from "./sharedQueries";
import IconFileImport from "@tabler/icons-react-native/IconFileImport";
import IconPlaylist from "@tabler/icons-react-native/IconPlaylist";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import {
  ICON,
  importProgressLine,
  importRing,
  type Catalogue,
  type PlaylistLayout,
} from "@wave/core";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  Text as RNText,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from "react-native";

import { PlaylistCard, PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { playlistCardRowHeight } from "@/catalog/playlistTileSize";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { textStyle } from "@/components/textVariants";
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
import { moveShownPlaylist } from "./playlistOrder";
import { emptyPlaylistRow } from "./playlists";
import { newPlaylist } from "./PlaylistSheets";
import { useSortedPlaylists } from "./playlistSort";
import { openPlaylist, prefetchPlaylist } from "./routes";
import { songCount } from "./TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { useRenderCount } from "@/perf/perf";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useListDownloadProgress } from "@/ytmusic/listDownloadProgress";

/** Makes an empty playlist and opens it. */
const createAndOpen = (): void => {
  void newPlaylist().then((created) => {
    if (created !== null) openPlaylist(created.id, emptyPlaylistRow(created.id, created.name));
  });
};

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
    () => prefetchPlaylist(playlist.id, playlist),
  );

/**
 * Move up and Move down for screen readers, on the playlist at [index] of
 * [ids] (the list's order on screen): they arrange the list by hand, so under
 * another sort they switch it to Custom from the order shown. None unless
 * [arrangeable] (not while selecting, nor while Find narrows the list).
 */
const moveActions = (
  index: number,
  ids: readonly number[],
  arrangeable: boolean,
  strings: Catalogue,
) => {
  if (!arrangeable) return {};
  return {
    accessibilityActions: [
      ...(index > 0 ? [{ name: "moveUp", label: strings.playlists.moveUp }] : []),
      ...(index < ids.length - 1 ? [{ name: "moveDown", label: strings.playlists.moveDown }] : []),
    ],
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      const action = event.nativeEvent.actionName;
      if (action === "moveUp") moveShownPlaylist(ids, index, index - 1);
      else if (action === "moveDown") moveShownPlaylist(ids, index, index + 1);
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
  ids,
  layout,
  tile,
  selection,
  arrangeable,
  collaboration,
}: {
  playlist: PlaylistRow;
  /** Collaborative here: the mark before its count, and whether another device changed it. */
  collaboration?: { readonly unseen: boolean } | undefined;
  /** Its place in the list: an index of [ids], the order on screen. */
  index: number;
  ids: readonly number[];
  /** Whether it can be moved: not while selecting, nor while Find narrows the list. */
  arrangeable: boolean;
  layout: PlaylistLayout;
  /** The cover's side for this layout's tiles. */
  tile: number;
  selection: ListSelection<PlaylistRow>;
}) {
  const { language, strings } = useLocalisation();
  const press = playlistPress(playlist, selection);
  const moves = moveActions(index, ids, arrangeable, strings);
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
  const marks = { collaborative, changed: collaboration?.unseen === true };
  if (layout === "list") {
    return (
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
    );
  }
  return (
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
}

/** The cover's side in [layout]: two columns between the margins, or the full width between them. */
const useTileSize = (layout: PlaylistLayout): number => {
  const { width } = useWindowDimensions();
  const across = width - grid.margin * 2;
  return layout === "grid" ? Math.floor((across - grid.gutter) / 2) : Math.floor(across);
};

/** A row's height in [layout] with [tile] covers, at the font scale: plain covers, no sleeves. */
const rowHeight = (layout: PlaylistLayout, tile: number, fontScale: number): number =>
  layout === "list" ? grid.row : playlistCardRowHeight(tile, fontScale, false);

/**
 * The Playlists list (Library › Playlists and the Playlists tab): every
 * playlist in the order picked under Sort by, in the layout picked from the
 * title's long press, with Import Playlists and New Playlist above them
 * whatever the order. Each playlist's handle drags it to a new place, which
 * under another sort switches the list to Custom from the order on screen.
 * Find in Playlists, above them all, narrows the list by name (see
 * `ArrangeablePlaylists`). While a batch of playlists imports, its line
 * ("Importing playlists · 12 of 80") sits under the field, whatever the query.
 */
export function PlaylistsList({ empty }: { empty: string }) {
  useRenderCount("PlaylistsList");
  useRenderCost("PlaylistsList");
  const { strings } = useLocalisation();
  const playlists = useSortedPlaylists();
  useScreenContent(libraryQueryHasContent("playlists"));
  const layout = usePlaylistLayout();
  const tile = useTileSize(layout);
  const { fontScale } = useWindowDimensions();
  const selection = useListSelection({ items: playlists, keyOf, target: playlistsOf });
  const ids = useMemo(() => playlists.map((playlist) => playlist.id), [playlists]);
  const collaborations = useShownCollaborations();
  const renderPlaylist = useCallback(
    (playlist: PlaylistRow, index: number, arrangeable: boolean) => (
      <PlaylistView
        playlist={playlist}
        index={index}
        ids={ids}
        layout={layout}
        tile={tile}
        selection={selection}
        arrangeable={arrangeable}
        collaboration={collaborations.get(playlist.id)}
      />
    ),
    [ids, layout, tile, selection, collaborations],
  );

  if (playlists.length === 0 && !libraryQueryHasContent("playlists"))
    return <LibraryReadFeedback queryKey="playlists" list="playlists" />;

  if (playlists.length === 0) {
    return (
      <View style={{ paddingHorizontal: grid.margin }}>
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

  return (
    <ArrangeablePlaylists
      // A new layout lays the list out afresh: its cells change size and shape.
      key={layout}
      playlists={playlists}
      layout={layout}
      tile={tile}
      rowHeight={rowHeight(layout, tile, fontScale)}
      selecting={selection.selecting}
      header={<PlaylistsHeader count={playlists.length} footer={<FavoritesExportLine />} />}
      lead={<ImportBatchLine />}
      renderPlaylist={renderPlaylist}
    />
  );
}

/** The space between the header's count and its buttons, and between the two buttons as text. */
const HEADER_GAP = CELL * 3;

/** The label role a text button uses when left out (Body 500), for measuring its width. */
const BUTTON_LABEL = textStyle("body", { weight: 500, tone: "none" });

/** Each piece's width as text, measured off screen: the count and the two labels. */
type HeaderWidths = { readonly count: number; readonly import: number; readonly create: number };

/**
 * Library › Playlists' header: how many playlists there are, with Import
 * Playlists and New Playlist on the right, always on one line. When the three
 * texts don't fit the width, the buttons become icons; the count truncates
 * only if even that is too wide. Below them, [footer] (Favorites' export line).
 */
function PlaylistsHeader({ count, footer }: { count: number; footer: ReactNode }) {
  const { strings } = useLocalisation();
  const label = strings.playlists.playlistCount(count);
  const [room, setRoom] = useState(0);
  const [widths, setWidths] = useState<Partial<HeaderWidths>>({});
  const measure = (key: keyof HeaderWidths) => (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    setWidths((known) => (known[key] === width ? known : { ...known, [key]: width }));
  };
  const needed =
    widths.count !== undefined && widths.import !== undefined && widths.create !== undefined
      ? widths.count + widths.import + widths.create + HEADER_GAP * 2
      : 0;
  const compact = room > 0 && needed > room;
  return (
    <View style={{ paddingBottom: CELL }}>
      <View
        className="flex-row items-center"
        style={{ columnGap: HEADER_GAP }}
        onLayout={(event) => setRoom(event.nativeEvent.layout.width)}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <CatalogLine>{label}</CatalogLine>
        </View>
        <PlaylistsActions compact={compact} />
      </View>
      {footer}
      <View
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="items-start"
        style={{ position: "absolute", left: 0, top: 0, opacity: 0 }}
      >
        <View onLayout={measure("count")}>
          <CatalogLine>{label}</CatalogLine>
        </View>
        <RNText
          numberOfLines={1}
          className={BUTTON_LABEL.className}
          style={BUTTON_LABEL.style}
          onLayout={measure("import")}
        >
          {strings.playlists.importPlaylists}
        </RNText>
        <RNText
          numberOfLines={1}
          className={BUTTON_LABEL.className}
          style={BUTTON_LABEL.style}
          onLayout={measure("create")}
        >
          {strings.playlists.newPlaylist}
        </RNText>
      </View>
    </View>
  );
}

/**
 * Import Playlists (From a Link or From Files; with YT Music off, M3U files
 * at once) and New Playlist, side by side: as text, or as icons when [compact].
 */
function PlaylistsActions({ compact = false }: { compact?: boolean }) {
  const ytMusic = useYtMusicEnabled();
  return (
    <PlaylistsButtons
      compact={compact}
      importOpensMenu={ytMusic}
      onImport={openPlaylistImport}
      onNewPlaylist={createAndOpen}
    />
  );
}

/** How far an icon's 48dp target reaches past its 24dp glyph on each side. */
const ICON_OVERHANG = (48 - ICON.button.size) / 2;

/**
 * Import Playlists (opening a card of sources when [importOpensMenu]) and New
 * Playlist, side by side. As icons ([compact]) the last glyph's edge meets the
 * margin, as a label's does.
 */
function PlaylistsButtons({
  compact,
  importOpensMenu,
  onImport,
  onNewPlaylist,
}: {
  compact: boolean;
  importOpensMenu: boolean;
  onImport: () => void;
  onNewPlaylist: () => void;
}) {
  const { strings } = useLocalisation();
  if (compact) {
    return (
      <View className="flex-row items-center" style={{ marginRight: -ICON_OVERHANG }}>
        <IconButton
          icon={IconFileImport}
          label={strings.playlists.importPlaylists}
          opensMenu={importOpensMenu}
          onPress={onImport}
        />
        <IconButton
          icon={IconPlus}
          label={strings.playlists.newPlaylist}
          opensMenu
          onPress={onNewPlaylist}
        />
      </View>
    );
  }
  return (
    <View
      className="flex-row flex-wrap items-center"
      style={{ columnGap: HEADER_GAP, flexShrink: 0 }}
    >
      <TextButton
        label={strings.playlists.importPlaylists}
        opensMenu={importOpensMenu}
        onPress={onImport}
        style={{ flexShrink: 0 }}
      />
      <TextButton
        label={strings.playlists.newPlaylist}
        opensMenu
        onPress={onNewPlaylist}
        style={{ flexShrink: 0 }}
      />
    </View>
  );
}
