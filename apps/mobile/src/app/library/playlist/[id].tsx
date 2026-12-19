import {
  largeCoverRadius,
  playlistStatusLine,
  tryAgainSearches,
  ytLibraryReadView,
} from "@wave/core";
import { playlistSongSetting, usePlaylistSongSort } from "@/library/playlistSongSetting";
import { orderPlaylistEntries, PlaylistSongSortButton } from "@/library/playlistSongSort";
import { usePlaylistDates } from "@/library/usePlaylistDates";
import { releaseStatus } from "@/library/releaseDates";
import { useScreenContent } from "@/lib/screenTiming";
import { useRenderCost } from "@/lib/renderCost";
import { useLocalisation } from "@/localisation/localisation";
import IconDots from "@tabler/icons-react-native/IconDots";
import {
  listDuration,
  playlistDownloadOrigin,
  playlistSongsLine,
  playlistStatusDetailsOffered,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";

import { CELL, grid } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { LineWithActions, PlayShuffle } from "@/catalog/PlayShuffle";
import { CompactTitleMark } from "@/components/CompactTitle";
import { IconButton } from "@/components/IconButton";
import { PERF_ENABLED, perfMark, useRenderCount } from "@/perf/perf";
import { openPlaylistActions } from "@/playback/ActionsMenu";
import { useScreenSettled } from "@/lib/screenTiming";
import { playlistOpened } from "@/library/backgroundFill";
import {
  CollaborativeMembers,
  PrivateCopyNotice,
  useShownCollaborations,
  useCollaborativePage,
  usePrivateCopyNotice,
} from "@/library/collaborativePlaylists";
import { DetailFrame } from "@/library/DetailFrame";
import { usePlaylist } from "@/library/hooks";
import { LibraryStore } from "@/library/LibraryStore";
import { type PlaylistEntryRow, type PlaylistRow } from "@wave/client";
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import { ImportCoverRing } from "@/library/ImportCoverRing";
import { ImportProgressLine } from "@/library/ImportProgressLine";
import { PlaylistImportLine, usePlaylistImportView } from "@/library/PlaylistImportLine";
import { useImportProgress } from "@/library/importProgress";
import { PlaylistItems, playPlaylistEntries } from "@/library/PlaylistItems";
import { parseId, useKnownRow } from "@/library/routes";
import { appRuntime } from "@/library/runtime";
import { songCount } from "@/library/TrackList";
import { UnavailableTryAgain } from "@/library/UnavailableEntry";
import { useTryingAgain } from "@/library/tryAgainUnavailable";
import { YtLibraryReadLine } from "@/library/YtLibraryReadLine";
import { useYtLibraryBatch } from "@/library/ytLibraryImport";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";
import { useYtPlaylistDownloadButton } from "@/ytmusic/YtSongList";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { presentOverlay } from "@/overlay/overlay";
import { openCollaboration } from "@/collaboration/routes";
import { openPlaylistCoverCard } from "@/library/PlaylistCoverCard";
import { Press } from "@/motion/Press";

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];

/** What the screen shows: the playlist, and its songs once they are read. */
interface Shown {
  readonly playlist: PlaylistRow;
  /** Undefined until the songs are read; the header doesn't wait for them. */
  readonly items: readonly PlaylistEntryRow[] | undefined;
}

// oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
const readPlaylist = (id: number) => LibraryStore.use((store) => store.getPlaylist(id));

