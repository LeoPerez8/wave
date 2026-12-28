import { NO_YT_LIBRARY_READS, queueYtLibraryReads } from "@wave/core";
import type { PlaylistRow } from "@wave/client";
import type { CanvasScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { madeUpDownloads } from "./undoScenarios";

async function importing(playlist: PlaylistRow, phase: "offline" | "retry" | "matching") {
  await releaseNoticeSaid();
  const { ytLibraryBatch, ytLibraryBatchPause } = await import("@/library/ytLibraryBatchStore");
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  const batch = queueYtLibraryReads(NO_YT_LIBRARY_READS, [
    {
      playlistId: playlist.id,
      source: "canvas",
      name: playlist.name,
      capped: false,
      favorites: false,
    },
  ]);
  if (phase === "offline") {
    ytLibraryBatchPause.set("offline");
    ytLibraryBatch.set(batch);
    return;
  }
  if (phase === "retry")
    ytLibraryBatch.set({
      ...batch,
      reads: batch.reads.map((read) => ({ ...read, state: "failed" as const })),
    });
  else
    (await import("@/library/importProgress")).showImportProgress(playlist.id, {
      phase: "matching",
    });
  (await import("@/library/routes")).openPlaylist(playlist.id, playlist);
}

export const PROGRESS_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "download-verifying",
    shows: "One song being checked while the next downloads and failures stay available.",
    route: "/settings/downloads",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      const { journal } = await import("@/ytmusic/downloadJournal");
      const jobs = madeUpDownloads(4, 2);
      journal.set(jobs);
      journal.set(jobs.map((job, index) => (index === 3 ? { ...job, phase: "sourceReady" } : job)));
    },
  },
  {
    name: "playlist-import-offline",
    shows: "The playlist batch paused offline with an export still running.",
    route: "/library/playlists",
    target: "playlist",
    open: async (playlist) => {
      await importing(playlist, "offline");
      const { showExportProgress, FAVORITES_EXPORT_ID } = await import("@/library/importProgress");
      showExportProgress(FAVORITES_EXPORT_ID, { phase: "exporting", done: 12, total: 80 });
    },
  },
  {
    name: "playlist-import-matching",
    shows: "An open playlist matching recordings with the Library.",
    route: "/library/playlists",
    target: "playlist",
    open: (playlist) => importing(playlist, "matching"),
  },
  {
    name: "playlist-import-retry",
    shows: "An open playlist with a failed online read and Try Again.",
    route: "/library/playlists",
    target: "playlist",
    open: (playlist) => importing(playlist, "retry"),
  },
];
