import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  favoritesDownload,
  favoritesDownloadView,
  indexListDownloads,
  missingSongJobId,
  unsearchedSongJob,
  ytAlbumDownload,
  ytAlbumDownloadView,
  ytPlaylistDownload,
  ytPlaylistDownloadView,
} from "./index.ts";
import type {
  DownloadListMember,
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

/** A repeatable random number source (mulberry32). */
const random = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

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

/** The entries a list offers, as its download requests decide them: what the view must agree with. */
const offered = (
  lists: Lists,
  line: string | null,
  [download, cancel]: readonly [string, string],
) => [
  ...(lists.toDownload.length > 0 ? [download] : []),
  ...(lists.toRetry.length > 0 && line === null ? ["retryFailed"] : []),
  ...(lists.toCancel.length > 0 ? [cancel] : []),
];

/** What a list's row in Playlists counts of [entries]: the page's line has to say the same. */
const members = (entries: readonly FavoritesDownloadEntry[]): DownloadListMember[] =>
  entries.flatMap((entry): DownloadListMember[] => {
    if (entry.source === "stream") return [{ kind: "song", videoId: entry.song.videoId }];
    if (entry.source !== "library")
      return [{ kind: "song", videoId: unsearchedSongJob(entry.song).videoId }];
    return entry.track.path === null ? [] : [{ kind: "file", path: entry.track.path }];
  });

describe("a list's download view", () => {
  test("it offers exactly what the list's requests would do, in any state, as the journal changes", () => {
    const next = random(2695);
    const seen = new Set<string>();
    for (let round = 0; round < 1500; round++) {
      const { entries, journals, inLibrary, ...shown } = randomCase(next);
      const songs = entries.flatMap((entry) => (entry.source === "stream" ? [entry.song] : []));
      const playlist = ytPlaylistDownloadView(entries, inLibrary);
      const album = ytAlbumDownloadView(songs, inLibrary);
      const favorites = favoritesDownloadView(entries, inLibrary);
      for (const jobs of journals) {
        const input = { inLibrary, jobs, ...shown };
        const names = ["downloadPlaylist", "cancelPlaylistDownload"] as const;

        const playlistView = playlist(jobs, shown);
        const whole = ytPlaylistDownload(entries, input);
        assert.deepEqual(playlistView.actions, offered(whole, playlistView.line, names));
        const index = indexListDownloads(jobs);
        assert.equal(playlistView.line, index.line(members(entries), shown.language, shown.paused));
        const landed = entries.some(
          (entry) =>
            entry.source === "library" && index.savedPaths.includes(entry.track.path ?? ""),
        );
        assert.equal(
          playlistView.downloaded,
          (landed || songs.length > 0) &&
            entries.every((entry) =>
              entry.source === "library"
                ? entry.track.path !== null
                : entry.source === "stream" && inLibrary(entry.song),
            ),
        );
        seen.add(`${playlistView.actions.join()} ${playlistView.downloaded}`);

        const albumView = album(jobs, shown);
        const wholeAlbum = ytAlbumDownload(songs, input);
        assert.deepEqual(
          albumView.actions,
          offered(wholeAlbum, albumView.line, ["downloadAlbum", "cancelAlbumDownload"]),
        );
        assert.equal(albumView.downloaded, songs.length > 0 && songs.every(inLibrary));

        const favoritesView = favorites(jobs, shown);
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
        assert.equal(favoritesView.downloaded, false);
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
    const listed = (title: string) => ({
      title,
      // Only the job's name takes what Spotify listed of a song beyond its title.
      get artists(): string[] {
        named++;
        return ["Artist"];
      },
      album: null,
      durationMs: 1000,
      artworkUrl: null,
    });
    const wanted = unsearchedSongJob(listed("Title 7"));
    const entries = Array.from({ length: 50 }, (_, n) => ({
      source: "unavailable" as const,
      song: { ...listed(`Title ${n}`), reason: "notFound" as const },
    }));
    for (const [n, entry] of entries.entries())
      Object.defineProperty(entry.song, "artists", {
        get: () => {
          named++;
          return [n === 7 ? "Artist" : "Another"];
        },
      });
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