function PlaylistHead({
  shown,
  collaboration,
}: {
  shown: Shown;
  /** The playlist is collaborative: its members under its name. */
  collaboration: CollaborativePlaylist | undefined;
}) {
  const { language, strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const { playlist, items } = shown;
  const sortId = playlist.syncId ?? String(playlist.id);
  const cover = width - grid.margin * 2;
  const context = { kind: "playlist", id: String(playlist.id) } as const;
  // The whole list, its YT Music entries streamed, while YT Music is on (`playPlaylistEntries`).
  const play = (shuffle: boolean) => {
    if (items !== undefined) {
      playPlaylistEntries(items, undefined, context, { shuffle, ownEntries: true });
      return;
    }
    // Tapped before the songs were read: read them now.
    void appRuntime.runPromise(readPlaylist(playlist.id)).then((detail) => {
      if (detail !== null && detail.items.length > 0)
        playPlaylistEntries(
          orderPlaylistEntries(detail.items, playlistSongSetting(sortId).get()),
          undefined,
          context,
          { shuffle, ownEntries: true },
        );
    });
  };
  // Its YT Music entries download into the Library (Core's `ytPlaylistDownload`), from the
  // three-dots menu; the page shows the progress line.
  const origin = useMemo(
    () => playlistDownloadOrigin({ id: playlist.id, name: playlist.name }),
    [playlist.id, playlist.name],
  );
  const download = useYtPlaylistDownloadButton(items ?? NO_ENTRIES, origin);
  const importProgress = useImportProgress(playlist.id);
  const status = releaseStatus.useValue()[playlist.id];
  const releaseSort = usePlaylistSongSort(sortId);
  const release = releaseSort.key === "releaseDate" ? status : undefined;
  const count = items?.length ?? playlist.trackCount;
  const copyNotice = usePrivateCopyNotice(playlist.id);
  const ytMusic = useYtMusicEnabled();
  const ytRead = ytLibraryReadView(useYtLibraryBatch(), playlist.id, language);
  const hasUnavailableTryAgain =
    ytMusic && items !== undefined && tryAgainSearches(items).length > 0;
  const statuses = {
    importProgress: importProgress !== null,
    downloadProgress: download.progress !== null,
    ytMusicRead: ytRead !== null,
    unavailableTryAgain: hasUnavailableTryAgain,
    releaseDates: release !== undefined,
    privateCopyNotice: copyNotice,
  };
  const statusKind = playlistStatusLine(statuses);
  // The details card lists them all, with an import's result and a running Try Again besides.
  const importResult = usePlaylistImportView(playlist.id) !== null;
  const tryingAgain = useTryingAgain(playlist.id) && ytMusic;
  const detailsOffered = playlistStatusDetailsOffered({ ...statuses, importResult, tryingAgain });
  // Every entry counts, and the line says how many can't play (Core's `playlistSongsLine`).
  const furniture =
    count === 0
      ? songCount(0, strings)
      : `${playlistSongsLine(playlist.trackCount, playlist.unavailableCount, language)} · ${listDuration(playlist.durationMs, strings.library) ?? strings.library.minutes(1)}`;
  const menu = (
    <IconButton
      icon={IconDots}
      label={strings.playlists.playlistActions}
      opensMenu
      onPress={() =>
        openPlaylistActions(playlist, {
          extraEntries: detailsOffered
            ? [
                {
                  action: "playlistStatus",
                  label: strings.playlists.statusDetails,
                  onPress: () =>
                    void presentOverlay<void>({
                      label: strings.playlists.statusDetails,
                      dismissed: undefined,
                      render: (finish) => (
                        <PlaylistStatusDetails
                          playlistId={playlist.id}
                          items={items}
                          release={release}
                          download={download}
                          copyNotice={copyNotice}
                          finish={() => finish(undefined)}
                        />
                      ),
                    }),
                },
              ]
            : [],
        })
      }
    />
  );
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={strings.playlists.playlistImage}
        haptic="selection"
        depth={0.02}
        opensMenu
        onPress={() => openPlaylistCoverCard(playlist)}
      >
        <Mosaic paths={playlist.artworkPaths} size={cover} radius={largeCoverRadius(cover)} />
        <ImportCoverRing playlistId={playlist.id} cover={cover} />
      </Press>
      <View style={{ gap: CELL / 2 }}>
        <CompactTitleMark>
          <Text variant="title1" accessibilityRole="header">
            {playlist.name}
          </Text>
        </CompactTitleMark>
        {collaboration !== undefined && (
          <CollaborativeMembers
            collaboration={collaboration}
            onPress={() => openCollaboration(playlist.id)}
          />
        )}
        <LineWithActions actions={menu}>
          <Text variant="catalog" tone="secondary" tabular>
            {furniture}
          </Text>
        </LineWithActions>
        {statusKind === "releaseDates" && release && (
          <Text variant="footnote" tone="secondary">
            {release.offline
              ? strings.playlists.releaseOffline
              : strings.playlists.releaseProgress(release.done, release.total)}
          </Text>
        )}
        {statusKind === "unavailableTryAgain" && (
          <UnavailableTryAgain playlistId={playlist.id} items={items} />
        )}
        {statusKind === "downloadProgress" && <DownloadProgressLine download={download} />}
        {statusKind === "importProgress" && <ImportProgressLine playlistId={playlist.id} />}
        {statusKind === "ytMusicRead" && <YtLibraryReadLine playlistId={playlist.id} />}
        {statusKind === "privateCopyNotice" && (
          <Text variant="footnote" tone="secondary">
            {strings.collaborativePage.privateCopyTitle}
          </Text>
        )}
      </View>
      {count > 0 && <PlayShuffle onPlay={() => play(false)} onShuffle={() => play(true)} />}
    </View>
  );
}

