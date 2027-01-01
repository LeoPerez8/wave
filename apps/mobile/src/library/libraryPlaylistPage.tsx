import { MotionSlot } from "@/motion/MotionSlot";
import { playlistStatusLine, tryAgainSearches, ytLibraryReadView } from "@wave/core";
import { playlistSongSetting, usePlaylistSongSort } from "@/library/playlistSongSetting";
import { orderPlaylistEntries } from "@/library/playlistSongSort";
import { usePlaylistDates } from "@/library/usePlaylistDates";
import { releaseStatus } from "@/library/releaseDates";
import { useScreenContent, useScreenSettled } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  keepSame,
  listDuration,
  playlistAbilities,
  playlistDownloadOrigin,
  playlistSongsLine,
  playlistStatusDetailsOffered,
  type DownloadOrigin,
  type PlaylistAbilities,
  type QueueContext,
} from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";

import { CELL, grid } from "@/catalog/grid";
import { PlaylistHead } from "@/catalog/PlaylistHead";
import type { PlaylistPageModel } from "@/catalog/PlaylistPage";
import { PERF_ENABLED, perfMark } from "@/perf/perf";
import { openPlaylistActions } from "@/playback/ActionsMenu";
import { playlistOpened } from "@/library/backgroundFill";
import {
  CollaborativeMembers,
  PrivateCopyNotice,
  useShownCollaborations,
  useCollaborativePage,
  usePrivateCopyNotice,
} from "@/library/collaborativePlaylists";
import { usePlaylist } from "@/library/hooks";
import { LibraryStore } from "@/library/LibraryStore";
import { type PlaylistEntryRow, type PlaylistRow } from "@wave/client";
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import { ImportCoverRing } from "@/library/ImportCoverRing";
import { ImportProgressLine } from "@/library/ImportProgressLine";
import { PlaylistImportLine, usePlaylistImportView } from "@/library/PlaylistImportLine";
import { useImportProgress } from "@/library/importProgress";
import { playPlaylistEntries } from "@/library/PlaylistItems";
import { useKnownRow } from "@/library/routes";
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

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];

/** What a play from the playlist [id] names as its source. */
const playlistContext = (id: number): QueueContext => ({ kind: "playlist", id: String(id) });

/** What the playlist's song sort is kept under. */
const sortIdOf = (playlist: PlaylistRow): string => playlist.syncId ?? String(playlist.id);

/** What the screen shows: the playlist, and its songs once they are read. */
interface Shown {
  readonly playlist: PlaylistRow;
  /** Undefined until the songs are read; the header doesn't wait for them. */
  readonly items: readonly PlaylistEntryRow[] | undefined;
}

// oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
const readPlaylist = (id: number) => LibraryStore.use((store) => store.getPlaylist(id));

/** Playlist [id]'s release-date lookup while it runs and its sort ([sortId]) shows the dates. */
const useReleaseProgress = (id: number, sortId: string) => {
  const status = releaseStatus.useValue()[id];
  return usePlaylistSongSort(sortId).key === "releaseDate" ? status : undefined;
};

