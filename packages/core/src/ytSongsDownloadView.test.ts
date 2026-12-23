import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  favoritesDownload,
  favoritesDownloadView,
  missingSongJobId,
  seededRandom,
  unsearchedSongJob,
  ytAlbumDownloadView,
  ytDownloadsFromJournal,
  ytPlaylistDownload,
  ytPlaylistDownloadView,
  ytSongsDownload,
} from "./index.ts";
import { listDownloadLine } from "./listDownloadProgress.ts";
import { ytDownloadStatuses } from "./ytDownloads.ts";
import type {
  AppLanguage,
  FavoritesDownloadEntry,
  YtDownloadJournalJob,
  YtDownloadJournalPhase,
  YtSong,
} from "./index.ts";

const song = (videoId: string, title = `Song ${videoId}`): YtSong => ({
  videoId,
  title,
  artists: ["Artist"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const PHASES: readonly YtDownloadJournalPhase[] = [
  "queued",
  "preparing",
  "transferring",
  "sourceReady",
  "awaitingPublication",
  "completed",
  "failed",
  "cancelled",
];

/** Few names, so a list repeats songs, and different songs share a title or a whole recording. */
const randomCase = (next: () => number) => {
  const below = (count: number) => Math.floor(next() * count);
  const chance = (odds: number) => next() < odds;
  const listed = () => ({
    title: `Title ${below(4)}`,
    artists: ["Artist"],
    album: chance(0.5) ? null : "Album",
    durationMs: 200_000,
    artworkUrl: null,
  });
  const streamed = () => {
    const n = below(8);
    return song(`v${n}`, `Title ${n % 4}`);
  };
  const path = () => `/Music/${below(4)}.mp3`;
  const libraryOdds = next();
  const kinds = 1 + below(5);
  const entries = Array.from({ length: below(10) }, (): FavoritesDownloadEntry => {
    switch (below(kinds)) {
      case 0:
        return { source: "stream", song: streamed() };
      case 1:
        return { source: "library", track: { id: below(4), path: path() } };
      case 2:
        return { source: "unsearched", song: listed() };
      case 3:
        return { source: "unavailable", song: { ...listed(), reason: "notFound" } };
      default:
        return { source: "library", track: { id: below(4), path: null } };
    }
  });
  const journal = () =>
    Array.from({ length: below(7) }, (): YtDownloadJournalJob => {
      const asked = [
        streamed(),
        unsearchedSongJob(listed()),
        song(missingSongJobId(below(4)), "Missing"),
      ][below(3)]!;
      const phase = PHASES[below(PHASES.length)]!;
      return {
        id: asked.videoId,
        song: asked,
        phase,
        ...(chance(0.2)
          ? { aliases: [chance(0.5) ? streamed() : unsearchedSongJob(listed())] }
          : {}),
        ...(chance(0.1) ? { resumed: true } : {}),
        ...(chance(0.1) ? { waitingForWifi: true } : {}),
        ...(phase === "completed" && chance(0.8)
          ? { acknowledged: true, saved: { path: path() } }
          : {}),
        ...(phase === "completed" && chance(0.1) ? { importFailure: "failed" as const } : {}),
      };
    });
  const owned = new Set(
    [
      ...Array.from({ length: 8 }, (_, n) => `v${n}`),
      ...entries.flatMap((entry) =>
        entry.source === "unsearched" || entry.source === "unavailable"
          ? [unsearchedSongJob(entry.song).videoId]
          : [],
      ),
    ].filter(() => chance(libraryOdds)),
  );
  return {
    entries,
    journals: [journal(), journal(), journal()],
    inLibrary: ({ videoId }: YtSong) => owned.has(videoId),
    paused: chance(0.3),
    language: chance(0.5) ? ("en" as const) : ("pt-BR" as const),
  };
};

interface Lists {
  readonly toDownload: readonly unknown[];
  readonly toRetry: readonly unknown[];
  readonly toCancel: readonly unknown[];
}

/** The entries a list offers as its download requests decide them: a tap has to find what the view offers. */
const offered = (
  lists: Lists,
  line: string | null,
  [download, cancel]: readonly [string, string],
) => [
  ...(lists.toDownload.length > 0 ? [download] : []),
  ...(lists.toRetry.length > 0 && line === null ? ["retryFailed"] : []),
  ...(lists.toCancel.length > 0 ? [cancel] : []),
];

/**
 * What a list's page showed before the view was built without its requests (#2695): the
 * reference the view must match. [entries] as the playlist's rule took them.
 */
const oldView = (
  entries: readonly FavoritesDownloadEntry[],
  jobs: readonly YtDownloadJournalJob[],
  inLibrary: (song: YtSong) => boolean,
  shown: { readonly language: AppLanguage; readonly paused: boolean },
  [download, cancel]: readonly [string, string],
) => {
  const downloads = ytDownloadsFromJournal(jobs);
  const statusOf = ytDownloadStatuses(downloads);
  const saved = downloads.jobs.flatMap(({ status }) =>
    status.kind === "done" ? [status.path] : [],
  );
  const listed = entries.flatMap((entry) => {
    if (entry.source === "library") return [];
    const one = entry.source === "stream" ? entry.song : unsearchedSongJob(entry.song);
    const status = statusOf(one.videoId);
    return entry.source === "unavailable" && status === null
      ? []
      : [{ kind: status?.kind, status, missing: !inLibrary(one) }];
  });
  const landed = entries.filter(
    (entry) => entry.source === "library" && saved.includes(entry.track.path ?? ""),
  ).length;
  const waiting = listed.some(({ kind }) => kind === "queued" || kind === "downloading");
  const onItsWay = waiting || listed.some(({ kind }) => kind === "saving");
  const toDownload = listed.some(
    ({ kind, missing }) => missing && (kind === undefined || kind === "done"),
  );
  const toRetry = listed.some(({ kind, missing }) => missing && kind === "failed");
  return {
    actions: [
      ...(toDownload ? [download] : []),
      ...(toRetry && !onItsWay ? ["retryFailed"] : []),
      ...(waiting ? [cancel] : []),
    ],
    line: listDownloadLine(
      listed.map(({ status }) => status),
      landed,
      shown.language,
      shown.paused,
    ),
    downloaded:
      (landed > 0 || entries.some((entry) => entry.source === "stream")) &&
      entries.every((entry) =>
        entry.source === "library"
          ? entry.track.path !== null
          : entry.source === "stream" && inLibrary(entry.song),
      ),
  };
};

/** The favorites [entries] as the old rule took them: a missing song as one the Library lacks. */
const oldFavorites = (entries: readonly FavoritesDownloadEntry[]) =>
  entries.map((entry): FavoritesDownloadEntry =>
    entry.source === "library" && entry.track.path === null
      ? { source: "stream", song: song(missingSongJobId(entry.track.id), "") }
      : entry,
  );

describe("a list's download view", () => {
  test("it shows what it did before, and offers exactly what a tap would do, as the journal changes", () => {
    const next = seededRandom("2695");
    const seen = new Set<string>();
    const names = ["downloadPlaylist", "cancelPlaylistDownload"] as const;
    const albumNames = ["downloadAlbum", "cancelAlbumDownload"] as const;
    for (let round = 0; round < 1500; round++) {
      const { entries, journals, inLibrary, ...shown } = randomCase(next);
      const streams = entries.filter((entry) => entry.source === "stream");
      const songs = streams.map((entry) => entry.song);
      const missing = oldFavorites(entries);
      const playlist = ytPlaylistDownloadView(entries, inLibrary);
      const album = ytAlbumDownloadView(songs, inLibrary);
      const favorites = favoritesDownloadView(entries, inLibrary);
      for (const jobs of journals) {
        const input = { inLibrary, jobs };

        const playlistView = playlist(jobs, shown);
        assert.deepEqual(playlistView, oldView(entries, jobs, inLibrary, shown, names));
        const tapped = ytPlaylistDownload(entries, input);
        assert.deepEqual(playlistView.actions, offered(tapped, playlistView.line, names));
        seen.add(`${playlistView.actions.join()} ${playlistView.downloaded}`);

        const albumView = album(jobs, shown);
        assert.deepEqual(albumView, oldView(streams, jobs, inLibrary, shown, albumNames));
        const tappedAlbum = ytSongsDownload(songs, input);
        assert.deepEqual(albumView.actions, offered(tappedAlbum, albumView.line, albumNames));

        const favoritesView = favorites(jobs, shown);
        assert.deepEqual(favoritesView, {
          ...oldView(missing, jobs, inLibrary, shown, names),
          downloaded: false,
        });
        const all = favoritesDownload(entries, input);
        assert.deepEqual(
          favoritesView.actions,
          offered(
            {
              toDownload: [...all.toDownload, ...all.missingToDownload],
              toRetry: [...all.toRetry, ...all.missingToRetry],
              toCancel: all.toCancel,
            },
            favoritesView.line,
            names,
          ),
        );
      }
    }
    // The random lists reached every state a button can show.
    for (const state of [
      " false",
      " true",
      "downloadPlaylist false",
      "retryFailed false",
      "cancelPlaylistDownload false",
      "downloadPlaylist,retryFailed false",
      "downloadPlaylist,cancelPlaylistDownload false",
    ])
      assert.ok(seen.has(state), `no list was "${state}"`);
  });

  test("it reads no song's title or artists, and asks the Library nothing again as downloads progress", () => {
    const unread = (videoId: string): YtSong => ({
      ...song(videoId),
      get title(): string {
        throw new Error("The view read a song's title");
      },
      get artists(): string[] {
        throw new Error("The view read a song's artists");
      },
    });
    const songs = Array.from({ length: 50 }, (_, n) => unread(`v${n}`));
    let asked = 0;
    // The last song alone isn't the Library's: every one has to be asked about.
    const inLibrary = ({ videoId }: Pick<YtSong, "videoId">) => {
      asked++;
      return videoId !== "v49";
    };
    const going = (received: number): YtDownloadJournalJob[] => [
      { id: "v3", song: song("v3"), phase: "transferring", received, total: 100 },
    ];
    for (const view of [
      ytAlbumDownloadView(songs, inLibrary),
      ytPlaylistDownloadView(
        songs.map((one) => ({ source: "stream" as const, song: one })),
        inLibrary,
      ),
    ]) {
      asked = 0;
      const first = view(going(1));
      assert.equal(first.actions.length, 2);
      assert.equal(first.line, "Downloading · 0 of 1");
      assert.ok(asked <= songs.length);
      const before = asked;
      for (let received = 2; received < 20; received++)
        assert.deepEqual(view(going(received)), first);
      // The song on its way is asked about at most once, when the whole list is.
      assert.equal(asked, before);
    }
  });

  test("it names an unsearched song's job only when the journal holds one of its title", () => {
    let named = 0;
    const listed = (title: string, artist: string) => ({
      title,
      // Only the job's name takes what Spotify listed of a song beyond its title.
      get artists(): string[] {
        named++;
        return [artist];
      },
      album: null,
      durationMs: 1000,
      artworkUrl: null,
      reason: "notFound" as const,
    });
    const wanted = unsearchedSongJob(listed("Title 7", "Artist"));
    const entries = Array.from({ length: 50 }, (_, n) => ({
      source: "unavailable" as const,
      song: listed(`Title ${n}`, n === 7 ? "Artist" : "Another"),
    }));
    named = 0;
    const view = ytPlaylistDownloadView(entries, () => false);
    assert.deepEqual(view([]).actions, []);
    assert.equal(named, 0);
    const failed: YtDownloadJournalJob = { id: wanted.videoId, song: wanted, phase: "failed" };
    assert.deepEqual(view([failed]).actions, ["retryFailed"]);
    const once = named;
    assert.ok(once > 0 && once <= 3, `${once} reads for one song's job`);
    assert.deepEqual(view([{ ...failed }]).actions, ["retryFailed"]);
    assert.equal(named, once);
  });
});