/** All playlist statuses stay available from its three-dots card when one has the head line. */
function PlaylistStatusDetails({
  playlistId,
  items,
  release,
  download,
  copyNotice,
  finish,
}: {
  playlistId: number;
  items: readonly PlaylistEntryRow[] | undefined;
  release: { readonly offline: boolean; readonly done: number; readonly total: number } | undefined;
  download: { readonly progress: string | null; readonly group: string | null };
  copyNotice: boolean;
  finish: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={{ gap: CELL * 2, paddingTop: CELL, paddingBottom: CELL }}>
      {release && (
        <Text variant="footnote" tone="secondary">
          {release.offline
            ? strings.playlists.releaseOffline
            : strings.playlists.releaseProgress(release.done, release.total)}
        </Text>
      )}
      <UnavailableTryAgain playlistId={playlistId} items={items} />
      <DownloadProgressLine download={download} />
      <ImportProgressLine playlistId={playlistId} />
      <PlaylistImportLine playlistId={playlistId} />
      <YtLibraryReadLine playlistId={playlistId} />
      {copyNotice && <PrivateCopyNotice playlistId={playlistId} />}
      <View className="flex-row justify-end">
        <TextButton label={strings.imports.ok} onPress={finish} />
      </View>
    </View>
  );
}

function NoSongs() {
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingTop: CELL * 3, gap: CELL / 2 }}>
      <Text variant="title3">{strings.playlists.noSongsYet}</Text>
      <Text variant="subheadline" tone="secondary">
        {strings.playlists.addSongsHint}
      </Text>
    </View>
  );
}

/**
 * A playlist: its mosaic, name and length, Play / Shuffle, then its songs in
 * order (drag the grip to reorder, swipe left to remove). Opened from a list
 * that knows the playlist, the header is there on the first frame and the
 * songs follow once read.
 */
export default function PlaylistScreen() {
  useRenderCount("PlaylistScreen");
  // Its songs arriving render it from its read, not its route: named apart from "untimed" (#2399).
  useRenderCost("PlaylistScreen");
  const { strings } = useLocalisation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlistId = parseId(id);
  const rawDetail = usePlaylist(playlistId);
  const sort = usePlaylistSongSort(rawDetail?.playlist.syncId ?? String(playlistId));
  const releaseDates = usePlaylistDates(sort.key === "releaseDate" ? rawDetail?.items : undefined);
  const detail = useMemo(
    () =>
      rawDetail == null || sort.key === "custom"
        ? rawDetail
        : {
            ...rawDetail,
            items: orderPlaylistEntries(
              rawDetail.items,
              sort,
              releaseDates?.dates,
              releaseDates?.typed,
            ),
          },
    [rawDetail, sort, releaseDates],
  );
  useScreenContent(detail !== undefined);
  useLayoutEffect(() => {
    // The benchmark has one distinct cached answer per row. This marks the sorted React
    // commit, which can come well after the route and still precedes Android presentation.
    if (
      PERF_ENABLED &&
      releaseDates &&
      detail?.items.length &&
      Object.keys(releaseDates.dates).length === detail.items.length
    )
      perfMark("playlist.releaseAll");
  }, [releaseDates, detail]);
  const known = useKnownRow("playlist", playlistId);
  const settled = useScreenSettled();
  // The background fill goes on with the playlist opened last, after its content settles.
  useEffect(() => {
    if (playlistId >= 0) playlistOpened(playlistId, settled);
  }, [playlistId, settled]);
  const shown: Shown | null | undefined =
    detail === undefined && known !== undefined ? { playlist: known, items: undefined } : detail;
  // A collaborative playlist: its members, who added each song, its own pull.
  const collaboration = useShownCollaborations().get(playlistId);
  useCollaborativePage(playlistId, collaboration);
  return (
    <DetailFrame
      detail={shown}
      noun="playlist"
      actions={({ playlist, items }) =>
        (items?.length ?? playlist.trackCount) > 0 && (
          <PlaylistSongSortButton id={playlist.syncId ?? String(playlist.id)} />
        )
      }
      compactTitle={({ playlist }) => playlist.name}
      cover={({ playlist }) => playlist.artworkPaths[0] ?? null}
      goneMessage={strings.playlists.deleted}
    >
      {({ playlist, items }) => (
        <PlaylistItems
          key={playlist.id}
          playlistId={playlist.id}
          canAddSongs={playlistId > 0}
          customOrder={sort.key === "custom"}
          releaseDates={releaseDates}
          items={items}
          members={collaboration?.members}
          header={<PlaylistHead shown={{ playlist, items }} collaboration={collaboration} />}
          empty={<NoSongs />}
        />
      )}
    </DetailFrame>
  );
}