function LibraryPlaylistHead({
  shown,
  abilities,
  collaboration,
}: {
  shown: Shown;
  abilities: PlaylistAbilities;
  /** The playlist is collaborative: its members under its name. */
  collaboration: CollaborativePlaylist | undefined;
}) {
  const { language, strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const { playlist, items } = shown;
  const sortId = sortIdOf(playlist);
  const cover = width - grid.margin * 2;
  const context = playlistContext(playlist.id);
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
          orderPlaylistEntries(detail.items, playlistSongSetting(sortId).get()).items,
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
  const release = useReleaseProgress(playlist.id, sortId);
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
  const openMenu = () => {
    openPlaylistActions(playlist, {
      extraEntries: detailsOffered
        ? [
            {
              action: "playlistStatus" as const,
              label: strings.playlists.statusDetails,
              onPress: () =>
                void presentOverlay<void>({
                  label: strings.playlists.statusDetails,
                  dismissed: undefined,
                  render: (finish) => (
                    <PlaylistStatusDetails
                      playlistId={playlist.id}
                      sortId={sortId}
                      origin={origin}
                      finish={() => finish(undefined)}
                    />
                  ),
                }),
            },
          ]
        : [],
    });
  };
  const statusLine = (
    <View style={{ marginTop: -CELL / 2 }}>
      <MotionSlot swapKey={statusKind ?? undefined}>
        {statusKind !== null && (
          <View style={{ paddingTop: CELL / 2 }}>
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
        )}
      </MotionSlot>
    </View>
  );
  // The Playlist page's head, as a YT Music playlist's (`PlaylistHead`).
  return (
    <PlaylistHead
      model={{
        cover: { kind: "mosaic", paths: playlist.artworkPaths, small: playlist.thumbPaths },
        onCoverPress: abilities.changeImage ? () => openPlaylistCoverCard(playlist) : undefined,
        coverOverlay: <ImportCoverRing playlistId={playlist.id} cover={cover} />,
        title: playlist.name,
        members: (
          <View style={{ marginTop: -CELL / 2 }}>
            <MotionSlot>
              {collaboration !== undefined && (
                <View style={{ paddingTop: CELL / 2 }}>
                  <CollaborativeMembers
                    collaboration={collaboration}
                    onPress={() => openCollaboration(playlist.id)}
                  />
                </View>
              )}
            </MotionSlot>
          </View>
        ),
        furniture,
        onMenu: openMenu,
        status: statusLine,
        play: count > 0 ? play : null,
      }}
    />
  );
}

/**
 * All playlist statuses stay available from its three-dots card when one has the head line. The
 * card is drawn outside the page, so it follows each status itself.
 */
function PlaylistStatusDetails({
  playlistId,
  sortId,
  origin,
  finish,
}: {
  playlistId: number;
  sortId: string;
  origin: DownloadOrigin;
  finish: () => void;
}) {
  const { strings } = useLocalisation();
  const items = usePlaylist(playlistId)?.items;
  const release = useReleaseProgress(playlistId, sortId);
  const download = useYtPlaylistDownloadButton(items ?? NO_ENTRIES, origin);
  const copyNotice = usePrivateCopyNotice(playlistId);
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

// A settlement change alone belongs to this child. On a shared commit React runs child
// effects first, so leave the notification for the reader, after its query and content
// effects and before collaboration. Only committed renders take part.
type ReaderCommit = { settled?: boolean };

function PlaylistVisit({ onChange }: { onChange: (settled: boolean) => void }) {
  const settled = useScreenSettled();
  useEffect(() => {
    onChange(settled);
  }, [onChange, settled]);
  return null;
}

/**
 * The Library's reader of the Playlist page: the playlist [playlistId], which Wave owns (alone or
 * with its members), in the order its song sort shows. Opened from a list that knows the
 * playlist, its head is there on the first frame and the songs follow once read.
 */
export const useLibraryPlaylistPage = (playlistId: number) => {
  const rawDetail = usePlaylist(playlistId);
  const sort = usePlaylistSongSort(rawDetail?.playlist.syncId ?? String(playlistId));
  const releaseDates = usePlaylistDates(sort.key === "releaseDate" ? rawDetail?.items : undefined);
  const { detail, spine } = useMemo(() => {
    if (rawDetail == null || sort.key === "custom") return { detail: rawDetail, spine: undefined };
    const ordered = orderPlaylistEntries(
      rawDetail.items,
      sort,
      releaseDates?.dates,
      releaseDates?.typed,
    );
    return { detail: { ...rawDetail, items: ordered.items }, spine: ordered.spine };
  }, [rawDetail, sort, releaseDates]);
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
  const reader = useRef<ReaderCommit | null>({});
  const onSettlement = useCallback(
    (settled: boolean) => {
      if (playlistId >= 0) {
        if (reader.current) reader.current.settled = settled;
        else playlistOpened(playlistId, settled);
      }
    },
    [playlistId],
  );
  useEffect(() => {
    const settled = reader.current?.settled;
    reader.current = null;
    if (settled !== undefined) playlistOpened(playlistId, settled);
    // Passive cleanups precede all passive setups. Suspense can replay layout effects
    // alone on thaw, so only prepare for the next reader effect in its own cleanup.
    return () => {
      reader.current = {};
    };
  });
  const readRow = detail?.playlist;
  // The list's own row while the read says the same, so the head isn't drawn again for its songs.
  const row = useMemo(
    () => (known === undefined || readRow === undefined ? readRow : keepSame(known, readRow)),
    [known, readRow],
  );
  const shown: Shown | null | undefined =
    detail === undefined && known !== undefined
      ? { playlist: known, items: undefined }
      : detail && row && { playlist: row, items: detail.items };
  // A collaborative playlist: its members, who added each song, its own pull.
  const collaboration = useShownCollaborations().get(playlistId);
  useCollaborativePage(playlistId, collaboration);
  const context = useMemo((): QueueContext => playlistContext(playlistId), [playlistId]);
  const abilities = playlistAbilities(collaboration === undefined ? "owned" : "collaborative");
  const playlist = shown?.playlist;
  const items = shown?.items;
  const model: PlaylistPageModel = {
    id: String(playlistId),
    gone: shown === null,
    title: playlist?.name,
    cover: shown === undefined ? "loading" : (playlist?.artworkPaths[0] ?? null),
    sortId:
      playlist !== undefined && (items?.length ?? playlist.trackCount) > 0
        ? sortIdOf(playlist)
        : null,
    abilities,
    playlistId,
    context,
    head:
      playlist === undefined ? null : (
        <LibraryPlaylistHead
          shown={{ playlist, items }}
          abilities={abilities}
          collaboration={collaboration}
        />
      ),
    // One known to be empty says so at once.
    entries: items ?? (playlist?.trackCount === 0 ? NO_ENTRIES : undefined),
    provisional: items === undefined || rawDetail?.incomplete === true,
    omittedKeys: rawDetail?.omittedKeys,
    customOrder: sort.key === "custom",
    sort: `${sort.key}:${sort.descending}`,
    releaseDates,
    spine,
    members: collaboration?.members,
    // Read from the phone: never a skeleton that its songs would then replace.
    skeletons: null,
    emptyNote: true,
    restLine: null,
    quiet: null,
  };
  return { model, visit: <PlaylistVisit onChange={onSettlement} /> };
};
