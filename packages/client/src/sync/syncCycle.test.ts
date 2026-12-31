/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  albumVersionDuplicates,
  finishSteps,
  missingSongTrack,
  readPullPage,
  RETIRED_PREFERENCES,
  normalizeTrack,
  recordingKey,
  replacementDuplicateFix,
  searchTimelineAction,
  ytFavoriteWithoutFile,
  type PlayEvent,
  type SyncSongFields,
} from "@wave/core";
import { eq, inArray, sql } from "drizzle-orm";

import type { IndexedTrack } from "../index.ts";
import { selectAlbumDetail, selectAlbums } from "../db/albums.ts";
import { creditSplits } from "../db/credits.ts";
import { claimAccountSongsSteps } from "../db/claimAccountSongs.ts";
import { filesGone, removeSongs, signOut, syncMissingSongs } from "../db/missingSongs.ts";
import {
  addFavoritesWithoutFile,
  removeFavoritesWithoutFile,
  selectFavoritesWithoutFile,
} from "../db/favoritesWithoutFile.ts";
import { saveBatch, saveMissingSongs } from "../db/save.ts";
import { selectSkippedFiles, skipFiles } from "../db/skippedFiles.ts";
import * as schema from "../db/schema.ts";
import {
  endPlay,
  listFavorites,
  recordPlay,
  selectFavoriteTrackIds,
  setFavorites,
} from "../db/playHistory.ts";
import { removePlays, restorePlays } from "../db/playRemovals.ts";
import { listeningHistory } from "../db/listeningHistory.ts";
import { deletePlaylists, undoPlaylistsDeletion } from "../db/playlistDeletion.ts";
import { removeDislikes, restoreDislikes, selectDislikes, setDislikes } from "../db/dislikes.ts";
import { stampLook, stampLooksKept, stampPreference } from "../db/sync.ts";
import {
  countFollows,
  removeFollow,
  restoreFollow,
  saveFollow,
  selectFollow,
} from "../db/follows.ts";
import {
  hideFollowRelease,
  readFollowReleases,
  unhideFollowRelease,
} from "../db/followReleases.ts";
import { markShowNotified, readFollowShows } from "../db/followShows.ts";
import {
  dismissFollowSuggestion,
  selectDismissedFollowSuggestions,
  undoFollowSuggestionDismissal,
} from "../db/followSuggestionDismissals.ts";
import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  linkPlaylistEntries,
  movePlaylistItem,
  removePlaylistItems,
  renamePlaylist,
  replacePlaylistSongs,
  restorePlaylistItems,
  restoreRemovedPlaylistItem,
  selectPlaylist,
  selectPlaylistEntries,
  selectPlaylistRemovals,
  selectPlaylists,
  undoPlaylistReplacements,
} from "../db/playlists.ts";
import { saveImportedPlays } from "../db/blackPlayer.ts";
import { listFavoriteEntries } from "../db/favoritesList.ts";
import { fixReplacementDuplicate, selectDuplicateCheckFiles } from "../db/replacementDuplicates.ts";
import { trackPlayTotals } from "../db/stats.ts";
import {
  addTrack,
  countStatements,
  migrateTestDatabase,
  openTestDatabase,
  traceQueries,
  type FixtureTrack,
  type TestDatabase,
} from "../db/testDatabase.ts";
import {
  applyPulledPageSteps,
  planSongs,
  selectJoinedAccount,
  selectSyncCursor,
} from "../db/syncRows.ts";
import { songListDue } from "../db/songListRevision.ts";
import { linkSongs, linkToSong, songOfTrack, streamCandidate } from "../db/songs.ts";
import { fixPlaylistLinkRuns } from "../db/waitingItems.ts";
import { restoreStars } from "../db/stars.ts";
import {
  keepReleaseVideos,
  saveReleaseAnswer,
  saveReleaseDate,
  selectUnkeyedReleaseVideos,
} from "../db/releaseDates.ts";
import {
  syncCycle,
  type SyncLookFields,
  type SyncLooks,
  type SyncPreferences,
  type SyncTransport,
} from "./syncCycle.ts";
import {
  hidePlaylistTimelineAction,
  recordPlaylistTimelineAction,
  selectPlaylistTimeline,
  selectPlaylistTimelineVersions,
  selectHiddenPlaylistTimelineActions,
  unhidePlaylistTimelineAction,
} from "../db/playlistTimeline.ts";
import { testSyncService, type TestSyncService } from "./testSyncService.ts";

const OK_COMPUTER: readonly FixtureTrack[] = [
  {
    title: "Airbag",
    album: "OK Computer",
    artist: "Radiohead",
    trackNumber: 1,
    durationMs: 284_000,
  },
  {
    title: "Paranoid Android",
    album: "OK Computer",
    artist: "Radiohead",
    trackNumber: 2,
    durationMs: 387_000,
  },
  {
    title: "Lucky",
    album: "OK Computer",
    artist: "Radiohead",
    trackNumber: 11,
    durationMs: 259_000,
  },
];

/** A song on a phone; [videoId] for one downloaded from YouTube Music. */
type Song = FixtureTrack & { readonly videoId?: string; readonly releaseDate?: string };

/** The file of [song] as a scan reads it. */
const scanned = (song: Song): IndexedTrack => ({
  ...normalizeTrack({
    path: `/Music/${song.album}/${song.title}.mp3`,
    title: song.title,
    releaseDate: song.releaseDate,
    year: song.year === undefined ? null : String(song.year),
    artist: song.artist,
    album: song.album,
    trackNumber: song.trackNumber === undefined ? null : String(song.trackNumber),
    durationMs: song.durationMs,
  }),
  videoId: song.videoId ?? null,
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
});

/** A phone signed in to the account [service] holds: its Library, its preferences and its clock. */
const phone = async (service: TestSyncService, songs: readonly Song[] = OK_COMPUTER) => {
  const db = await openTestDatabase();
  const splits = creditSplits();
  const tracks = new Map(songs.map((song) => [song.title, addTrack(db, song)]));
  for (const song of songs) {
    if (song.videoId !== undefined) {
      db.update(schema.tracks)
        .set({ videoId: song.videoId })
        .where(eq(schema.tracks.id, tracks.get(song.title) ?? -1))
        .run();
    }
  }
  const stored = new Map<string, string>();
  let clock = 1_000;
  const preferences: SyncPreferences = {
    value: (key) => stored.get(key) ?? null,
    apply: (key, value) => {
      if (value === null) stored.delete(key);
      else stored.set(key, value);
    },
  };
  /** The saved Looks this phone keeps, by id, as the app keeps them outside the store. */
  const looks = new Map<string, SyncLookFields>();
  /** The Looks the account refused to publish, as the phone heard. */
  const refusedPublishes: string[][] = [];
  const lookSync: SyncLooks = {
    look: (id) => looks.get(id) ?? null,
    publishRefused: (ids) => {
      refusedPublishes.push([...ids]);
      for (const id of ids) {
        const look = looks.get(id);
        if (look === undefined) continue;
        looks.set(id, { ...look, published: false });
        stampLook(db, id, false, now());
      }
    },
    apply: (rows) => {
      for (const row of rows) {
        if (row.deleted) looks.delete(row.id);
        else {
          const { name, snapshot, published, updatedAt } = row;
          looks.set(row.id, { name, snapshot, published, updatedAt });
        }
      }
    },
  };
  const now = () => (clock += 1_000);
  /** The phone's Track of a song, by title. */
  const track = (title: string): number => {
    const id =
      tracks.get(title) ??
      db
        .select({ id: schema.tracks.id })
        .from(schema.tracks)
        .where(eq(schema.tracks.title, title))
        .get()?.id;
    if (id === undefined) throw new Error(`no ${title}`);
    return id;
  };
  return {
    db,
    stored,
    looks,
    refusedPublishes,
    now,
    /** Saves, renames or updates the Look [id] here, as Appearance does. */
    saveLook: (id: string, look: Omit<SyncLookFields, "updatedAt">) => {
      const at = now();
      looks.set(id, { ...look, updatedAt: at });
      stampLook(db, id, false, at);
    },
    /** Deletes the Look [id] here. */
    deleteLook: (id: string) => {
      looks.delete(id);
      stampLook(db, id, true, now());
    },
    track,
    /** Copies a file to the phone (as Syncthing would), and a scan saves it. */
    addFile: (song: Song): number => {
      const file = scanned(song);
      saveBatch(db, splits, [file], [], [], now());
      const id = db
        .select({ id: schema.tracks.id })
        .from(schema.tracks)
        .where(eq(schema.tracks.path, file.path))
        .get()?.id;
      if (id === undefined) throw new Error(`${song.title} wasn't saved`);
      tracks.set(song.title, id);
      return id;
    },
    /** The file of [song] is retagged as [tags] (an editor, then a scan saves it again). */
    retag: (song: Song, tags: Partial<Song>): void => {
      const file = scanned(song);
      const retagged = { ...scanned({ ...song, ...tags }), path: file.path };
      saveBatch(
        db,
        splits,
        [{ ...retagged, folder: file.folder, fileName: file.fileName }],
        [],
        [],
        now(),
      );
    },
    /** A download asked for missing song [trackId] saves [song]'s file, as its import does. */
    download: (song: Song, trackId: number): void => {
      saveBatch(db, splits, [{ ...scanned(song), fills: trackId }], [], [], now());
    },
    /** A scan no longer finds the files of these songs (an unmounted or emptied folder). */
    loseFiles: (titles: readonly string[]) => {
      const paths = db
        .select({ path: schema.tracks.path })
        .from(schema.tracks)
        .where(inArray(schema.tracks.title, [...titles]))
        .all()
        .flatMap((row) => row.path ?? []);
      filesGone(db, splits, paths, now());
    },
    /** Remove from Library (a missing song), or Delete once the file is gone (a song with one). */
    remove: (title: string) => {
      removeSongs(db, splits, [track(title)], now());
      tracks.delete(title);
    },
    /** A scan finds [title]'s file is a voice note and leaves it out (Core's `isVoiceNoteOrRecording`). */
    skipFile: (title: string) => {
      const row = db
        .select({ path: schema.tracks.path })
        .from(schema.tracks)
        .where(eq(schema.tracks.id, track(title)))
        .get();
      if (row?.path == null) throw new Error(`${title} has no file`);
      skipFiles(db, splits, [{ path: row.path, sizeBytes: 1_000, modifiedAt: 0 }], now());
      tracks.delete(title);
    },
    /** A scan ends: playlists' entries become the songs the Library has (`linkPlaylistEntries`). */
    scanEnds: () => linkPlaylistEntries(db, now()),
    /** Signs out of the Wave account. */
    signOut: () => signOut(db, splits),
    /** Changes a synced preference here, as Settings does. */
    setPreference: (key: string, value: string) => {
      stored.set(key, value);
      stampPreference(db, key, now());
    },
    sync: (
      options: {
        readonly songsChanged?: boolean;
        readonly to?: SyncTransport;
        readonly account?: string;
        readonly turn?: () => Promise<void>;
        readonly release?: string;
        /** False for a Wave that keeps no Looks (the desktop). */
        readonly looks?: boolean;
        readonly inheritedPlayerColours?: SyncPreferences["inheritedPlayerColours"];
      } = {},
    ) =>
      syncCycle({
        db,
        splits,
        transport: options.to ?? service.asAccount(options.account ?? "ana@example.com"),
        preferences:
          options.inheritedPlayerColours === undefined
            ? preferences
            : { ...preferences, inheritedPlayerColours: options.inheritedPlayerColours },
        ...(options.looks === false ? {} : { looks: lookSync }),
        account: options.account ?? "ana@example.com",
        now,
        songsChanged: options.songsChanged ?? false,
        wait: async () => {},
        ...(options.turn === undefined ? {} : { turn: options.turn }),
        ...(options.release === undefined ? {} : { release: options.release }),
      }),
  };
};

const EXIT_MUSIC: FixtureTrack = {
  title: "Exit Music",
  album: "OK Computer",
  artist: "Radiohead",
  trackNumber: 4,
  durationMs: 264_000,
};

/** Lucky from a later release of the album: the same recording under another recording key. */
const LUCKY_REMASTERED: FixtureTrack = {
  title: "Lucky",
  album: "OK Computer OKNOTOK 1997 2017",
  artist: "Radiohead",
  trackNumber: 11,
  durationMs: 260_000,
};

const favoriteTitles = (db: TestDatabase) => listFavorites(db).map((row) => row.title);

/** The titles of the favorites without a file, in title order. */
const withoutFileTitles = (db: TestDatabase) =>
  selectFavoritesWithoutFile(db)
    .map((favorite) => favorite.song.song.title)
    .toSorted();

/** A song as its dislike keeps it, under [key] (a Track id as text, or a YT Music song's `yt:` video). */
const disliked = (key: string | number, title: string) => ({
  key: String(key),
  title,
  artists: ["Radiohead"],
  durationMs: 259_000,
});

const dislikedTitles = (db: TestDatabase) => selectDislikes(db).map((row) => row.title);

/** Every song in the Library, album by album in album order, and whether the phone has its file. */
const files = (db: TestDatabase): [string, boolean][] =>
  selectAlbums(db, undefined).flatMap(
    (album) =>
      selectAlbumDetail(db, album.id)?.tracks.map((track): [string, boolean] => [
        track.title,
        track.path !== null,
      ]) ?? [],
  );

/** A play of [trackId] as the player records it. */
const played = (
  trackId: number,
  startedAt: number,
  overrides: Partial<PlayEvent> = {},
): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 30_000,
  durationMs: 259_000,
  endReason: "completed",
  counted: true,
  source: "phone",
  ...overrides,
});

/** What Stats ranks songs by, per song title: counted plays, time listened, the latest play. */
const playCounts = (db: TestDatabase) =>
  trackPlayTotals(db, { from: null, to: Number.MAX_SAFE_INTEGER })
    .map((row) => [row.sortKey, row.countedPlays, row.listenedMs, row.latestPlayAt])
    .toSorted((x, y) => String(x[0]).localeCompare(String(y[0])));

const playlistTitles = (db: TestDatabase) =>
  selectPlaylists(db).map((row) => ({
    name: row.name,
    songs:
      selectPlaylist(db, row.id)?.items.map((item) =>
        item.source === "library" ? item.track.title : `yt:${item.song.title}`,
      ) ?? [],
  }));

describe("syncCycle", () => {
  test("playlist timeline converges across devices after offline edits and private hide retries", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const { playlistId } = createPlaylist(
      a.db,
      "Timeline",
      [{ source: "library", trackId: a.track("Airbag") }],
      a.now(),
    );
    await a.sync();
    await b.sync();
    const bPlaylistId = selectPlaylists(b.db)[0]!.id;

    service.offline = true;
    addToPlaylist(a.db, playlistId, [{ source: "library", trackId: a.track("Lucky") }], a.now());
    await assert.rejects(a.sync(), /offline/u);
    service.offline = false;
    await a.sync();
    await b.sync();
    const aActions = selectPlaylistTimeline(a.db, playlistId);
    const bActions = selectPlaylistTimeline(b.db, bPlaylistId);
    assert.deepEqual(
      bActions.map(({ id, kind }) => [id, kind]),
      aActions.map(({ id, kind }) => [id, kind]),
    );
    assert.deepEqual(
      bActions.at(-1)?.after.map(({ title }) => title),
      ["Airbag", "Lucky"],
    );

    const playlistSyncId = selectPlaylists(b.db)[0]!.syncId;
    const actionId = bActions.at(-1)!.id;
    assert.ok(playlistSyncId);
    hidePlaylistTimelineAction(b.db, playlistSyncId, actionId, "ana@example.com", b.now());
    let rejectHiddenOnce = true;
    const flakyTimeline = {
      request: async (method: "GET" | "POST" | "PUT", path: string, body: string | null) => {
        if (method === "PUT" && path.startsWith("/v1/timeline") && rejectHiddenOnce) {
          rejectHiddenOnce = false;
          return { status: 429, body: '{"error":"limit"}' };
        }
        return service.request(method, path, body);
      },
    } satisfies SyncTransport;
    await assert.rejects(b.sync({ to: flakyTimeline }), /429/u);
    await b.sync();
    await a.sync();
    assert.deepEqual(selectHiddenPlaylistTimelineActions(a.db, playlistSyncId, "ana@example.com"), [
      actionId,
    ]);
    const c = await phone(service);
    await c.sync({ account: "bea@example.com" });
    assert.deepEqual(
      selectPlaylistTimeline(c.db, selectPlaylists(c.db)[0]!.id).map(({ id }) => id),
      aActions.map(({ id }) => id),
    );
    assert.deepEqual(
      selectHiddenPlaylistTimelineActions(c.db, playlistSyncId, "bea@example.com"),
      [],
    );
    unhidePlaylistTimelineAction(b.db, playlistSyncId, actionId, "ana@example.com", b.now());
    let changedDuringReveal = false;
    const racingReveal = {
      request: async (method: "GET" | "POST" | "PUT", path: string, body: string | null) => {
        if (
          method === "PUT" &&
          path.startsWith("/v1/timeline") &&
          body !== null &&
          JSON.parse(body).hidden === false &&
          !changedDuringReveal
        ) {
          changedDuringReveal = true;
          hidePlaylistTimelineAction(b.db, playlistSyncId, actionId, "ana@example.com", b.now());
        }
        return service.asAccount("ana@example.com").request(method, path, body);
      },
    } satisfies SyncTransport;
    await b.sync({ to: racingReveal });
    await b.sync();
    await a.sync();
    assert.deepEqual(selectHiddenPlaylistTimelineActions(a.db, playlistSyncId, "ana@example.com"), [
      actionId,
    ]);
    unhidePlaylistTimelineAction(b.db, playlistSyncId, actionId, "ana@example.com", b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(
      selectHiddenPlaylistTimelineActions(a.db, playlistSyncId, "ana@example.com"),
      [],
    );
  });
  test("timeline continues viewer-only pages and resets the viewer cursor for another account", async () => {
    const service = testSyncService();
    const a = await phone(service);
    createPlaylist(a.db, "List", [], a.now());
    const paths: string[] = [];
    const to: SyncTransport = {
      request: async (method, path, body) => {
        if (method === "GET" && path.startsWith("/v1/timeline?")) {
          paths.push(path.split("&").slice(1).join("&"));
          return {
            status: 200,
            body: JSON.stringify({
              actions: [],
              hidden: [],
              cursor: "0",
              hiddenCursor: String(paths.length),
              more: paths.length === 1,
            }),
          };
        }
        return service.request(method, path, body);
      },
    };
    await a.sync({ to });
    await a.sync({ to });
    await a.sync({ to, account: "bea@example.com" });
    assert.deepEqual(paths, [
      "since=0&hiddenSince=0",
      "since=0&hiddenSince=1",
      "since=0&hiddenSince=2",
      "since=0&hiddenSince=0",
    ]);
  });
  test("a large timeline retries without committing a partial version or starving later playlists", async () => {
    const service = testSyncService();
    const songs = Array.from({ length: 10_001 }, (_, i) => ({
      id: String(i),
      source: "library",
      artists: ["Artist"],
      title: i + "\u754c".repeat(60),
    }));
    const a = await phone(service);
    const large = createPlaylist(a.db, "Large", [], a.now());
    // A bulk removal leaves a small current playlist and a large history.
    recordPlaylistTimelineAction(a.db, large.playlistId, a.now(), songs, "remove");
    createPlaylist(
      a.db,
      "Later",
      [{ source: "library", trackId: a.track(OK_COMPUTER[0]!.title) }],
      a.now(),
    );
    const account = service.asAccount("ana@example.com");
    const pieces: string[] = [];
    let later = false,
      interrupted = true;
    const to: SyncTransport = {
      request: async (method, path, body) => {
        if (method === "PUT" && path.startsWith("/v1/timeline") && body) {
          assert.ok(Buffer.byteLength(body) < 524288);
          const payload = JSON.parse(body);
          if (payload.fragment) {
            if (payload.part === 1 && interrupted) return { status: 413, body: "" };
            pieces[payload.part] = body;
            if (payload.part + 1 < payload.parts)
              return { status: 202, body: '{"upload":"token"}' };
            return {
              status: 200,
              body: JSON.stringify({ action: { authorId: "ana", sequence: 1 } }),
            };
          }
          if (payload.action?.after.length === 1) later = true;
        }
        return account.request(method, path, body);
      },
    };
    await a.sync({ to });
    assert.ok(later);
    assert.equal(pieces.length, 1);
    interrupted = false;
    await a.sync({ to });
    assert.ok(pieces.reduce((sum, s) => sum + Buffer.byteLength(s), 0) > 2 ** 21);
    assert.deepEqual(
      pieces.flatMap((s) => JSON.parse(s).fragment.before.map((song: Song) => song.title)),
      songs.map((s) => s.title),
    );
    const playlist = selectPlaylists(a.db).find((row) => row.id === large.playlistId)!;
    assert.ok(playlist.syncId);
    const path = `/v1/timeline?playlist=${encodeURIComponent(playlist.syncId)}`;
    const b = await phone(service, []);
    const { fragment } = JSON.parse(pieces[0]!);
    const manifest = {
      ...fragment,
      before: undefined,
      after: undefined,
      parts: pieces.length,
      sequence: 1,
      authorId: "ana",
    };
    let unavailable = true;
    const reader: SyncTransport = {
      request: async (method, url, body) => {
        if (method === "GET" && url.startsWith(path + "&sequence=1&part=")) {
          const part = Number(url.split("part=")[1]);
          if (part === 1 && unavailable) return { status: 404, body: "" };
          return { status: 200, body: JSON.stringify(JSON.parse(pieces[part]!).fragment) };
        }
        if (method === "GET" && url === path + "&since=0&hiddenSince=0")
          return {
            status: 200,
            body: JSON.stringify({ actions: [manifest], hidden: [], cursor: "1", more: false }),
          };
        return account.request(method, url, body);
      },
    };
    await b.sync({ to: reader });
    const id = selectPlaylists(b.db).find((row) => row.syncId === playlist.syncId)!.id;
    assert.deepEqual(selectPlaylistTimelineVersions(b.db, id), []);
    unavailable = false;
    await b.sync({ to: reader });
    assert.deepEqual(
      selectPlaylistTimeline(b.db, id)
        .at(-1)
        ?.before.map((song) => song.title),
      songs.map((song) => song.title),
    );
  });
  test("a missing timeline route for one playlist does not starve later playlists", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const first = createPlaylist(
      a.db,
      "First",
      [{ source: "library", trackId: a.track("Airbag") }],
      a.now(),
    );
    const second = createPlaylist(
      a.db,
      "Second",
      [{ source: "library", trackId: a.track("Lucky") }],
      a.now(),
    );
    await a.sync();
    await b.sync();
    addToPlaylist(
      a.db,
      first.playlistId,
      [{ source: "library", trackId: a.track("Lucky") }],
      a.now(),
    );
    addToPlaylist(
      a.db,
      second.playlistId,
      [{ source: "library", trackId: a.track("Paranoid Android") }],
      a.now(),
    );
    await a.sync();

    let missingPlaylist: string | undefined;
    const account = service.asAccount("ana@example.com");
    const oneMissing = {
      request: async (method: "GET" | "POST" | "PUT", path: string, body: string | null) => {
        if (method === "GET" && path.startsWith("/v1/timeline") && missingPlaylist === undefined) {
          missingPlaylist =
            new URL(`https://wave.test${path}`).searchParams.get("playlist") ?? undefined;
          return { status: 404, body: '{"error":"not_found"}' };
        }
        return account.request(method, path, body);
      },
    } satisfies SyncTransport;
    await b.sync({ to: oneMissing });
    const local = selectPlaylists(b.db);
    const actions = local.map((playlist) => selectPlaylistTimeline(b.db, playlist.id));
    assert.ok(missingPlaylist);
    assert.ok(
      local.some(
        (playlist, index) => playlist.syncId !== missingPlaylist && actions[index]!.length > 0,
      ),
    );
  });
  test("a playlist made, renamed, reordered and deleted on one phone shows on the other", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    await a.sync();
    await b.sync();

    const { playlistId } = createPlaylist(
      a.db,
      "Drive",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: a.track("Lucky") },
      ],
      a.now(),
    );
    await a.sync();
    await b.sync();
    assert.deepEqual(playlistTitles(b.db), [{ name: "Drive", songs: ["Airbag", "Lucky"] }]);

    renamePlaylist(a.db, playlistId, "Night Drive", a.now());
    const lucky = selectPlaylist(a.db, playlistId)?.items[1]?.itemId ?? -1;
    movePlaylistItem(a.db, playlistId, lucky, 0, a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(playlistTitles(b.db), [{ name: "Night Drive", songs: ["Lucky", "Airbag"] }]);

    deletePlaylist(a.db, playlistId, a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(playlistTitles(b.db), []);
  });

  test("Undo of a delete that already synced brings the playlist back on every phone", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const { playlistId } = createPlaylist(
      a.db,
      "Drive",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: a.track("Lucky") },
        { source: "library", trackId: a.track("Paranoid Android") },
      ],
      a.now(),
    );
    const lucky = selectPlaylist(a.db, playlistId)?.items[1]?.itemId ?? -1;
    removePlaylistItems(a.db, playlistId, [lucky], a.now());
    await a.sync();
    await b.sync();
    const deletion = deletePlaylists(a.db, [playlistId], a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(playlistTitles(b.db), []);

    undoPlaylistsDeletion(a.db, deletion, a.now());
    await a.sync();
    await b.sync();
    for (const { db } of [a, b]) {
      assert.deepEqual(playlistTitles(db), [
        { name: "Drive", songs: ["Airbag", "Paranoid Android"] },
      ]);
      assert.equal(selectPlaylistRemovals(db, selectPlaylists(db)[0]!.id).length, 1);
    }
  });

  test("a playlist received without a timeline baseline keeps its first local batch", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Lucky") }], a.now());
    await a.sync();
    const account = service.asAccount("ana@example.com");
    await b.sync({
      to: {
        request: (method, path, body) =>
          path.startsWith("/v1/timeline")
            ? Promise.resolve({ status: 404, body: '{"error":"not_found"}' })
            : account.request(method, path, body),
      },
    });
    const playlistId = selectPlaylists(b.db)[0]!.id;
    assert.deepEqual(selectPlaylistTimelineVersions(b.db, playlistId), []);
    addToPlaylist(
      b.db,
      playlistId,
      [
        { source: "library", trackId: b.track("Airbag") },
        { source: "library", trackId: b.track("Paranoid Android") },
      ],
      b.now(),
    );
    const actions = selectPlaylistTimeline(b.db, playlistId);
    assert.equal(actions.length, 1);
    const action = actions[0]!;
    assert.equal(action.kind, "add");
    assert.deepEqual(
      action.before.map((song) => song.title),
      ["Lucky"],
    );
    assert.deepEqual(
      action.after.map((song) => song.title),
      ["Lucky", "Airbag", "Paranoid Android"],
    );
    assert.deepEqual(
      searchTimelineAction(action, "").map((song) => song.title),
      ["Airbag", "Paranoid Android"],
    );
    const baseline = selectPlaylistTimelineVersions(b.db, playlistId).find(
      (v) => v.kind === "baseline",
    );
    assert.deepEqual(baseline?.songs, action.before);
  });

  test("two phones editing one playlist offline keep both edits", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const { playlistId } = createPlaylist(
      a.db,
      "Drive",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: a.track("Lucky") },
      ],
      a.now(),
    );
    await a.sync();
    await b.sync();

    // Offline, each its own way.
    addToPlaylist(
      a.db,
      playlistId,
      [{ source: "library", trackId: a.track("Paranoid Android") }],
      a.now(),
    );
    const onB = selectPlaylists(b.db)[0]?.id ?? -1;
    renamePlaylist(b.db, onB, "Road", b.now());
    const airbag = selectPlaylist(b.db, onB)?.items[0]?.itemId ?? -1;
    removePlaylistItems(b.db, onB, [airbag], b.now());

    await a.sync();
    await b.sync();
    await a.sync();
    const both = [{ name: "Road", songs: ["Lucky", "Paranoid Android"] }];
    assert.deepEqual(playlistTitles(a.db), both);
    assert.deepEqual(playlistTitles(b.db), both);

    const lucky = selectPlaylist(a.db, playlistId)!.items[0]!.itemId;
    removePlaylistItems(a.db, playlistId, [lucky], a.now());
    const action = selectPlaylistTimeline(a.db, playlistId).at(-1)!;
    assert.equal(action.kind, "remove");
    assert.deepEqual(
      action.before.map((song) => song.title),
      ["Lucky", "Paranoid Android"],
    );
    assert.deepEqual(
      action.after.map((song) => song.title),
      ["Paranoid Android"],
    );
    assert.deepEqual(
      searchTimelineAction(action, "").map((song) => song.title),
      ["Lucky"],
    );
  });

  test("plays go up once each, a play going on once it ends, and the stats agree", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const lucky = a.track("Lucky");
    const first = recordPlay(a.db, played(lucky, a.now()));
    endPlay(a.db, first, played(lucky, 2_000, { listenedMs: 259_000 }));
    const going = recordPlay(a.db, played(a.track("Airbag"), a.now(), { listenedMs: 5_000 }));
    await a.sync();
    await b.sync();
    assert.equal(service.rows().plays.length, 1);

    endPlay(a.db, going, played(a.track("Airbag"), 3_000, { listenedMs: 284_000 }));
    recordPlay(b.db, played(b.track("Lucky"), b.now()));
    // A play that never ended (Wave's process died) goes up once the next one starts.
    const paranoid = played(b.track("Paranoid Android"), b.now());
    endPlay(b.db, recordPlay(b.db, paranoid), paranoid);
    await a.sync();
    await b.sync();
    await a.sync();
    assert.equal(service.rows().plays.length, 4);
    assert.deepEqual(playCounts(a.db), playCounts(b.db));

    // Nothing new: a pull, and nothing goes up again.
    const requests = service.requests.length;
    await a.sync();
    assert.deepEqual(
      service.requests.slice(requests).map((request) => request.split("?")[0]),
      ["GET /v1/pull"],
    );
  });

  test("5,000 BlackPlayer plays go up in batches the service takes, once, from either phone", async () => {
    // About 480 bytes a play: 5,000 in one push would pass the service's 2 MiB body limit.
    const IMPORTED = 5_000;
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const history = (p: Awaited<ReturnType<typeof phone>>) =>
      Array.from({ length: IMPORTED }, (_, n) => ({
        trackId: p.track(OK_COMPUTER[n % 3]?.title ?? ""),
        startedAt: 1_500_000_000_000 + n * 60_000,
      }));
    saveImportedPlays(a.db, history(a));
    saveImportedPlays(b.db, history(b));

    await a.sync();
    const pushes = service.requests.filter((request) => request.startsWith("POST")).length;
    assert.ok(pushes > 1, `${pushes} pushes`);
    assert.equal(service.rows().plays.length, IMPORTED);

    // The other phone imported the same stats: they're the same plays, and needn't go up.
    const before = service.requests.length;
    await b.sync();
    assert.equal(service.rows().plays.length, IMPORTED);
    assert.ok(!service.requests.slice(before).some((request) => request.startsWith("POST")));
    assert.deepEqual(playCounts(b.db), playCounts(a.db));
  });

  test("a pulled tap duration leaves the old local value alone and never goes back up", async () => {
    const service = testSyncService();
    await service.request(
      "POST",
      "/v1/push",
      JSON.stringify({
        preferences: [
          {
            id: "settings.tapAnimationMs",
            value: "600",
            changedAt: 9_000,
            phoneId: "older-wave",
            deleted: false,
          },
        ],
      }),
    );
    const a = await phone(service, []);
    a.setPreference("settings.tapAnimationMs", "0");

    const result = await a.sync();

    assert.equal(a.stored.get("settings.tapAnimationMs"), "0");
    assert.deepEqual(result.pulled.preferences, []);
    assert.equal(result.pushed, 0);
    assert.equal((await a.sync()).pushed, 0);
  });

  const inheritedColours = () => {
    let cursor: string | null = "0";
    return {
      cursor: () => cursor,
      advance: (next: string) => {
        cursor = next;
      },
      finish: () => {
        cursor = null;
      },
    };
  };

  test("an upgraded phone uploads its inherited player colours once and accepts a newer choice", async () => {
    const service = testSyncService();
    const a = await phone(service, []);
    const b = await phone(service, []);
    const player = "settings.nowPlayingColours";
    a.setPreference("settings.pageGradient", "primary");
    await a.sync();
    await b.sync(); // Both cursors are already past the old page preference.
    a.stored.set(player, "on");
    const inheritedPlayerColours = inheritedColours();
    assert.equal((await a.sync({ inheritedPlayerColours })).pushed, 1);
    assert.equal(inheritedPlayerColours.cursor(), null);
    await b.sync();
    assert.equal(b.stored.get(player), "on");
    assert.equal((await a.sync({ inheritedPlayerColours })).pushed, 0);

    b.setPreference(player, "off");
    await b.sync();
    const c = await phone(service, []);
    c.setPreference("settings.pageGradient", "on");
    c.stored.set(player, "on");
    await c.sync({ inheritedPlayerColours: inheritedColours() });
    assert.equal(c.stored.get(player), "off");
    await a.sync();
    assert.equal(a.stored.get(player), "off");
  });

  test("an older Wave already pulled the player stamp but skipped its unknown value", async () => {
    const service = testSyncService({ pageSize: 1 });
    const a = await phone(service, []);
    const b = await phone(service, []);
    const key = "settings.nowPlayingColours";
    a.setPreference("settings.pageGradient", "on");
    await a.sync();
    a.setPreference(key, "off");
    await a.sync();
    await b.sync();
    // The old phone kept the stamp and cursor, but only recognised the page tint.
    b.stored.set(key, "on");
    const inheritedPlayerColours = inheritedColours();
    service.offline = true;
    await assert.rejects(b.sync({ inheritedPlayerColours }));
    assert.equal(b.stored.get(key), "on");
    assert.equal(inheritedPlayerColours.cursor(), "0");
    service.offline = false;
    // The main sync succeeds even if recovery stops part way through.
    const to: SyncTransport = {
      request: (method, path, body) =>
        path === "/v1/pull?since=1"
          ? Promise.reject(new Error("offline"))
          : service.request(method, path, body),
    };
    assert.equal((await b.sync({ inheritedPlayerColours, to })).pushed, 0);
    assert.equal(inheritedPlayerColours.cursor(), "1");
    assert.equal(b.stored.get(key), "on");
    const restored = await b.sync({ inheritedPlayerColours });
    assert.equal(b.stored.get(key), "off");
    assert.equal(inheritedPlayerColours.cursor(), null);
    assert.deepEqual(restored.pulled.preferences, [{ key, value: "off" }]);
    assert.equal(restored.pushed, 0);
    const requests = service.requests.length;
    await b.sync({ inheritedPlayerColours });
    assert.equal(service.requests.length - requests, 1);
  });

  test("rejoining lets the full pull restore a value the old phone never saved", async () => {
    const service = testSyncService();
    const a = await phone(service, []);
    const b = await phone(service, []);
    const key = "settings.nowPlayingColours";
    a.setPreference(key, "on");
    await a.sync();
    await b.sync();
    b.signOut();
    b.stored.set(key, "off");
    await b.sync({ inheritedPlayerColours: inheritedColours() });
    assert.equal(b.stored.get(key), "on");
  });

  test("a preference picked on one phone applies on the other at its next pull", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    a.setPreference("settings.theme", '{"primary":"rose"}');
    await a.sync();
    const pulled = await b.sync();

    assert.equal(b.stored.get("settings.theme"), '{"primary":"rose"}');
    assert.deepEqual(pulled.pulled.preferences, [
      { key: "settings.theme", value: '{"primary":"rose"}' },
    ]);
    // Applied, not changed on b: nothing goes back up.
    assert.equal((await b.sync()).pushed, 0);

    b.setPreference("settings.theme", '{"primary":"teal"}');
    await b.sync();
    await a.sync();
    assert.equal(a.stored.get("settings.theme"), '{"primary":"teal"}');
  });

  test("a Look saved, renamed, updated or deleted on one phone shows on the other", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    a.saveLook("look-1", { name: "Night", snapshot: '{"appearance":"dark"}', published: false });
    await a.sync();
    const pulled = await b.sync();
    assert.deepEqual([...b.looks.keys()], ["look-1"]);
    assert.equal(b.looks.get("look-1")?.name, "Night");
    assert.deepEqual(
      pulled.pulled.looks.map((look) => look.id),
      ["look-1"],
    );
    // Applied, not changed on b: nothing goes back up.
    assert.equal((await b.sync()).pushed, 0);

    b.saveLook("look-1", {
      name: "Midnight",
      snapshot: '{"appearance":"light"}',
      published: false,
    });
    await b.sync();
    await a.sync();
    assert.deepEqual(
      [a.looks.get("look-1")?.name, a.looks.get("look-1")?.snapshot],
      ["Midnight", '{"appearance":"light"}'],
    );

    a.deleteLook("look-1");
    await a.sync();
    await b.sync();
    assert.deepEqual([...b.looks.keys()], []);
    assert.deepEqual(service.rows().looks, [
      {
        id: "look-1",
        changedAt: service.rows().looks[0]?.changedAt,
        phoneId: service.rows().looks[0]?.phoneId,
        deleted: true,
      },
    ]);
  });

  test("a Look the account refuses to publish, past its limit, is unpublished here and goes up so", async () => {
    const service = testSyncService();
    // Another phone published the account's last free one first.
    service.publishedLooksLimit = 1;
    const a = await phone(service);
    const b = await phone(service);
    b.saveLook("look-b", { name: "Day", snapshot: "{}", published: true });
    await b.sync();
    a.saveLook("look-a", { name: "Night", snapshot: "{}", published: false });
    a.saveLook("look-a2", { name: "Dusk", snapshot: "{}", published: true });
    await assert.rejects(a.sync());
    assert.deepEqual(a.refusedPublishes, [["look-a2"]]);
    assert.equal(a.looks.get("look-a2")?.published, false);

    await a.sync();
    assert.deepEqual(
      service
        .rows()
        .looks.map((row) => [row.id, !row.deleted && row.published])
        .toSorted(),
      [
        ["look-a", false],
        ["look-a2", false],
        ["look-b", true],
      ],
    );
  });

  test("past the publishing limit, only the Looks a push would publish are unpublished, not ones published already", async () => {
    const service = testSyncService();
    service.publishedLooksLimit = 2;
    const a = await phone(service);
    const b = await phone(service);
    a.saveLook("look-1", { name: "Night", snapshot: "{}", published: true });
    await a.sync();
    // Another phone published the account's last free one.
    b.saveLook("look-b", { name: "Day", snapshot: "{}", published: true });
    await b.sync();
    // A rename of a published Look goes up in the same push as a new publish.
    a.saveLook("look-1", { name: "Midnight", snapshot: "{}", published: true });
    a.saveLook("look-2", { name: "Dusk", snapshot: "{}", published: true });
    await assert.rejects(a.sync());
    assert.deepEqual(a.refusedPublishes, [["look-2"]]);
    assert.equal(a.looks.get("look-1")?.published, true);

    await a.sync();
    assert.deepEqual(
      service
        .rows()
        .looks.map((row) => [row.id, !row.deleted && row.published])
        .toSorted(),
      [
        ["look-1", true],
        ["look-2", false],
        ["look-b", true],
      ],
    );
  });

  test("a Look published from another phone stays published when a rename here meets the limit", async () => {
    const service = testSyncService();
    service.publishedLooksLimit = 1;
    const a = await phone(service);
    const b = await phone(service);
    b.saveLook("look-b", { name: "Day", snapshot: "{}", published: true });
    await b.sync();
    await a.sync();
    a.saveLook("look-b", { name: "Noon", snapshot: "{}", published: true });
    a.saveLook("look-a", { name: "Dusk", snapshot: "{}", published: true });
    await assert.rejects(a.sync());
    assert.deepEqual(a.refusedPublishes, [["look-a"]]);
    assert.equal(a.looks.get("look-b")?.published, true);
  });

  test("Looks saved before the first sign-in reach the account, those saved before Looks synced too", async () => {
    const service = testSyncService();
    const a = await phone(service);
    a.saveLook("look-1", { name: "Night", snapshot: "{}", published: false });
    // A Look the phone kept before its Looks were stamped for the account.
    a.looks.set("look-2", { name: "Day", snapshot: "{}", published: false, updatedAt: 5 });
    stampLooksKept(a.db, [...a.looks.keys()], a.now());
    stampLooksKept(a.db, [...a.looks.keys()], a.now());
    await a.sync();
    assert.deepEqual(
      service
        .rows()
        .looks.map((row) => [row.id, row.deleted ? null : row.name])
        .toSorted(),
      [
        ["look-1", "Night"],
        ["look-2", "Day"],
      ],
    );
    // The second stamp changed nothing: look-1 went up with its own save time.
    assert.equal((await a.sync()).pushed, 0);

    const other = testSyncService();
    await a.sync({ to: other, account: "bea@example.com" });
    assert.equal(other.rows().looks.length, 2);
  });

  test("a Wave that keeps no Looks neither sends nor takes them", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const desktop = await phone(service);
    a.saveLook("look-1", { name: "Night", snapshot: "{}", published: false });
    await a.sync();
    desktop.saveLook("look-2", { name: "Day", snapshot: "{}", published: false });
    await desktop.sync({ looks: false });
    assert.deepEqual(
      service.rows().looks.map((row) => row.id),
      ["look-1"],
    );
    assert.deepEqual([...desktop.looks.keys()], ["look-2"]);
  });

  test("a follow made on one phone shows on the other with its level, and an unfollow removes it there", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    saveFollow(a.db, { name: "Massive Attack", deezerId: 2_163 }, "releases", a.now());
    await a.sync();
    const pulled = await b.sync();

    assert.equal(pulled.pulled.follows, true);
    assert.equal(pulled.pulled.dismissedSuggestions, false);
    assert.deepEqual(
      [selectFollow(b.db, "massive attack")?.name, selectFollow(b.db, "Massive Attack")?.level],
      ["Massive Attack", "releases"],
    );
    assert.equal(selectFollow(b.db, "Massive Attack")?.deezerId, 2_163);
    // Applied, not changed on b: nothing goes back up, nor when the same follow is saved again.
    saveFollow(b.db, { name: "Massive Attack", deezerId: 2_163 }, "releases", b.now());
    assert.equal((await b.sync()).pushed, 0);

    saveFollow(b.db, { name: "Massive Attack" }, "shows", b.now());
    await b.sync();
    await a.sync();
    assert.equal(selectFollow(a.db, "Massive Attack")?.level, "shows");

    removeFollow(a.db, "Massive Attack", a.now());
    await a.sync();
    await b.sync();
    assert.equal(selectFollow(b.db, "Massive Attack"), null);
    assert.equal(countFollows(b.db), 0);
  });

  test("a release hidden or a show notified on one phone stays hidden and quiet on the other", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    hideFollowRelease(a.db, "deezer:302127", a.now());
    assert.equal(markShowNotified(a.db, "G5vYZ9Ma1Jb5U", a.now()), true);
    await a.sync();
    await b.sync();

    assert.deepEqual(readFollowReleases(b.db).hidden, ["deezer:302127"]);
    assert.deepEqual(readFollowShows(b.db).notified, ["G5vYZ9Ma1Jb5U"]);
    // The claim another phone made holds here: this phone doesn't notify it again.
    assert.equal(markShowNotified(b.db, "G5vYZ9Ma1Jb5U", b.now()), false);
    assert.equal((await b.sync()).pushed, 0);
  });

  test("Undo of a hidden release reaches the other phone, unless that one hid it since", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const hiddenAt = hideFollowRelease(a.db, "deezer:1", a.now())!;
    await a.sync();
    await b.sync();
    unhideFollowRelease(a.db, "deezer:1", hiddenAt);
    await a.sync();
    await b.sync();
    assert.deepEqual(readFollowReleases(b.db).hidden, []);

    const again = hideFollowRelease(a.db, "deezer:2", a.now())!;
    // Not pulled here yet when Undo is tapped.
    hideFollowRelease(b.db, "deezer:2", again + 500);
    await b.sync();
    unhideFollowRelease(a.db, "deezer:2", again);
    await a.sync();
    await b.sync();
    assert.deepEqual(readFollowReleases(a.db).hidden, ["deezer:2"]);
    assert.deepEqual(readFollowReleases(b.db).hidden, ["deezer:2"]);
  });

  for (const ahead of [false, true])
    describe(`Undo after a push, the phone's clock ${ahead ? "ahead" : "right"}`, () => {
      const setUp = async () => {
        let serviceClock = 1_000_000;
        const service = testSyncService({ now: () => (serviceClock += 100) });
        const a = await phone(service);
        const b = await phone(service);
        for (let tick = 0; ahead && tick < 5_000; tick++) a.now();
        const { playlistId } = createPlaylist(
          a.db,
          "Drive",
          ["Airbag", "Lucky"].map((title) => ({ source: "library", trackId: a.track(title) })),
          a.now(),
        );
        saveFollow(a.db, { name: "ABBA" }, "shows", a.now());
        const lucky = selectPlaylist(a.db, playlistId)!.items[1]!.itemId;
        removePlaylistItems(a.db, playlistId, [lucky], a.now());
        await a.sync();
        await b.sync();
        const follow = selectFollow(a.db, "ABBA")!;
        const unfollowedAt = removeFollow(a.db, "ABBA", a.now())!;
        const hiddenAt = hideFollowRelease(a.db, "deezer:1", a.now())!;
        const replaced = replacePlaylistSongs(a.db, playlistId, [], a.now());
        await a.sync();
        await b.sync();
        const removals = (db: TestDatabase) =>
          selectPlaylistRemovals(db, selectPlaylists(db)[0]!.id).length;
        assert.equal(removals(b.db), 1);
        return {
          a,
          b,
          removals,
          /** A change made by hand on b now, by the service's clock. */
          at: () => (serviceClock += 100),
          undo: () => {
            const undone = [
              restoreFollow(a.db, follow, unfollowedAt),
              unhideFollowRelease(a.db, "deezer:1", hiddenAt),
            ];
            undoPlaylistReplacements(a.db, [replaced], a.now());
            return undone;
          },
        };
      };

      test("brings back what the action took, on both phones", async () => {
        const { a, b, removals, undo } = await setUp();
        assert.deepEqual(undo(), [true, true]);
        await a.sync();
        await b.sync();
        for (const { db } of [a, b]) {
          assert.equal(selectFollow(db, "ABBA")?.level, "shows");
          assert.deepEqual(readFollowReleases(db).hidden, []);
          assert.equal(removals(db), 1);
          assert.deepEqual(playlistTitles(db), [{ name: "Drive", songs: ["Airbag"] }]);
        }
      });

      for (const pulled of [true, false])
        test(`leaves the other phone's newer change, ${pulled ? "pulled" : "not pulled yet"}`, async () => {
          const { a, b, at, undo } = await setUp();
          saveFollow(b.db, { name: "ABBA" }, "releases", at());
          // Shown and hidden again there.
          b.db
            .update(schema.hiddenFollowReleases)
            .set({ changedAt: at(), phoneId: "b", pushed: false })
            .run();
          await b.sync();
          if (pulled) await a.sync();
          assert.deepEqual(undo(), pulled ? [false, false] : [true, true]);
          await a.sync();
          await b.sync();
          for (const { db } of [a, b]) {
            assert.equal(selectFollow(db, "ABBA")?.level, "releases");
            assert.deepEqual(readFollowReleases(db).hidden, ["deezer:1"]);
          }
        });
    });

  test("signing out keeps follows on the phone, and signing in again merges them", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    saveFollow(a.db, { name: "Portishead" }, "releases", a.now());
    await a.sync();
    a.signOut();
    assert.equal(selectFollow(a.db, "Portishead")?.level, "releases");

    // Signed out, a follow stays here, and goes up with the rest at the next sign-in.
    saveFollow(a.db, { name: "Tricky" }, "shows", a.now());
    saveFollow(b.db, { name: "Björk" }, "releases", b.now());
    assert.equal(service.rows().follows.length, 1);
    await a.sync();
    await b.sync();
    assert.deepEqual(
      ["Portishead", "Tricky", "Björk"].map((name) => selectFollow(b.db, name)?.level),
      ["releases", "shows", "releases"],
    );
  });

  test("a suggestion dismissed on one phone is dismissed on the other, and Undo brings it back there", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    dismissFollowSuggestion(a.db, "massive attack", a.now());
    await a.sync();
    const pulled = await b.sync();

    // Only the dismissals read again; the follows didn't change.
    assert.equal(pulled.pulled.dismissedSuggestions, true);
    assert.equal(pulled.pulled.follows, false);
    assert.deepEqual(selectDismissedFollowSuggestions(b.db), ["massive attack"]);
    // Applied, not changed on b: nothing goes back up, nor when it's dismissed again.
    dismissFollowSuggestion(b.db, "massive attack", b.now());
    assert.equal((await b.sync()).pushed, 0);

    undoFollowSuggestionDismissal(a.db, "massive attack", a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(selectDismissedFollowSuggestions(b.db), []);

    // Dismissed again on b after the Undo: a hides it once more.
    dismissFollowSuggestion(b.db, "massive attack", b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(selectDismissedFollowSuggestions(a.db), ["massive attack"]);
  });

  test("signing out keeps dismissed suggestions on the phone, and signing in again merges them", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    dismissFollowSuggestion(a.db, "portishead", a.now());
    await a.sync();
    a.signOut();
    assert.deepEqual(selectDismissedFollowSuggestions(a.db), ["portishead"]);

    // Signed out, a dismissal stays here, and goes up with the rest at the next sign-in.
    dismissFollowSuggestion(a.db, "tricky", a.now());
    dismissFollowSuggestion(b.db, "bjork", b.now());
    assert.equal(service.rows().dismissedSuggestions.length, 1);
    await a.sync();
    await b.sync();
    await a.sync();
    assert.deepEqual(selectDismissedFollowSuggestions(b.db), ["bjork", "portishead", "tricky"]);
    assert.deepEqual(selectDismissedFollowSuggestions(a.db), ["bjork", "portishead", "tricky"]);
  });

  test("a dislike set on one phone shows on the other, a Library song's and a YT Music song's, and so does its removal", async () => {
    const service = testSyncService();
    // The same songs under other Track ids on each phone.
    const a = await phone(service);
    const b = await phone(service, OK_COMPUTER.toReversed());
    assert.notEqual(a.track("Lucky"), b.track("Lucky"));
    setDislikes(
      a.db,
      [disliked(a.track("Lucky"), "Lucky"), disliked("yt:4D7u5KF7SP8", "Teardrop")],
      a.now(),
    );
    await a.sync();
    const pulled = await b.sync();

    assert.equal(pulled.pulled.dislikes, true);
    assert.equal(pulled.pulled.favorites, false);
    assert.deepEqual(
      selectDislikes(b.db).map((row) => [row.key, row.title, row.artists, row.durationMs]),
      [
        ["yt:4D7u5KF7SP8", "Teardrop", ["Radiohead"], 259_000],
        [String(b.track("Lucky")), "Lucky", ["Radiohead"], 259_000],
      ],
    );
    assert.equal(selectDislikes(b.db)[0]?.dislikedAt, selectDislikes(a.db)[0]?.dislikedAt);
    // Applied, not changed on b: nothing goes back up.
    assert.equal((await b.sync()).pushed, 0);

    removeDislikes(b.db, [String(b.track("Lucky")), "yt:4D7u5KF7SP8"], b.now());
    await b.sync();
    assert.equal((await a.sync()).pulled.dislikes, true);
    assert.deepEqual(dislikedTitles(a.db), []);

    // Disliked again after the removal: it comes back on the other phone.
    setDislikes(a.db, [disliked(a.track("Lucky"), "Lucky")], a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(dislikedTitles(b.db), ["Lucky"]);

    // Removed on b and undone after both had the removal: back on a too, at its first date.
    const before = selectDislikes(a.db);
    const removed = removeDislikes(b.db, [String(b.track("Lucky"))], b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(dislikedTitles(a.db), []);
    restoreDislikes(b.db, removed, b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(selectDislikes(a.db), before);
  });

  test("a song disliked on one phone and starred on the other keeps the later mark on both, never both", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    // Disliked on a, then starred on b: the star stays.
    setDislikes(a.db, [disliked(a.track("Lucky"), "Lucky")], a.now());
    setFavorites(b.db, [b.track("Lucky")], true, b.now() + 5_000);
    // Starred on a, then disliked on b: the dislike stays.
    setFavorites(a.db, [a.track("Airbag")], true, a.now());
    setDislikes(b.db, [disliked(b.track("Airbag"), "Airbag")], b.now() + 5_000);
    await a.sync();
    const pulled = await b.sync();
    assert.equal(pulled.pulled.favorites, true);
    assert.equal(pulled.pulled.dislikes, true);
    await a.sync();
    await b.sync();

    for (const each of [a, b]) {
      assert.deepEqual(favoriteTitles(each.db), ["Lucky"]);
      assert.deepEqual(dislikedTitles(each.db), ["Airbag"]);
    }
    // The account holds the removals too, so a third phone sees one mark per song.
    const live = (rows: readonly { readonly deleted: boolean }[]) =>
      rows.filter((row) => !row.deleted).length;
    assert.deepEqual([live(service.rows().favorites), live(service.rows().dislikes)], [1, 1]);
    const c = await phone(service);
    await c.sync();
    assert.deepEqual(favoriteTitles(c.db), ["Lucky"]);
    assert.deepEqual(dislikedTitles(c.db), ["Airbag"]);
    // Settled: nothing more goes up from anyone.
    assert.deepEqual(
      [(await a.sync()).pushed, (await b.sync()).pushed, (await c.sync()).pushed],
      [0, 0, 0],
    );

    // The removed mark set again later wins, as any later change does.
    setDislikes(a.db, [disliked(a.track("Lucky"), "Lucky")], a.now() + 60_000);
    setFavorites(a.db, [a.track("Lucky")], false, a.now() + 60_000);
    await a.sync();
    await b.sync();
    assert.deepEqual(favoriteTitles(b.db), []);
    assert.deepEqual(dislikedTitles(b.db).toSorted(), ["Airbag", "Lucky"]);
  });

  test("a YT Music song disliked while streamed loses to a later star of its download on another phone", async () => {
    const service = testSyncService();
    const downloaded = { ...EXIT_MUSIC, videoId: "4D7u5KF7SP8" };
    const a = await phone(service);
    const b = await phone(service, [...OK_COMPUTER, downloaded]);
    setDislikes(a.db, [disliked("yt:4D7u5KF7SP8", "Exit Music")], a.now());
    setFavorites(b.db, [b.track("Exit Music")], true, b.now() + 5_000);
    await a.sync();
    await b.sync({ songsChanged: true });
    await a.sync();

    assert.deepEqual(dislikedTitles(b.db), []);
    assert.deepEqual(favoriteTitles(b.db), ["Exit Music"]);
    // The song came to a as a missing song, with its star and without the dislike.
    assert.deepEqual(dislikedTitles(a.db), []);
    assert.deepEqual(favoriteTitles(a.db), ["Exit Music"]);
  });

  test("a dislike of a song the phone lacks waits for the song, and signing in again merges dislikes", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    const b = await phone(service);
    setDislikes(a.db, [disliked(a.track("Exit Music"), "Exit Music")], a.now());
    await a.sync();
    await b.sync();
    // The song came in as a missing song, and its dislike with it.
    assert.deepEqual(
      selectDislikes(b.db).map((row) => row.key),
      [String(b.track("Exit Music"))],
    );

    b.signOut();
    setDislikes(b.db, [disliked(b.track("Lucky"), "Lucky")], b.now());
    assert.equal(service.rows().dislikes.length, 1);
    await b.sync();
    await a.sync();
    assert.deepEqual(dislikedTitles(a.db).toSorted(), ["Exit Music", "Lucky"]);
  });

  test("Undo of an unstar that already synced brings the star back on every phone, at its date", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const starredAt = a.now() - 60_000;
    setFavorites(a.db, [a.track("Airbag")], true, starredAt);
    await a.sync();
    await b.sync();

    const { unstarred } = setFavorites(a.db, [a.track("Airbag")], false, a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(favoriteTitles(b.db), []);

    restoreStars(a.db, unstarred, a.now());
    await a.sync();
    await b.sync();
    for (const { db } of [a, b])
      assert.deepEqual(
        listFavorites(db).map((row) => [row.title, row.starredAt]),
        [["Airbag", starredAt]],
      );
  });

  test("pulling the account from the start again brings the dislikes an older Wave read past, and changes nothing else", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service, OK_COMPUTER.toReversed());
    createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Airbag") }], a.now());
    setFavorites(a.db, [a.track("Airbag"), a.track("Paranoid Android")], true, a.now());
    setFavorites(a.db, [a.track("Paranoid Android")], false, a.now());
    endPlay(
      a.db,
      recordPlay(a.db, played(a.track("Airbag"), 5_000)),
      played(a.track("Airbag"), 5_000),
    );
    saveFollow(a.db, { name: "Massive Attack", deezerId: 2_163 }, "releases", a.now());
    a.setPreference("settings.theme", '{"primary":"rose"}');
    setDislikes(
      a.db,
      [disliked(a.track("Lucky"), "Lucky"), disliked("yt:4D7u5KF7SP8", "Teardrop")],
      a.now(),
    );
    await a.sync();
    await b.sync();
    // As a Wave from before dislikes leaves b: the cursor past the dislikes, none of them kept.
    b.db.delete(schema.dislikes).run();
    assert.equal((await b.sync()).pulled.dislikes, false);
    const held = () => ({
      playlists: playlistTitles(b.db),
      favorites: favoriteTitles(b.db),
      plays: playCounts(b.db),
      follows: countFollows(b.db),
      preferences: [...b.stored],
    });
    const before = held();

    // What migration 0064 does as b updates.
    b.db.update(schema.syncState).set({ cursor: null }).run();
    const again = await b.sync();

    assert.deepEqual(dislikedTitles(b.db).toSorted(), ["Lucky", "Teardrop"]);
    assert.deepEqual(again.pulled, {
      songs: false,
      library: false,
      playlists: false,
      favorites: false,
      plays: false,
      playRemovals: false,
      follows: false,
      dismissedSuggestions: false,
      invites: false,
      dislikes: true,
      preferences: [],
      looks: [],
    });
    assert.equal(again.pushed, 0);
    assert.deepEqual(held(), before);
    // The account heard nothing new either: a has nothing to pull.
    assert.equal((await a.sync()).pulled.dislikes, false);
  });

  test("signing in on a phone with its own Library loses nothing from either side", async () => {
    const service = testSyncService();
    const a = await phone(service);
    createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Airbag") }], a.now());
    setFavorites(a.db, [a.track("Airbag")], true, a.now());
    endPlay(
      a.db,
      recordPlay(a.db, played(a.track("Airbag"), 5_000)),
      played(a.track("Airbag"), 5_000),
    );
    await a.sync();

    // b was used signed out: a Library of its own, with a playlist of the same name.
    const b = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    createPlaylist(b.db, "Drive", [{ source: "library", trackId: b.track("Lucky") }], b.now());
    setFavorites(b.db, [b.track("Lucky"), b.track("Exit Music")], true, b.now());
    endPlay(
      b.db,
      recordPlay(b.db, played(b.track("Lucky"), 6_000)),
      played(b.track("Lucky"), 6_000),
    );
    await b.sync();
    await a.sync();

    for (const side of [a, b]) {
      // Two playlists named Drive stay two.
      assert.deepEqual(
        playlistTitles(side.db)
          .map((row) => `${row.name}: ${row.songs.join(", ")}`)
          .toSorted(),
        ["Drive: Airbag", "Drive: Lucky"],
      );
    }
    assert.deepEqual(favoriteTitles(b.db).toSorted(), ["Airbag", "Exit Music", "Lucky"]);
    // a lacks Exit Music's file: it's a missing song there, starred.
    assert.deepEqual(favoriteTitles(a.db).toSorted(), ["Airbag", "Exit Music", "Lucky"]);
    assert.deepEqual(
      playCounts(a.db).map((row) => row[0]),
      ["airbag", "lucky"],
    );
    assert.deepEqual(playCounts(a.db), playCounts(b.db));
    assert.equal(service.rows().songs.filter((song) => !song.deleted).length, 4);
  });

  test("an account song the phone lacks comes in as a missing song, with its star, entries and plays, and its file fills it in", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    const exit = a.track("Exit Music");
    createPlaylist(
      a.db,
      "Night",
      [
        { source: "library", trackId: a.track("Lucky") },
        { source: "library", trackId: exit },
      ],
      a.now(),
    );
    setFavorites(a.db, [exit], true, a.now());
    endPlay(a.db, recordPlay(a.db, played(exit, 7_000)), played(exit, 7_000));
    await a.sync();

    const b = await phone(service);
    const pulled = await b.sync();
    assert.ok(pulled.pulled.songs);
    assert.deepEqual(playlistTitles(b.db), [{ name: "Night", songs: ["Lucky", "Exit Music"] }]);
    assert.deepEqual(favoriteTitles(b.db), ["Exit Music"]);
    assert.deepEqual(playCounts(b.db), playCounts(a.db));
    assert.deepEqual(files(b.db), [
      ["Airbag", true],
      ["Paranoid Android", true],
      ["Exit Music", false],
      ["Lucky", true],
    ]);
    // Nothing the phone lacks goes back up as removed, and a sync with nothing new pulls only.
    assert.equal((await b.sync()).pushed, 0);
    assert.deepEqual(favoriteTitles(a.db), ["Exit Music"]);

    // The file comes (Syncthing): it fills the missing song in, the same Track.
    const missing = b.track("Exit Music");
    assert.equal(b.addFile(EXIT_MUSIC), missing);
    await b.sync({ songsChanged: true });
    assert.deepEqual(files(b.db).at(2), ["Exit Music", true]);
    assert.deepEqual(playlistTitles(b.db), [{ name: "Night", songs: ["Lucky", "Exit Music"] }]);
    assert.deepEqual(favoriteTitles(b.db), ["Exit Music"]);
    assert.deepEqual(playCounts(b.db), playCounts(a.db));
    assert.equal(service.rows().songs.length, 4);
  });

  test("a fresh install signed in shows the whole Library at once, every song missing, and files fill it in without doubles", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    await a.sync();

    const b = await phone(service, []);
    await b.sync();
    assert.deepEqual(
      selectAlbums(b.db, undefined).map((album) => [album.title, album.trackCount]),
      [["OK Computer", 4]],
    );
    assert.ok(files(b.db).every(([, file]) => !file));

    for (const song of OK_COMPUTER) b.addFile(song);
    await b.sync({ songsChanged: true });
    assert.deepEqual(files(b.db), [
      ["Airbag", true],
      ["Paranoid Android", true],
      ["Exit Music", false],
      ["Lucky", true],
    ]);
    // Nothing went up twice, and the account still has the song b lacks.
    assert.equal(service.rows().songs.filter((song) => !song.deleted).length, 4);
  });

  test("a download fills in the missing song it was asked for, even tagged otherwise, keeping its places, star and plays", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    const exit = a.track("Exit Music");
    createPlaylist(
      a.db,
      "Night",
      [
        { source: "library", trackId: exit },
        { source: "library", trackId: a.track("Lucky") },
      ],
      a.now(),
    );
    setFavorites(a.db, [exit], true, a.now());
    endPlay(a.db, recordPlay(a.db, played(exit, 7_000)), played(exit, 7_000));
    await a.sync();

    const b = await phone(service, []);
    await b.sync();
    const missing = b.track("Exit Music");
    // YouTube Music's file says another title and album: by its tags it's another recording.
    b.download(
      { title: "Exit Music (For a Film)", album: "OK Computer OKNOTOK", artist: "Radiohead" },
      missing,
    );
    const filled = b.db
      .select({ id: schema.tracks.id, path: schema.tracks.path })
      .from(schema.tracks)
      .where(eq(schema.tracks.id, missing))
      .get();
    assert.equal(filled?.path, "/Music/OK Computer OKNOTOK/Exit Music (For a Film).mp3");
    assert.deepEqual(selectFavoriteTrackIds(b.db), [missing]);
    assert.deepEqual(
      selectPlaylist(b.db, selectPlaylists(b.db)[0]?.id ?? -1)?.items.map((item) =>
        item.source === "library" ? item.track.id : null,
      ),
      [missing, b.track("Lucky")],
    );
    assert.equal(playCounts(b.db).length, 1);

    // It stays the account's song: nothing new goes up, and it doesn't come back missing.
    await b.sync({ songsChanged: true });
    assert.equal(service.rows().songs.filter((song) => !song.deleted).length, 4);
    assert.equal(
      b.db
        .select()
        .from(schema.tracks)
        .all()
        .filter((track) => track.path === null).length,
      3,
    );
    assert.deepEqual(favoriteTitles(a.db), ["Exit Music"]);
  });

  test("files a scan no longer finds while signed in become missing songs, and the account keeps them", async () => {
    const service = testSyncService();
    const a = await phone(service);
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await a.sync();

    a.loseFiles(["Airbag", "Paranoid Android", "Lucky"]);
    await a.sync({ songsChanged: true });
    assert.ok(files(a.db).every(([, file]) => !file));
    assert.equal(files(a.db).length, 3);
    assert.deepEqual(favoriteTitles(a.db), ["Lucky"]);
    assert.equal(service.rows().songs.filter((song) => !song.deleted).length, 3);
    assert.equal(service.rows().favorites.filter((star) => !star.deleted).length, 1);

    // The folder is back: the files fill their songs in again.
    for (const song of OK_COMPUTER) a.addFile(song);
    assert.ok(files(a.db).every(([, file]) => file));
    assert.equal(files(a.db).length, 3);
  });

  test("Remove from Library and Delete take the song out of the account, and other phones lose it at their next pull", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    await a.sync();
    const b = await phone(service, []);
    await b.sync();

    // b removes a song it doesn't have; a deletes one it has.
    b.remove("Exit Music");
    await b.sync();
    a.remove("Lucky");
    await a.sync({ songsChanged: true });
    await b.sync();
    await a.sync();

    assert.deepEqual(
      service
        .rows()
        .songs.flatMap((song) => (song.deleted ? [] : [song.title]))
        .toSorted(),
      ["Airbag", "Paranoid Android"],
    );
    assert.deepEqual(
      files(b.db).map(([title]) => title),
      ["Airbag", "Paranoid Android"],
    );
    // a has Exit Music's file: a pull never takes a file's song away.
    assert.deepEqual(
      files(a.db).map(([title]) => title),
      ["Airbag", "Paranoid Android", "Exit Music"],
    );
  });

  test("a file a scan skips as a voice note leaves the Library and the account with its entries, keeps its star, and never comes back as a missing song", async () => {
    const service = testSyncService();
    const voiceNote: Song = {
      title: "PTT-20260412-WA0017",
      album: "Unknown Album",
      artist: "Unknown Artist",
      durationMs: 12_000,
    };
    const a = await phone(service, [...OK_COMPUTER, voiceNote]);
    setFavorites(a.db, [a.track(voiceNote.title)], true, a.now());
    createPlaylist(
      a.db,
      "Night",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: a.track(voiceNote.title) },
      ],
      a.now(),
    );
    await a.sync();
    const b = await phone(service, []);
    await b.sync();
    assert.equal(files(b.db).length, 4);

    a.skipFile(voiceNote.title);
    await a.sync({ songsChanged: true });
    await b.sync();
    await a.sync();

    for (const db of [a.db, b.db]) {
      assert.deepEqual(
        files(db).map(([title]) => title),
        ["Airbag", "Paranoid Android", "Lucky"],
      );
      assert.deepEqual(favoriteTitles(db), []);
      // Only Remove from Favorites unstars: the star stays, as a favorite without a file.
      assert.deepEqual(withoutFileTitles(db), [voiceNote.title]);
      assert.deepEqual(playlistTitles(db), [{ name: "Night", songs: ["Airbag"] }]);
    }
    assert.deepEqual(
      selectSkippedFiles(a.db, ["/Music"]).map((file) => file.path),
      ["/Music/Unknown Album/PTT-20260412-WA0017.mp3"],
    );
  });

  test("a removed song keeps its star on every phone, and its entries stay as the song without a file, or the file's song on a phone that has it", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    const exit = a.track("Exit Music");
    const lucky = a.track("Lucky");
    createPlaylist(
      a.db,
      "Night",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: lucky },
        { source: "library", trackId: exit },
      ],
      a.now(),
    );
    setFavorites(a.db, [lucky, exit], true, a.now());
    await a.sync();
    const starredAt = listFavorites(a.db).map((row) => [row.title, row.starredAt]);
    const b = await phone(service);
    await b.sync();
    // d has neither file: both are missing songs there.
    const d = await phone(service, []);
    await d.sync();
    assert.deepEqual(favoriteTitles(b.db).toSorted(), ["Exit Music", "Lucky"]);

    // a deletes Lucky, which b has the file of; b removes Exit Music, which it lacks.
    a.remove("Lucky");
    await a.sync({ songsChanged: true });
    b.remove("Exit Music");
    await b.sync();
    await a.sync();

    // A phone with the file keeps it starred; one without keeps a favorite without a file.
    assert.deepEqual(favoriteTitles(a.db), ["Exit Music"]);
    assert.deepEqual(withoutFileTitles(a.db), ["Lucky"]);
    assert.deepEqual(favoriteTitles(b.db), ["Lucky"]);
    assert.deepEqual(withoutFileTitles(b.db), ["Exit Music"]);
    // Each keeps the date it was starred.
    assert.deepEqual(
      [
        ...listFavorites(b.db).map((row) => [row.title, row.starredAt]),
        ...selectFavoritesWithoutFile(b.db).map((row) => [row.song.song.title, row.addedAt]),
      ].toSorted(),
      starredAt.toSorted(),
    );
    // No star tombstone went up.
    assert.ok(service.rows().favorites.every((star) => !star.deleted));
    // A phone whose missing songs leave keeps their stars, and has nothing to send.
    await d.sync();
    assert.deepEqual(
      files(d.db).map(([title]) => title),
      ["Airbag", "Paranoid Android"],
    );
    assert.deepEqual(withoutFileTitles(d.db), ["Exit Music", "Lucky"]);
    assert.equal((await d.sync()).pushed, 0);
    // Each entry stays in its place, as the song without a file.
    for (const db of [a.db, b.db]) {
      assert.deepEqual(playlistTitles(db), [
        { name: "Night", songs: ["Airbag", "yt:Lucky", "yt:Exit Music"] },
      ]);
    }
    assert.deepEqual(
      files(b.db).map(([title]) => title),
      ["Airbag", "Paranoid Android", "Lucky"],
    );
    // A phone with the file shows its song there once its scan ends.
    a.scanEnds();
    b.scanEnds();
    await a.sync();
    await b.sync();
    await a.sync();
    assert.deepEqual(playlistTitles(a.db), [
      { name: "Night", songs: ["Airbag", "yt:Lucky", "Exit Music"] },
    ]);
    assert.deepEqual(playlistTitles(b.db), [
      { name: "Night", songs: ["Airbag", "Lucky", "yt:Exit Music"] },
    ]);
    // The changes went up once.
    assert.equal((await a.sync()).pushed, 0);
    assert.equal((await b.sync()).pushed, 0);
    // A phone signing in later gets the entries, and the stars as favorites without a file.
    const c = await phone(service, []);
    await c.sync();
    assert.deepEqual(favoriteTitles(c.db), []);
    assert.deepEqual(withoutFileTitles(c.db), ["Exit Music", "Lucky"]);
    assert.deepEqual(playlistTitles(c.db), [
      { name: "Night", songs: ["Airbag", "yt:Lucky", "yt:Exit Music"] },
    ]);
  });

  test("a song unstarred and then deleted before the next push leaves Favorites on every phone", async () => {
    const service = testSyncService();
    const a = await phone(service);
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await a.sync();
    const b = await phone(service);
    await b.sync();
    assert.deepEqual(favoriteTitles(b.db), ["Lucky"]);

    // Offline on a: Remove from Favorites, then Delete, with no push between.
    setFavorites(a.db, [a.track("Lucky")], false, a.now());
    a.remove("Lucky");
    await a.sync({ songsChanged: true });
    await b.sync();

    assert.deepEqual(withoutFileTitles(a.db), []);
    assert.deepEqual(favoriteTitles(b.db), []);
    assert.deepEqual(withoutFileTitles(b.db), []);
    // A phone signing in later doesn't get it back.
    const c = await phone(service, []);
    await c.sync();
    assert.deepEqual(withoutFileTitles(c.db), []);
  });

  test("a download of another release is another song: the starred song stays starred, and so does a phone's file of it", async () => {
    const service = testSyncService();
    const a = await phone(service);
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await a.sync();
    const b = await phone(service);
    await b.sync();
    // b deletes its file of Lucky: the song stays starred there, without a file.
    b.remove("Lucky");
    await b.sync({ songsChanged: true });
    await a.sync();
    assert.deepEqual(withoutFileTitles(b.db), ["Lucky"]);
    assert.deepEqual(favoriteTitles(a.db), ["Lucky"]);

    // b downloads Lucky tagged as another release: another album, so another song (#2468).
    b.addFile(LUCKY_REMASTERED);
    assert.deepEqual(favoriteTitles(b.db), []);
    assert.deepEqual(withoutFileTitles(b.db), ["Lucky"]);
    await b.sync({ songsChanged: true });
    await a.sync();

    // a's file keeps its star.
    assert.ok(favoriteTitles(a.db).includes("Lucky"));
    assert.ok(service.rows().favorites.every((star) => !star.deleted));
    assert.equal((await b.sync()).pushed, 0);
  });

  test("a file retagged to another recording key takes its star and entries along, and its old version leaves the account", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const lucky = a.track("Lucky");
    createPlaylist(
      a.db,
      "Night",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: lucky },
      ],
      a.now(),
    );
    setFavorites(a.db, [lucky], true, a.now());
    endPlay(a.db, recordPlay(a.db, played(lucky, 7_000)), played(lucky, 7_000));
    await a.sync();
    // b has the files, still tagged as they were; c has none.
    const b = await phone(service);
    await b.sync();
    const c = await phone(service, []);
    await c.sync();

    const LUCKY = OK_COMPUTER[2] as FixtureTrack;
    a.retag(LUCKY, { title: "Lucky (Remastered)" });
    await a.sync({ songsChanged: true });
    await b.sync();
    await c.sync();
    await a.sync();

    // a shows its file once, under its new tags, with its star, place and plays.
    assert.deepEqual(files(a.db), [
      ["Airbag", true],
      ["Paranoid Android", true],
      ["Lucky (Remastered)", true],
    ]);
    assert.deepEqual(favoriteTitles(a.db), ["Lucky (Remastered)"]);
    assert.deepEqual(playlistTitles(a.db), [
      { name: "Night", songs: ["Airbag", "Lucky (Remastered)"] },
    ]);
    assert.equal(playCounts(a.db).length, 1);
    assert.deepEqual(
      service
        .rows()
        .songs.flatMap((song) => (song.deleted ? [] : [song.title]))
        .toSorted(),
      ["Airbag", "Lucky (Remastered)", "Paranoid Android"],
    );
    // c, with no file, has only the new version, starred and in its place.
    assert.deepEqual(files(c.db), [
      ["Airbag", false],
      ["Paranoid Android", false],
      ["Lucky (Remastered)", false],
    ]);
    assert.deepEqual(favoriteTitles(c.db), ["Lucky (Remastered)"]);
    assert.deepEqual(playlistTitles(c.db), [
      { name: "Night", songs: ["Airbag", "Lucky (Remastered)"] },
    ]);
    // b keeps its file as it's tagged there, once: it is the new version's song (a remaster note is
    // the same recording), starred and in its place (#2647).
    assert.deepEqual(files(b.db), [
      ["Airbag", true],
      ["Paranoid Android", true],
      ["Lucky", true],
    ]);
    assert.deepEqual(favoriteTitles(b.db), ["Lucky"]);
    assert.deepEqual(playlistTitles(b.db), [{ name: "Night", songs: ["Airbag", "Lucky"] }]);
    assert.equal((await a.sync()).pushed, 0);
    assert.equal((await b.sync()).pushed, 0);
  });

  test("a deleted song's file coming back meets its star again, as the Library favorite starred when it was", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const starredAt = a.now();
    setFavorites(a.db, [a.track("Lucky")], true, starredAt);
    await a.sync();
    a.remove("Lucky");
    await a.sync({ songsChanged: true });
    assert.deepEqual(withoutFileTitles(a.db), ["Lucky"]);

    a.addFile(OK_COMPUTER.find((song) => song.title === "Lucky") as Song);
    await a.sync({ songsChanged: true });

    assert.deepEqual(withoutFileTitles(a.db), []);
    assert.deepEqual(
      listFavorites(a.db).map((row) => [row.title, row.starredAt]),
      [["Lucky", starredAt]],
    );
    const b = await phone(service, []);
    await b.sync();
    assert.deepEqual(
      listFavorites(b.db).map((row) => [row.title, row.starredAt]),
      [["Lucky", starredAt]],
    );
    assert.deepEqual(withoutFileTitles(b.db), []);
  });

  test("signing out keeps favorites without a file, and the stars of the missing songs that leave", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    setFavorites(a.db, [a.track("Lucky"), a.track("Exit Music")], true, a.now());
    a.remove("Exit Music");
    await a.sync({ songsChanged: true });
    const b = await phone(service, [OK_COMPUTER[0] as FixtureTrack]);
    await b.sync();
    assert.deepEqual(withoutFileTitles(b.db), ["Exit Music"]);

    b.signOut();

    assert.deepEqual(files(b.db), [["Airbag", true]]);
    assert.deepEqual(withoutFileTitles(b.db), ["Exit Music", "Lucky"]);
    // Signing in again joins anew, and the stars come back where the songs do.
    await b.sync();
    assert.deepEqual(favoriteTitles(b.db), ["Lucky"]);
    assert.deepEqual(withoutFileTitles(b.db), ["Exit Music"]);
    assert.ok(service.rows().favorites.every((star) => !star.deleted));
  });

  test("signing out leaves no missing song, and a playlist entry of one becomes a YT Music entry or leaves", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, { ...EXIT_MUSIC, videoId: "exit-video" }]);
    createPlaylist(
      a.db,
      "Night",
      [
        { source: "library", trackId: a.track("Lucky") },
        { source: "library", trackId: a.track("Exit Music") },
        { source: "library", trackId: a.track("Airbag") },
      ],
      a.now(),
    );
    await a.sync();
    const b = await phone(service, [OK_COMPUTER[0] as FixtureTrack]);
    await b.sync();

    b.signOut();
    assert.deepEqual(files(b.db), [["Airbag", true]]);
    assert.deepEqual(playlistTitles(b.db), [{ name: "Night", songs: ["yt:Exit Music", "Airbag"] }]);
    // Signing in again joins anew: the missing songs come back, the YT Music entry stays one.
    await b.sync();
    assert.equal(files(b.db).length, 4);
  });

  test("a pull that lands after signing out changes nothing: no missing song comes back", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, EXIT_MUSIC]);
    await a.sync();
    const b = await phone(service, [OK_COMPUTER[0] as FixtureTrack]);
    await b.sync();
    b.signOut();

    // Signed in again, and out while the first pull is on its way.
    const signedOutMidPull: SyncTransport = {
      request: async (method, path, body) => {
        const response = await service.request(method, path, body);
        if (path.startsWith("/v1/pull")) b.signOut();
        return response;
      },
    };
    await assert.rejects(b.sync({ to: signedOutMidPull }), { code: "ERR_WAVE_SIGNED_OUT" });
    assert.deepEqual(files(b.db), [["Airbag", true]]);
    assert.equal(selectJoinedAccount(b.db), null);
  });

  test("signing in again joins as the first time does: everything goes up to the account", async () => {
    const first = testSyncService();
    const a = await phone(first);
    createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Airbag") }], a.now());
    a.setPreference("settings.glass", "{}");
    endPlay(
      a.db,
      recordPlay(a.db, played(a.track("Airbag"), 5_000)),
      played(a.track("Airbag"), 5_000),
    );
    await a.sync();

    const second = testSyncService();
    await a.sync({ to: second, account: "bea@example.com" });
    const rows = second.rows();
    assert.deepEqual(
      [rows.songs.length, rows.playlists.length, rows.playlistEntries.length],
      [3, 1, 1],
    );
    assert.deepEqual([rows.preferences.length, rows.plays.length], [1, 1]);
  });

  test("a sync's database work waits for the app's free turns, and still finishes", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    createPlaylist(a.db, "Day", [{ source: "library", trackId: a.track("Lucky") }], a.now());
    await a.sync();

    let open = false;
    let turns = 0;
    const waiting: (() => void)[] = [];
    const turn = (): Promise<void> => {
      turns += 1;
      return open ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve));
    };
    const syncing = b.sync({ turn });
    for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
    // The owner is busy: the sync waits, with nothing of the account's applied yet.
    assert.equal(waiting.length, 1);
    assert.deepEqual(playlistTitles(b.db), []);

    open = true;
    for (const release of waiting.splice(0)) release();
    await syncing;
    assert.deepEqual(playlistTitles(b.db), [{ name: "Day", songs: ["Lucky"] }]);
    // Joining, the pulled page, settling and the push's read (nothing to push): a turn each.
    assert.equal(turns, 4);
  });

  test("entries waiting for their song take it before the account rewrites them, merges told", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const stream = (videoId: string, title: string) => ({
      source: "stream" as const,
      song: { ...streamedSong(videoId, OK_COMPUTER[0]!).song, title, album: null, albumId: null },
    });
    const { playlistId } = createPlaylist(a.db, "Day", [stream("v1", "One")], a.now());
    await a.sync();
    await b.sync();
    // As the Library opened with it waiting: it is one song's video under another's name.
    b.db.run(sql`UPDATE playlist_items SET song_id = NULL`);
    b.db.run(sql`DELETE FROM song_aliases`);
    b.db.run(sql`DELETE FROM songs`);
    for (const { song } of [stream("v1", "Zero"), stream("v8", "One")]) {
      const { candidate, credit } = streamCandidate(song, null);
      linkToSong(b.db, candidate, credit);
    }
    fixPlaylistLinkRuns(b.db);
    const [entry] = selectPlaylistEntries(a.db, playlistId);
    assert.ok(entry);
    a.db.run(sql`UPDATE playlist_items SET yt_song = ${JSON.stringify(stream("v3", "Three").song)},
      changed_at = ${a.now()}, pushed = 0 WHERE id = ${entry.itemId}`);
    await a.sync();

    const { pulled } = await b.sync();
    assert.ok(pulled.playlists && pulled.favorites && pulled.plays, "the merge is told");
    // The song it was stays, with its video and both names.
    const aliases = b.db
      .all<{ alias: string }>(
        sql`SELECT alias FROM song_aliases WHERE song_id =
        (SELECT song_id FROM song_aliases WHERE alias = 'v:v1')`,
      )
      .map((row) => row.alias);
    assert.ok(aliases.includes("v:v8"));
    assert.ok(aliases.some((alias) => alias.startsWith("c:one")));
    assert.deepEqual(b.db.all(sql`SELECT 1 FROM playlist_items WHERE song_id IS NULL`), []);
  });

  test("signing out while a pulled page waits for its turn applies none of it", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    createPlaylist(a.db, "Day", [{ source: "library", trackId: a.track("Lucky") }], a.now());
    await a.sync();

    let turns = 0;
    let release = (): void => {};
    // The first turn (joining) is free; the pulled page's waits.
    const turn = (): Promise<void> =>
      ++turns === 1 ? Promise.resolve() : new Promise((resolve) => (release = resolve));
    const syncing = b.sync({ turn });
    for (let i = 0; i < 50 && turns < 2; i++) await new Promise((r) => setImmediate(r));
    assert.equal(turns, 2);
    b.signOut();
    release();
    await assert.rejects(syncing, { code: "ERR_WAVE_SIGNED_OUT" });
    assert.deepEqual(playlistTitles(b.db), []);
  });

  test("a request refused for the request rate goes again after a wait", async () => {
    const service = testSyncService();
    const a = await phone(service);
    service.refuse = 2;
    await a.sync();
    assert.equal(service.rows().songs.length, 3);
  });

  test("a push refused for a table's row limit keeps the Library and the account, and goes up once there's room", async () => {
    const service = testSyncService();
    const a = await phone(service);
    await a.sync();
    const account = selectJoinedAccount(a.db);

    service.rowLimits = { favorites: 1 };
    setFavorites(a.db, [a.track("Airbag"), a.track("Lucky")], true, a.now());
    await assert.rejects(a.sync());
    assert.deepEqual(service.rows().favorites, []);
    assert.deepEqual(
      selectFavoriteTrackIds(a.db).toSorted(),
      [a.track("Airbag"), a.track("Lucky")].toSorted(),
    );
    assert.equal(selectJoinedAccount(a.db), account);

    service.rowLimits = {};
    await a.sync();
    assert.equal(service.rows().favorites.length, 2);
  });

  test("a phone whose clock runs ahead takes the service's time for what it pushed, and a later change elsewhere wins", async () => {
    let serviceClock = 100;
    const service = testSyncService({ now: () => serviceClock });
    const a = await phone(service);
    const b = await phone(service);
    // A's clock runs far ahead of B's and of the service's.
    for (let tick = 0; tick < 500; tick++) a.now();
    const { playlistId } = createPlaylist(a.db, "Drive", [], a.now());
    await a.sync();

    const held = () =>
      a.db
        .select({ changedAt: schema.playlists.changedAt, pushed: schema.playlists.pushed })
        .from(schema.playlists)
        .where(eq(schema.playlists.id, playlistId))
        .get();
    assert.deepEqual(held(), { changedAt: 100, pushed: true });
    assert.equal(service.rows().playlists[0]?.changedAt, 100);
    // It agrees with the service: nothing goes up again.
    const before = service.requests.length;
    assert.equal((await a.sync()).pushed, 0);
    assert.ok(!service.requests.slice(before).includes("POST /v1/push"));

    serviceClock = 200;
    await b.sync();
    renamePlaylist(b.db, selectPlaylists(b.db)[0]?.id ?? -1, "Road", b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(
      selectPlaylists(a.db).map((row) => row.name),
      ["Road"],
    );
    assert.deepEqual(held(), { changedAt: 200, pushed: true });
  });

  test("a row changed again while its push was on its way keeps its own time and goes up again", async () => {
    let serviceClock = 100;
    const service = testSyncService({ now: () => ++serviceClock });
    const a = await phone(service);
    const { playlistId } = createPlaylist(a.db, "Drive", [], a.now());
    let renamed = false;
    await a.sync({
      to: {
        request: async (method, path, body) => {
          const answer = await service.request(method, path, body);
          if (method === "POST" && !renamed) {
            renamed = true;
            renamePlaylist(a.db, playlistId, "Road", a.now());
          }
          return answer;
        },
      },
    });
    assert.deepEqual(
      service.rows().playlists.map((row) => (row.deleted ? null : row.name)),
      ["Road"],
    );
    assert.equal((await a.sync()).pushed, 0);
  });

  test("a push answered by a service that names no corrected rows still succeeds", async () => {
    const service = testSyncService({ now: () => 100 });
    const a = await phone(service);
    createPlaylist(a.db, "Drive", [], a.now());
    const result = await a.sync({
      to: {
        request: async (method, path, body) => {
          const answer = await service.request(method, path, body);
          if (method !== "POST") return answer;
          const { accepted } = JSON.parse(answer.body) as { accepted: unknown };
          return { status: answer.status, body: JSON.stringify({ accepted }) };
        },
      },
    });
    assert.ok(result.pushed > 0);
    assert.equal(service.rows().playlists[0]?.changedAt, 100);
    assert.equal((await a.sync()).pushed, 0);
  });

  test("changes made offline wait and go up in full once online", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    await a.sync();
    service.offline = true;

    createPlaylist(a.db, "Day", [{ source: "library", trackId: a.track("Lucky") }], a.now());
    setFavorites(a.db, [a.track("Airbag")], true, a.now());
    const play = recordPlay(a.db, played(a.track("Lucky"), a.now()));
    endPlay(a.db, play, played(a.track("Lucky"), a.now(), { listenedMs: 259_000 }));
    await assert.rejects(a.sync());

    service.offline = false;
    await a.sync();
    await b.sync();
    assert.deepEqual(playlistTitles(b.db), [{ name: "Day", songs: ["Lucky"] }]);
    assert.deepEqual(selectFavoriteTrackIds(b.db), [b.track("Airbag")]);
    assert.deepEqual(playCounts(b.db), playCounts(a.db));
  });
});

test("playlist removal and Undo sync the same entries and order to another phone", async () => {
  const service = testSyncService();
  const a = await phone(service);
  const b = await phone(service);
  const { playlistId } = createPlaylist(
    a.db,
    "Undo",
    [
      { source: "library", trackId: a.track("Airbag") },
      {
        source: "stream",
        song: {
          videoId: "stream",
          title: "Stream",
          artists: ["Guest"],
          album: null,
          durationMs: 180000,
          artworkUrl: null,
          explicit: false,
        },
      },
      {
        source: "unsearched",
        song: {
          title: "Pending",
          artists: ["Guest"],
          album: null,
          durationMs: null,
          artworkUrl: null,
        },
      },
      { source: "library", trackId: a.track("Lucky") },
    ],
    a.now(),
  );
  await a.sync();
  await b.sync();
  const onB = selectPlaylists(b.db)[0]!.id;
  const original = selectPlaylist(b.db, onB)!.items;
  const removed = selectPlaylist(a.db, playlistId)!.items.slice(1, 3);
  const removal = removePlaylistItems(
    a.db,
    playlistId,
    removed.map((e) => e.itemId),
    a.now(),
  );
  await a.sync();
  await b.sync();
  assert.deepEqual(
    selectPlaylist(b.db, onB)!.items.map((e) => e.source),
    ["library", "library"],
  );
  restorePlaylistItems(a.db, removal, a.now());
  await a.sync();
  await b.sync();
  assert.deepEqual(selectPlaylist(b.db, onB)!.items, original);
});

test("a scanned original release date reaches another phone independently of Year", async () => {
  const service = testSyncService();
  const first = await phone(service, []);
  const second = await phone(service, []);
  first.addFile({
    title: "Original",
    artist: "Artist",
    album: "Compilation",
    year: 2005,
    releaseDate: "1985-06-21",
  });
  await first.sync({ songsChanged: true });
  await second.sync();
  const albums = selectAlbums(second.db, undefined);
  const album = selectAlbumDetail(second.db, albums[0]!.id);
  assert.equal(album?.album.year, 2005);
  assert.equal(album?.tracks[0]?.releaseDate, "1985-06-21");
  assert.equal(album?.tracks[0]?.year, 2005);
  assert.equal((await second.sync()).pulled.library, false);
});

describe("a removed playlist entry stays removed", () => {
  /** Two phones holding the playlist Drive (Airbag, Lucky), synced; b's clock runs ahead of a's. */
  const twoPhones = async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const { playlistId: onA } = createPlaylist(
      a.db,
      "Drive",
      [
        { source: "library", trackId: a.track("Airbag") },
        { source: "library", trackId: a.track("Lucky") },
      ],
      a.now(),
    );
    await a.sync();
    await b.sync();
    const onB = selectPlaylists(b.db)[0]!.id;
    for (let i = 0; i < 50; i++) b.now();
    const entryOf = (side: typeof a, id: number, title: string) =>
      selectPlaylist(side.db, id)!.items.find(
        (item) => item.source === "library" && item.track.title === title,
      )!.itemId;
    const songs = (side: typeof a) => playlistTitles(side.db)[0]?.songs;
    const liveOnService = () => service.rows().playlistEntries.filter((row) => !row.deleted).length;
    return { service, a, b, onA, onB, entryOf, songs, liveOnService };
  };

  test("a move stamped after the removal doesn't bring the entry back, the removal arriving first", async () => {
    const { a, b, onA, onB, entryOf, songs, liveOnService } = await twoPhones();
    removePlaylistItems(a.db, onA, [entryOf(a, onA, "Airbag")], a.now());
    movePlaylistItem(b.db, onB, entryOf(b, onB, "Airbag"), 1, b.now());
    await a.sync();
    await b.sync();
    await a.sync();
    assert.deepEqual(songs(a), ["Lucky"]);
    assert.deepEqual(songs(b), ["Lucky"]);
    assert.equal(liveOnService(), 1);
    assert.deepEqual(
      selectPlaylistRemovals(b.db, onB).map((entry) => entry.source),
      ["library"],
    );
  });

  test("a move stamped after the removal doesn't bring the entry back, the move arriving first", async () => {
    const { a, b, onA, onB, entryOf, songs, liveOnService } = await twoPhones();
    removePlaylistItems(a.db, onA, [entryOf(a, onA, "Airbag")], a.now());
    movePlaylistItem(b.db, onB, entryOf(b, onB, "Airbag"), 1, b.now());
    await b.sync();
    await a.sync();
    await b.sync();
    assert.deepEqual(songs(a), ["Lucky"]);
    assert.deepEqual(songs(b), ["Lucky"]);
    assert.equal(liveOnService(), 1);
  });

  test("Restore from Timeline brings the same entry back on every phone, and removing it again removes it", async () => {
    const { service, a, b, onA, onB, entryOf, songs, liveOnService } = await twoPhones();
    const ids = service.rows().playlistEntries.map((row) => row.id);
    // b removes with the later clock; a restores with the earlier one.
    removePlaylistItems(b.db, onB, [entryOf(b, onB, "Airbag")], b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(songs(a), ["Lucky"]);

    const gone = selectPlaylistRemovals(a.db, onA)[0]!.itemId;
    restoreRemovedPlaylistItem(a.db, onA, gone, a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(songs(a), ["Airbag", "Lucky"]);
    assert.deepEqual(songs(b), ["Airbag", "Lucky"]);
    assert.equal(liveOnService(), 2);
    assert.deepEqual(
      service.rows().playlistEntries.map((row) => row.id),
      ids,
    );

    // A move of the restored entry keeps it back.
    movePlaylistItem(b.db, onB, entryOf(b, onB, "Airbag"), 1, b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(songs(a), ["Lucky", "Airbag"]);

    removePlaylistItems(a.db, onA, [entryOf(a, onA, "Airbag")], a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(songs(a), ["Lucky"]);
    assert.deepEqual(songs(b), ["Lucky"]);
    assert.equal(liveOnService(), 1);
  });

  test("Undo brings the entry back for a phone that already took the removal", async () => {
    const { a, b, onA, entryOf, songs, liveOnService } = await twoPhones();
    const removal = removePlaylistItems(a.db, onA, [entryOf(a, onA, "Airbag")], a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(songs(b), ["Lucky"]);
    restorePlaylistItems(a.db, removal, a.now());
    await a.sync();
    await b.sync();
    assert.deepEqual(songs(b), ["Airbag", "Lucky"]);
    assert.equal(liveOnService(), 2);
  });
});

describe("a playlist keeps one entry per song", () => {
  const streamed = (videoId: string, title: string, durationMs = 284_000) => ({
    source: "stream" as const,
    song: {
      videoId,
      title,
      artists: ["Radiohead"],
      album: null,
      durationMs,
      artworkUrl: null,
      explicit: false,
    },
  });

  /** Two phones holding the playlist Drive (Lucky), synced; b's clock runs ahead of a's. */
  const twoPhones = async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const { playlistId: onA } = createPlaylist(
      a.db,
      "Drive",
      [{ source: "library", trackId: a.track("Lucky") }],
      a.now(),
    );
    await a.sync();
    await b.sync();
    const onB = selectPlaylists(b.db)[0]!.id;
    for (let i = 0; i < 5; i++) b.now();
    const songs = (side: typeof a) => playlistTitles(side.db)[0]?.songs;
    const liveIds = () =>
      service
        .rows()
        .playlistEntries.filter((row) => !row.deleted)
        .map((row) => row.id)
        .toSorted();
    const syncIds = (side: typeof a) =>
      side.db
        .select({ id: schema.playlistItems.syncId })
        .from(schema.playlistItems)
        .where(eq(schema.playlistItems.deleted, false))
        .all()
        .map((row) => row.id)
        .toSorted();
    return { service, a, b, onA, onB, songs, liveIds, syncIds };
  };

  test("two phones that add one song offline end with one entry, the one added first", async () => {
    const { a, b, onA, onB, songs, liveIds, syncIds } = await twoPhones();
    addToPlaylist(a.db, onA, [{ source: "library", trackId: a.track("Airbag") }], a.now());
    addToPlaylist(b.db, onB, [{ source: "library", trackId: b.track("Airbag") }], b.now());
    const first = selectPlaylist(a.db, onA)!.items.at(-1)!.itemId;
    const firstSyncId = a.db
      .select({ id: schema.playlistItems.syncId })
      .from(schema.playlistItems)
      .where(eq(schema.playlistItems.id, first))
      .get()!.id;

    await b.sync();
    await a.sync();
    await b.sync();
    await a.sync();
    assert.deepEqual(songs(a), ["Lucky", "Airbag"]);
    assert.deepEqual(songs(b), ["Lucky", "Airbag"]);
    assert.ok(syncIds(a).includes(firstSyncId));
    assert.deepEqual(syncIds(b), syncIds(a));
    assert.deepEqual(liveIds(), syncIds(a));
    assert.deepEqual(selectPlaylistRemovals(a.db, onA), []);
    assert.deepEqual(selectPlaylistRemovals(b.db, onB), []);

    // Later syncs don't bring the removed entry back.
    await b.sync();
    await a.sync();
    assert.deepEqual(songs(a), ["Lucky", "Airbag"]);
    assert.deepEqual(songs(b), ["Lucky", "Airbag"]);
  });

  test("the phone that added first removes the other's copy when it arrives first", async () => {
    const { a, b, onA, onB, songs, liveIds, syncIds } = await twoPhones();
    addToPlaylist(a.db, onA, [streamed("vid1", "Airbag")], a.now());
    addToPlaylist(b.db, onB, [streamed("vid1", "Airbag")], b.now());
    await b.sync();
    await a.sync();
    assert.deepEqual(songs(a), ["Lucky", "yt:Airbag"]);
    await b.sync();
    assert.deepEqual(songs(b), ["Lucky", "yt:Airbag"]);
    assert.deepEqual(syncIds(b), syncIds(a));
    assert.deepEqual(liveIds(), syncIds(a));
    assert.deepEqual(selectPlaylistRemovals(a.db, onA), []);
  });

  test("a live take or a copy of another length is another song and stays", async () => {
    const { a, b, onA, onB, songs } = await twoPhones();
    addToPlaylist(a.db, onA, [streamed("vid1", "Airbag")], a.now());
    addToPlaylist(
      b.db,
      onB,
      [streamed("vid2", "Airbag (Live)"), streamed("vid3", "Airbag", 300_000)],
      b.now(),
    );
    await a.sync();
    await b.sync();
    await a.sync();
    // Where the two runs land is another rule's; only which entries stay counts here.
    const expected = ["Lucky", "yt:Airbag", "yt:Airbag", "yt:Airbag (Live)"];
    assert.deepEqual(songs(a)?.toSorted(), expected);
    assert.deepEqual(songs(b)?.toSorted(), expected);
  });
});

describe("favorites without a file", () => {
  const TEARDROP = {
    videoId: "u7K72X4eo_s",
    title: "Teardrop",
    artists: ["Massive Attack"],
    album: "Mezzanine",
    durationMs: 330_000,
    artworkUrl: null,
    explicit: false,
  };
  const EXIT_STREAMED = {
    videoId: "4D7u5KF7SP8",
    title: "Exit Music",
    artists: ["Radiohead"],
    album: "OK Computer",
    durationMs: 264_000,
    artworkUrl: null,
    explicit: false,
  };
  const withoutFile = (db: TestDatabase) =>
    selectFavoritesWithoutFile(db).map((favorite) => ({
      id: favorite.id,
      title: favorite.song.song.title,
      addedAt: favorite.addedAt,
    }));

  test("one starred on a phone and its song disliked on another keeps the later mark on both, never both", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    // Disliked on a, then starred on b: the star stays.
    setDislikes(a.db, [disliked("yt:u7K72X4eo_s", "Teardrop")], a.now());
    addFavoritesWithoutFile(b.db, [ytFavoriteWithoutFile(TEARDROP)], b.now() + 5_000);
    // Starred on a, then disliked on b: the dislike stays.
    addFavoritesWithoutFile(a.db, [ytFavoriteWithoutFile(EXIT_STREAMED)], a.now());
    setDislikes(b.db, [disliked("yt:4D7u5KF7SP8", "Exit Music")], b.now() + 5_000);
    await a.sync();
    await b.sync();
    await a.sync();
    await b.sync();

    for (const each of [a, b]) {
      assert.deepEqual(
        withoutFile(each.db).map((favorite) => favorite.title),
        ["Teardrop"],
      );
      assert.deepEqual(dislikedTitles(each.db), ["Exit Music"]);
    }
    // Settled: nothing more goes up from either.
    assert.deepEqual([(await a.sync()).pushed, (await b.sync()).pushed], [0, 0]);
  });

  test("one starred on a phone shows on the other with its song, star date and id, and so does its unstarring", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service, OK_COMPUTER.toReversed());
    const starredAt = a.now();
    addFavoritesWithoutFile(a.db, [ytFavoriteWithoutFile(TEARDROP)], starredAt);
    await a.sync();
    const pulled = await b.sync();

    assert.equal(pulled.pulled.favorites, true);
    assert.deepEqual(withoutFile(b.db), [
      { id: "yt:u7K72X4eo_s", title: "Teardrop", addedAt: starredAt },
    ]);
    assert.deepEqual(selectFavoritesWithoutFile(b.db), selectFavoritesWithoutFile(a.db));
    // Applied, not changed on b: nothing goes back up.
    assert.equal((await b.sync()).pushed, 0);

    removeFavoritesWithoutFile(b.db, ["yt:u7K72X4eo_s"], b.now());
    await b.sync();
    assert.equal((await a.sync()).pulled.favorites, true);
    assert.deepEqual(withoutFile(a.db), []);
    assert.equal(
      service.rows().favorites.find((row) => row.id === "yt:u7K72X4eo_s")?.deleted,
      true,
    );
  });

  test("on a phone with the song's file it's the Library favorite, with its star date, on every phone", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service, [...OK_COMPUTER, { ...EXIT_MUSIC, videoId: "4D7u5KF7SP8" }]);
    await b.sync({ songsChanged: true });
    await a.sync();
    const starredAt = a.now();
    addFavoritesWithoutFile(a.db, [ytFavoriteWithoutFile(EXIT_STREAMED)], starredAt);
    await a.sync();
    await b.sync();

    assert.deepEqual(withoutFile(b.db), []);
    assert.deepEqual(
      listFavorites(b.db).map((row) => [row.title, row.starredAt]),
      [["Exit Music", starredAt]],
    );
    // a's star was of its missing song's song all along: one Library favorite on the account.
    await b.sync();
    await a.sync();
    assert.deepEqual(withoutFile(a.db), []);
    assert.deepEqual(
      listFavorites(a.db).map((row) => [row.title, row.starredAt]),
      [["Exit Music", starredAt]],
    );
    assert.deepEqual(
      service
        .rows()
        .favorites.map((row) => [row.id, row.deleted])
        .toSorted(),
      [
        [
          b.db.select().from(schema.tracks).where(eq(schema.tracks.title, "Exit Music")).get()
            ?.recordingKey,
          false,
        ],
      ],
    );
    assert.deepEqual([(await a.sync()).pushed, (await b.sync()).pushed], [0, 0]);
  });
});

describe("a favorite between devices (#2649)", () => {
  const LUCKY = OK_COMPUTER.find((song) => song.title === "Lucky") as Song;
  const LUCKY_KEY = recordingKey({
    title: LUCKY.title,
    album: LUCKY.album ?? "",
    albumArtist: LUCKY.artist ?? "",
    discNumber: null,
    trackNumber: LUCKY.trackNumber ?? null,
  });
  const LUCKY_STREAMED = {
    videoId: "vLucky00000",
    title: "Lucky",
    artists: ["Radiohead"],
    album: "OK Computer",
    albumId: null,
    artworkUrl: null,
    durationMs: 259_000,
    explicit: false,
  };
  const LUCKY_DOWNLOAD: Song = { ...LUCKY, videoId: LUCKY_STREAMED.videoId };
  type Phone = Awaited<ReturnType<typeof phone>>;

  /** Every starred song's title, with a file or without. */
  const starred = ({ db }: Phone) => [...favoriteTitles(db), ...withoutFileTitles(db)].toSorted();
  const star = (on: Phone, at: number) =>
    addFavoritesWithoutFile(on.db, [ytFavoriteWithoutFile(LUCKY_STREAMED)], at);
  const unstar = (on: Phone, at: number) => {
    const ids = selectFavoritesWithoutFile(on.db).map((favorite) => favorite.id);
    removeFavoritesWithoutFile(on.db, ids, at);
    setFavorites(on.db, selectFavoriteTrackIds(on.db), false, at);
  };
  /** Syncs [phones] in turn until nothing more goes up, which must come soon. */
  const settle = async (...phones: Phone[]) => {
    for (let round = 0; round < 6; round++) {
      let pushed = 0;
      for (const each of phones) pushed += (await each.sync({ songsChanged: true })).pushed;
      if (pushed === 0) return;
    }
    assert.fail("the phones never settle");
  };
  /** The favorites the account holds starred, by id. */
  const live = (service: TestSyncService) =>
    service.rows().favorites.flatMap((row) => (row.deleted ? [] : [row.id]));

  /** b removed Lucky from its Library, a still has the file. */
  const removedOnB = async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service, []);
    await settle(a, b);
    b.remove("Lucky");
    await settle(b, a);
    return { service, a, b };
  };

  test("starred where the file is, it shows on the phone that removed the song and on one that never had it", async () => {
    const { service, a, b } = await removedOnB();
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await settle(a, b);
    assert.deepEqual(starred(b), ["Lucky"]);
    const c = await phone(service, []);
    await settle(c, a, b);
    assert.deepEqual(starred(c), ["Lucky"]);

    // The listener's later unstar reaches them all.
    unstar(b, a.now() + 1_000_000);
    await settle(b, a, c);
    for (const each of [a, b, c]) assert.deepEqual(starred(each), []);
  });

  test("starred before the song's removal arrives, it goes up again with its song", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service, []);
    await settle(a, b);
    b.remove("Lucky");
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await settle(a, b);
    const c = await phone(service, []);
    await settle(c, a, b);
    for (const each of [a, b, c]) assert.deepEqual(starred(each), ["Lucky"]);
  });

  test("a star sent without its song by an older Wave, already waiting, arrives", async () => {
    const { service, a, b } = await removedOnB();
    // As the older version left it: the star up without its song, waiting on b.
    const row = {
      id: LUCKY_KEY,
      changedAt: 90_000,
      phoneId: "older",
      deleted: false as const,
      addedAt: 90_000,
      ytSong: null,
    };
    service.pushTables({ favorites: [row] });
    await b.sync();
    b.db.delete(schema.songStars).run();
    b.db
      .insert(schema.syncPending)
      .values({ kind: "favorites", id: row.id, songKey: row.id, row: JSON.stringify(row) })
      .run();
    // A star of a song b knows nothing of keeps waiting.
    const unknown = { ...row, id: "nobody\u001fnothing\u001f1\u001f1\u001fnone" };
    b.db
      .insert(schema.syncPending)
      .values({
        kind: "favorites",
        id: unknown.id,
        songKey: unknown.id,
        row: JSON.stringify(unknown),
      })
      .run();

    await b.sync({ songsChanged: true });
    assert.deepEqual(
      selectFavoritesWithoutFile(b.db).map((each) => [each.song.song.title, each.addedAt]),
      [["Lucky", 90_000]],
    );
    assert.deepEqual(
      b.db
        .select()
        .from(schema.syncPending)
        .all()
        .map((each) => each.id),
      [unknown.id],
    );
    await settle(a, b);
    assert.deepEqual(starred(a), ["Lucky"]);
  });

  test("the update sends again the stars that went up without a removed song, and only those", async () => {
    const db = await openTestDatabase({ through: "0101_merged_duplicate_songs" });
    const key = (title: string) =>
      db
        .select({ id: schema.tracks.id, key: schema.tracks.recordingKey })
        .from(schema.tracks)
        .where(eq(schema.tracks.title, title))
        .get();
    const fileless = ["Exit Music", "Let Down"];
    for (const song of [...OK_COMPUTER, EXIT_MUSIC, { ...EXIT_MUSIC, title: "Let Down" }])
      addTrack(db, song);
    db.update(schema.tracks)
      .set({ path: null })
      .where(inArray(schema.tracks.title, fileless))
      .run();
    const songOf = (title: string) => songOfTrack(db, key(title)?.id ?? -1) ?? -1;
    const rows = [
      // Lucky's song left the account; Airbag's is there; Paranoid Android left it, unstarred.
      { title: "Lucky", deleted: false, gone: true, phoneId: "other" },
      { title: "Airbag", deleted: false, gone: false },
      { title: "Paranoid Android", deleted: true, gone: true },
      // Without a file, only the phone that starred it sends it.
      { title: "Exit Music", deleted: false, gone: true },
      { title: "Let Down", deleted: false, gone: true, phoneId: "other" },
    ];
    for (const { title, deleted, gone, phoneId } of rows) {
      const recordingKey = key(title)?.key ?? "";
      db.insert(schema.songStars)
        .values({
          songId: songOf(title),
          addedAt: 5_000,
          changedAt: 5_000,
          deleted,
          pushed: true,
          syncId: recordingKey,
          ...(phoneId === undefined ? {} : { phoneId }),
        })
        .run();
      db.insert(schema.accountSongs)
        .values({
          recordingKey,
          song: gone ? null : "{}",
          changedAt: 6_000,
          phoneId: "other",
          deleted: gone,
          pushed: true,
        })
        .run();
    }
    await migrateTestDatabase(db);
    assert.deepEqual(
      rows.map(({ title }) => {
        const held = db
          .select()
          .from(schema.songStars)
          .where(eq(schema.songStars.songId, songOf(title)))
          .get();
        return [title, held?.changedAt, held?.pushed, held?.addedAt];
      }),
      [
        ["Lucky", 5_001, false, 5_000],
        ["Airbag", 5_000, true, 5_000],
        ["Paranoid Android", 5_000, true, 5_000],
        ["Exit Music", 5_001, false, 5_000],
        ["Let Down", 5_000, true, 5_000],
      ],
    );
  });

  for (const synced of [false, true]) {
    test(`unstarred on a phone, it stays unstarred when another downloads it ${synced ? "and syncs first" : "before pulling that"}`, async () => {
      const service = testSyncService();
      const a = await phone(service, []);
      const b = await phone(service, []);
      star(a, 1_000);
      await settle(a, b);
      if (synced) {
        a.addFile(LUCKY_DOWNLOAD);
        await a.sync({ songsChanged: true });
        unstar(b, 50_000);
        await b.sync();
      } else {
        unstar(b, 50_000);
        a.addFile(LUCKY_DOWNLOAD);
      }
      await settle(b, a);
      assert.deepEqual([starred(a), starred(b)], [[], []]);
      assert.deepEqual(live(service), []);

      // Starred again later, on either, it stays starred.
      setFavorites(a.db, [a.track("Lucky")], true, 60_000);
      await settle(a, b);
      assert.deepEqual([starred(a), starred(b)], [["Lucky"], ["Lucky"]]);
    });
  }

  test("unstarred on a phone with the file, it leaves one that gets the file before pulling that", async () => {
    // Later than the clock the phones run on, which a move was once stamped by.
    const later = Date.now() + 60_000;
    const service = testSyncService({ now: () => later });
    const a = await phone(service, []);
    a.addFile(LUCKY);
    const b = await phone(service, []);
    star(b, 1_000);
    await b.sync();
    await a.sync({ songsChanged: true });
    assert.deepEqual(favoriteTitles(a.db), ["Lucky"]);
    b.addFile(LUCKY);
    unstar(a, later);
    await settle(a, b);
    assert.deepEqual([starred(a), starred(b)], [[], []]);
    assert.deepEqual(live(service), []);
  });

  test("unstarred on a phone, it stays unstarred when another deletes its download before pulling that", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    setFavorites(a.db, [a.track("Lucky")], true, 1_000);
    await settle(a, b);
    setFavorites(b.db, [b.track("Lucky")], false, 5_000);
    for (let i = 0; i < 20; i++) a.now();
    a.remove("Lucky");
    await settle(b, a);
    assert.deepEqual([starred(a), starred(b)], [[], []]);
  });

  test("unstarred on a phone, it stays unstarred when another retags its file before pulling that", async () => {
    for (const joined of [true, false]) {
      const service = testSyncService();
      const a = await phone(service, []);
      const b = await phone(service, []);
      if (joined) await settle(a, b);
      star(a, 1_000_000);
      await a.sync();
      unstar(a, 1_001_000);
      b.addFile(LUCKY_DOWNLOAD);
      await b.sync({ songsChanged: true });
      for (let tick = 0; tick < 2_000; tick++) b.now();
      b.retag(LUCKY_DOWNLOAD, { trackNumber: undefined });
      await settle(a, b);
      for (const each of [a, b]) assert.deepEqual(starred(each), [], `joined first: ${joined}`);
    }
  });

  test("retagged and then unstarred before a sync, it's unstarred on the other phone too", async () => {
    const service = testSyncService();
    const phones = [await phone(service), await phone(service)] as const;
    // Each phone in turn, as the higher phone id wins a tie.
    for (const [round, [a, b]] of [phones, [phones[1], phones[0]] as const].entries()) {
      const tags = round === 0 ? { trackNumber: undefined } : {};
      setFavorites(a.db, [a.track("Lucky")], true, 1_000_000 * (round + 1));
      await settle(a, b);
      for (const each of phones) assert.deepEqual(starred(each), ["Lucky"]);
      a.retag(LUCKY, tags);
      setFavorites(a.db, [a.track("Lucky")], false, 1_000_000 * (round + 1) + 1_000);
      await settle(a, b);
      for (const each of phones) assert.deepEqual(starred(each), [], `round ${round}`);
    }
  });

  test("unstarred under the number both phones gave the song, it's unstarred on both", async () => {
    const service = testSyncService();
    const song = { ...LUCKY, trackNumber: undefined };
    const a = await phone(service, [song]);
    const b = await phone(service, [song]);
    await settle(a, b);
    a.retag(song, { trackNumber: 11 });
    setFavorites(b.db, [b.track("Lucky")], true, 1_000_000);
    await b.sync({ songsChanged: true });
    b.retag(song, { trackNumber: 11 });
    setFavorites(a.db, [a.track("Lucky")], true, 1_001_000);
    setFavorites(a.db, [a.track("Lucky")], false, 1_002_000);
    await a.sync({ songsChanged: true });
    b.retag(song, {});
    await settle(b, a);
    for (const each of [a, b]) assert.deepEqual(starred(each), []);
  });

  test("retagged and then its file lost before a sync, it stays starred", async () => {
    for (const videoId of [undefined, LUCKY_STREAMED.videoId]) {
      const service = testSyncService();
      const a = await phone(service, []);
      const b = await phone(service, []);
      await settle(a, b);
      const song: Song = { ...LUCKY, trackNumber: undefined, videoId };
      b.addFile(song);
      setFavorites(b.db, [b.track("Lucky")], true, b.now());
      b.retag(song, { trackNumber: 11 });
      b.loseFiles(["Lucky"]);
      await settle(b, a);
      for (const each of [a, b]) assert.deepEqual(starred(each), ["Lucky"], `video: ${videoId}`);
    }
  });

  test("starred on two phones under two keys, a later unstar leaves neither on the account", async () => {
    // b starred its file under the key it took from the account before a's star, on the old one.
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    await settle(a, b);
    setFavorites(a.db, [a.track("Lucky")], true, 1_000_000);
    b.retag(LUCKY, { trackNumber: undefined });
    setFavorites(b.db, [b.track("Lucky")], true, 1_001_000);
    await a.sync();
    await settle(b, a);
    assert.equal(live(service).length, 1);
    setFavorites(b.db, [b.track("Lucky")], false, 1_002_000);
    await settle(b, a);
    for (const each of [a, b]) assert.deepEqual(starred(each), []);
    assert.deepEqual(live(service), []);
  });

  test("starred on two phones whose files are tagged differently, the later unstar holds, whichever syncs first", async () => {
    for (const first of ["a", "b"]) {
      for (const joined of [true, false]) {
        const service = testSyncService();
        const a = await phone(service, [LUCKY]);
        const b = await phone(service, [{ ...LUCKY, trackNumber: undefined }]);
        if (joined) await settle(a, b);
        setFavorites(b.db, [b.track("Lucky")], true, 1_000_000);
        setFavorites(a.db, [a.track("Lucky")], true, 1_001_000);
        setFavorites(b.db, [b.track("Lucky")], false, 1_002_000);
        await settle(...(first === "a" ? [a, b] : [b, a]));
        for (const each of [a, b])
          assert.deepEqual(starred(each), [], `${first} first, joined before: ${joined}`);
        assert.deepEqual(live(service), []);
      }
    }
  });

  test("starred on two phones under two keys of a song a third deleted, the pushes settle", async () => {
    const untagged = { ...LUCKY, trackNumber: undefined };
    const service = testSyncService();
    const a = await phone(service, [untagged]);
    const b = await phone(service, [untagged]);
    const c = await phone(service, [LUCKY]);
    await settle(a, b, c);
    c.retag(LUCKY, { trackNumber: undefined });
    b.retag(untagged, { trackNumber: LUCKY.trackNumber });
    c.remove("Lucky");
    setFavorites(b.db, [b.track("Lucky")], true, b.now());
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await settle(a, b, c);
    for (const each of [a, b, c]) assert.deepEqual(starred(each), ["Lucky"]);
    assert.equal(live(service).length, 1);
    setFavorites(b.db, [b.track("Lucky")], false, 9_000_000);
    await settle(b, a, c);
    for (const each of [a, b, c]) assert.deepEqual(starred(each), []);
    assert.deepEqual(live(service), []);
  });

  for (const again of [false, true]) {
    test(`unstarred under a key the other phone's file is about to take, ${again ? "a star put back later stays" : "it is unstarred there too"}`, async () => {
      const untagged = { ...LUCKY, trackNumber: undefined };
      const service = testSyncService();
      const a = await phone(service, [untagged]);
      const b = await phone(service, [LUCKY]);
      for (const each of [a, b, a, b]) await each.sync({ songsChanged: true });
      a.retag(untagged, { trackNumber: LUCKY.trackNumber });
      a.retag(untagged, {});
      setFavorites(b.db, [b.track("Lucky")], true, 1_000_000);
      await b.sync({ songsChanged: true });
      await a.sync({ songsChanged: true });
      setFavorites(a.db, [a.track("Lucky")], false, 1_001_000);
      await a.sync({ songsChanged: true });
      if (again) {
        setFavorites(b.db, [b.track("Lucky")], false, 1_002_000);
        setFavorites(b.db, [b.track("Lucky")], true, 1_003_000);
      }
      await settle(b, a);
      for (const each of [a, b]) assert.deepEqual(starred(each), again ? ["Lucky"] : []);
      assert.equal(live(service).length, again ? 1 : 0);
      assert.deepEqual(b.db.select().from(schema.syncPending).all(), []);
    });
  }

  test("an unstar waiting for a file with its key leaves a star put back since", async () => {
    const untagged = { ...LUCKY, trackNumber: undefined };
    for (const again of [false, true]) {
      const service = testSyncService();
      const b = await phone(service, [untagged]);
      setFavorites(b.db, [b.track("Lucky")], true, 1_000_000);
      await settle(b);
      const unstarred = { phoneId: "other", changedAt: 1_001_000 };
      service.pushTables({ favorites: [{ id: LUCKY_KEY, ...unstarred, deleted: true }] });
      await settle(b);
      assert.equal(b.db.select().from(schema.syncPending).all().length, 1);
      if (again) {
        setFavorites(b.db, [b.track("Lucky")], false, 1_002_000);
        setFavorites(b.db, [b.track("Lucky")], true, 1_003_000);
      }
      b.retag(untagged, { trackNumber: LUCKY.trackNumber });
      await settle(b);
      assert.deepEqual(starred(b), again ? ["Lucky"] : []);
      assert.deepEqual(b.db.select().from(schema.syncPending).all(), []);
    }
  });

  test("the update sends again the playlist entries of files whose song left the account, and only those", async () => {
    const db = await openTestDatabase({ through: "0101_merged_duplicate_songs" });
    const songs = ["Lucky", "Airbag", "Paranoid Android", "Exit Music", "Let Down"];
    const ids = songs.map((title) => addTrack(db, { ...EXIT_MUSIC, title }));
    // A playlist another account owns keeps its entries as they came.
    for (const [playlist, shared] of [
      [1, false],
      [2, true],
    ] as const) {
      db.run(sql`INSERT INTO playlists (id, name, created_at, updated_at, sync_id, changed_at, phone_id)
        VALUES (${playlist}, 'Drive', 1, 1, ${`list${playlist}`}, 1, 'other')`);
      if (shared)
        db.run(sql`INSERT INTO collaborations (playlist_sync_id, owned, members)
          VALUES (${`list${playlist}`}, 0, '[]')`);
      for (const [i, trackId] of ids.entries())
        db.run(sql`INSERT INTO playlist_items (playlist_id, track_id, order_key, sync_id, added_at,
            changed_at, phone_id, deleted, pushed)
          VALUES (${playlist}, ${trackId}, ${`a${i}`}, ${`${playlist}-${i}`}, 5000, 5000, 'other',
            ${songs[i] === "Paranoid Android" ? 1 : 0}, 1)`);
    }
    // Airbag's song is still there; Exit Music has no file here; the others left the account.
    for (const [i, title] of songs.entries())
      db.run(sql`INSERT INTO account_songs (recording_key, song, changed_at, phone_id, deleted, pushed)
        SELECT recording_key, NULL, 6000, 'other', ${title === "Airbag" ? 0 : 1}, 1 FROM tracks
        WHERE id = ${ids[i]}`);
    db.run(sql`UPDATE tracks SET path = NULL WHERE title = 'Exit Music'`);
    await migrateTestDatabase(db);
    assert.deepEqual(
      db
        .all<{ id: string; at: number }>(
          sql`SELECT sync_id AS "id", changed_at AS "at" FROM playlist_items
            WHERE NOT pushed AND phone_id = (SELECT phone_id FROM phone) ORDER BY sync_id`,
        )
        .map(({ id, at }) => [id, at]),
      [
        ["1-0", 5_001],
        ["1-4", 5_001],
      ],
    );
  });

  test("a phone on an older Wave, which stamps a download's move now, keeps syncing", async () => {
    const service = testSyncService();
    const b = await phone(service, []);
    star(b, 1_000);
    await b.sync();
    const yt = `yt:${LUCKY_STREAMED.videoId}`;
    // The older phone downloaded it: the `yt:` id leaves, the file's key comes, stamped alike.
    const older = { phoneId: "older", changedAt: 20_000 };
    const ytSong = JSON.stringify(LUCKY_STREAMED);
    service.pushTables({
      favorites: [
        { id: yt, ...older, deleted: true },
        { id: LUCKY_KEY, ...older, deleted: false, addedAt: 1_000, ytSong },
      ],
    });
    unstar(b, 50_000);
    await settle(b);
    // It reads removals by the id it holds the star under, the key: that one is unstarred.
    assert.deepEqual(
      service
        .rows()
        .favorites.map((row) => [row.id, row.deleted, row.changedAt])
        .toSorted(),
      [
        [LUCKY_KEY, true, 50_000],
        [yt, true, 50_000],
      ].toSorted(),
    );
    assert.deepEqual(starred(b), []);
    // Its later star, without a song, arrives here.
    service.pushTables({
      favorites: [
        { id: LUCKY_KEY, phoneId: "older", changedAt: 70_000, deleted: false, addedAt: 70_000 },
      ],
    });
    await settle(b);
    assert.deepEqual(starred(b), ["Lucky"]);
  });

  test("whatever happens to its files, the listener's last star or unstar holds on every phone", async () => {
    for (let seed = 1; seed <= 12; seed++) {
      let state = seed;
      const pick = (count: number) => {
        state = (state * 48_271) % 2_147_483_647;
        return state % count;
      };
      const service = testSyncService();
      const phones = [await phone(service, []), await phone(service, []), await phone(service, [])];
      if (seed % 2 === 0) phones[1]?.addFile(LUCKY);
      await settle(...phones);
      const ran: string[] = [];
      let last: boolean | null = null;
      for (let step = 0, at = 1_000_000; step < 14; step++, at += 1_000) {
        const which = pick(phones.length);
        const on = phones[which] as Phone;
        const held = files(on.db).find(([title]) => title === "Lucky");
        const what = pick(7);
        if (what === 0) {
          // Starred there already, it changes nothing.
          if (starred(on).length > 0) continue;
          star(on, at);
          last = true;
        } else if (what === 1) {
          if (starred(on).length === 0) continue;
          unstar(on, at);
          last = false;
        } else if (what === 2) {
          if (held?.[1] === true) continue;
          on.addFile(LUCKY_DOWNLOAD);
        } else if (what === 3) {
          if (held === undefined) continue;
          on.remove("Lucky");
        } else await on.sync({ songsChanged: true });
        ran.push(`${which}:${["star", "unstar", "download", "remove"][what] ?? "sync"}`);
      }
      await settle(...phones);
      assert.deepEqual(
        phones.map(starred),
        phones.map(() => (last === true ? ["Lucky"] : [])),
        `seed ${seed}: ${ran.join(" ")}`,
      );
    }
  });
});

/** Two songs tagged without track numbers, as the files of both phones are. */
const UNNUMBERED: readonly FixtureTrack[] = [
  { title: "Lucky", album: "OK Computer", artist: "Radiohead", durationMs: 259_000 },
  { title: "Airbag", album: "OK Computer", artist: "Radiohead", durationMs: 284_000 },
];
const [LUCKY, AIRBAG] = UNNUMBERED as [FixtureTrack, FixtureTrack];

/** Each playlist entry's title, and whether it plays a file of this phone. */
const entries = (db: TestDatabase): [string, boolean][] =>
  selectPlaylists(db).flatMap(
    (row) =>
      selectPlaylist(db, row.id)?.items.map((item): [string, boolean] =>
        item.source === "library"
          ? [item.track.title, item.track.path !== null]
          : [item.song.title, false],
      ) ?? [],
  );

const liveSongs = (service: TestSyncService) =>
  service
    .rows()
    .songs.flatMap((song) => (song.deleted ? [] : [[song.title, song.trackNumber]]))
    .toSorted();

type Phone = Awaited<ReturnType<typeof phone>>;

/** Syncs [phones] in turn until none has anything left to send, and fails if they never settle. */
const settled = async (...phones: Phone[]): Promise<void> => {
  for (let round = 0; round < 6; round++) {
    let pushed = 0;
    for (const each of phones) pushed += (await each.sync({ songsChanged: true })).pushed;
    if (pushed === 0) return;
  }
  assert.fail("the phones keep sending changes to each other");
};

const keyOf = (db: TestDatabase, title: string, filed = true): string | null | undefined =>
  db
    .select()
    .from(schema.tracks)
    .all()
    .find((row) => row.title === title && (row.path !== null) === filed)?.recordingKey;

/**
 * Two phones with the same files, in one playlist and starred, where [a] fixed the songs' track
 * numbers and both synced.
 */
const fixedOnOne = async (files: readonly Song[] = UNNUMBERED) => {
  const service = testSyncService();
  const a = await phone(service, files);
  const b = await phone(service, files);
  await a.sync();
  await b.sync();
  createPlaylist(
    b.db,
    "Drive",
    files.map((song) => ({ source: "library" as const, trackId: b.track(song.title) })),
    b.now(),
  );
  setFavorites(b.db, [b.track("Lucky")], true, b.now());
  await b.sync();
  await a.sync();
  const before = { lucky: keyOf(b.db, "Lucky"), airbag: keyOf(b.db, "Airbag") };
  a.retag(LUCKY, { trackNumber: 11 });
  a.retag(AIRBAG, { trackNumber: 1 });
  await a.sync({ songsChanged: true });
  return { service, a, b, before };
};

/** Leaves [b] as Wave before #2647 did: the account's songs as second Tracks with no file. */
const doubledByOldWave = (b: Phone, before: { lucky: unknown; airbag: unknown }): void => {
  for (const [title, old] of [
    ["Lucky", before.lucky],
    ["Airbag", before.airbag],
  ] as const) {
    const trackId = b.track(title);
    const [row] = b.db
      .select()
      .from(schema.accountSongs)
      .all()
      .filter((each) => !each.deleted && each.song?.includes(`"${title}"`));
    assert.ok(row?.song != null);
    const key = row.recordingKey;
    const song = JSON.parse(row.song) as SyncSongFields;
    b.db
      .update(schema.tracks)
      .set({ recordingKey: old as string })
      .where(eq(schema.tracks.id, trackId))
      .run();
    const [missing] = saveMissingSongs(
      b.db,
      creditSplits(),
      [
        {
          trackId: null,
          recordingKey: key,
          track: missingSongTrack(song),
          videoId: song.videoId,
          addedAt: song.addedAt,
        },
      ],
      b.now(),
    );
    b.db
      .update(schema.playlistItems)
      .set({ trackId: missing ?? -1 })
      .where(eq(schema.playlistItems.trackId, trackId))
      .run();
  }
};

describe("one song per device, whatever its tags on another (#2647)", () => {
  test("track numbers written on one phone leave the other's Library, playlist and favorite on its files", async () => {
    const { service, a, b } = await fixedOnOne();
    await b.sync();
    await settled(b, a);

    for (const { db } of [a, b]) {
      assert.deepEqual(files(db).toSorted(), [
        ["Airbag", true],
        ["Lucky", true],
      ]);
      assert.deepEqual(entries(db), [
        ["Lucky", true],
        ["Airbag", true],
      ]);
      assert.deepEqual(favoriteTitles(db), ["Lucky"]);
    }
    assert.deepEqual(liveSongs(service), [
      ["Airbag", 1],
      ["Lucky", 11],
    ]);
    // A phone with no file gets each song once, starred and in its place.
    const c = await phone(service, []);
    await c.sync();
    assert.deepEqual(files(c.db).toSorted(), [
      ["Airbag", false],
      ["Lucky", false],
    ]);
    assert.deepEqual(favoriteTitles(c.db), ["Lucky"]);

    // What b changes afterwards still names the song the other phones have.
    setFavorites(b.db, [b.track("Lucky")], false, b.now() + 1_000_000);
    await settled(b, a, c);
    for (const { db } of [a, b, c]) assert.deepEqual(favoriteTitles(db), []);
  });

  test("the file saved again with the tags it had keeps the account's song", async () => {
    const { service, a, b } = await fixedOnOne();
    await settled(b, a);
    b.retag(LUCKY, {});
    await settled(b, a);
    assert.deepEqual(liveSongs(service), [
      ["Airbag", 1],
      ["Lucky", 11],
    ]);
    assert.equal(files(b.db).length, 2);
    // And Fix Songs run here too changes nothing for the others.
    b.retag(LUCKY, { trackNumber: 11 });
    b.retag(AIRBAG, { trackNumber: 1 });
    await settled(b, a);
    for (const { db } of [a, b]) assert.equal(files(db).length, 2);
    assert.equal(liveSongs(service).length, 2);
  });

  test("a title, number or album corrected on one phone is the same download on the other", async () => {
    for (const [was, is] of [
      [{ title: "Lukcy" }, { title: "Lucky" }],
      [{ trackNumber: 10 }, { trackNumber: 11 }],
      [{ album: "OK Computr" }, { album: "OK Computer" }],
    ] as const) {
      const wrong = { ...LUCKY, trackNumber: 11, videoId: "vLucky", ...was };
      const service = testSyncService();
      const a = await phone(service, []);
      const b = await phone(service, []);
      for (const each of [a, b]) each.addFile(wrong);
      await a.sync({ songsChanged: true });
      await b.sync({ songsChanged: true });
      a.retag(wrong, is);
      await a.sync({ songsChanged: true });
      await settled(b, a);
      assert.deepEqual(files(b.db), [[wrong.title, true]]);
      assert.deepEqual(files(a.db), [["Lucky", true]]);
      assert.deepEqual(liveSongs(service), [["Lucky", 11]]);
    }
  });

  test("a song deleted and another added in its place are two songs, whatever their lengths", async () => {
    const intro = { ...AIRBAG, title: "Intro", trackNumber: 1 };
    for (const [old, other] of [
      [
        { ...AIRBAG, trackNumber: 1 },
        { ...AIRBAG, title: "Karma Police", trackNumber: 1 },
      ],
      [intro, { ...intro, trackNumber: 7 }],
      [intro, { ...intro, trackNumber: 7, durationMs: 285_000 }],
    ] as const) {
      for (const order of ["delete", "delete, sync", "add"] as const) {
        const service = testSyncService();
        const a = await phone(service, [old]);
        const b = await phone(service, [old]);
        await settled(a, b);
        createPlaylist(
          b.db,
          "Drive",
          [{ source: "library", trackId: b.track(old.title) }],
          b.now(),
        );
        await settled(b, a);
        const gone = a.track(old.title);
        const add = () => {
          const file = { ...scanned(other), path: "/Music/other.mp3" };
          saveBatch(a.db, creditSplits(), [file], [], [], a.now());
        };
        if (order === "add") add();
        removeSongs(a.db, creditSplits(), [gone], a.now());
        if (order === "delete, sync") await a.sync();
        if (order !== "add") add();
        await a.sync({ songsChanged: true });
        await settled(b, a);

        const why = `${old.title} then ${other.title} ${other.trackNumber}, ${order}`;
        const key = recordingKey(scanned(old));
        assert.equal(keyOf(b.db, old.title), key, why);
        assert.deepEqual(
          entries(b.db).map(([title]) => title),
          [old.title],
          why,
        );
        // What b does with its file never reaches a's song.
        removeSongs(b.db, creditSplits(), [b.track(old.title)], b.now());
        await settled(b, a);
        assert.deepEqual(liveSongs(service), [[other.title, other.trackNumber]], why);
      }
    }
  });

  test("two files of one title numbered elsewhere never take one number", async () => {
    const [one, two] = [
      { ...AIRBAG, title: "Intro", durationMs: 101_000 },
      { ...AIRBAG, title: "Intro", durationMs: 100_000 },
    ];
    const file = (song: Song, path: string) => ({ ...scanned(song), path });
    const save = (each: Phone, ...some: IndexedTrack[]) =>
      saveBatch(each.db, creditSplits(), some, [], [], each.now());
    // Numbered at once, or one at a time with a sync between; b holds both, or only one.
    for (const held of [2, 1]) {
      for (const atOnce of [true, false]) {
        const service = testSyncService();
        const a = await phone(service, []);
        const b = await phone(service, []);
        const both = [file(one, "/M/1.mp3"), file(two, "/M/2.mp3")];
        save(a, ...both);
        save(b, ...both.slice(0, held));
        await settled(a, b);
        save(a, file({ ...one, trackNumber: 1 }, "/M/1.mp3"));
        if (!atOnce) await settled(a, b);
        save(a, file({ ...two, trackNumber: 7 }, "/M/2.mp3"));
        await settled(a, b);
        const tracks = b.db.select().from(schema.tracks).all();
        const why = `${held} here, ${atOnce ? "at once" : "one at a time"}`;
        for (const track of tracks)
          if (track.path !== null)
            assert.equal(track.recordingKey, recordingKey(scanned(one)), why);
        assert.deepEqual(
          tracks.flatMap((track) => (track.path === null ? [track.trackNumber] : [])).toSorted(),
          [1, 7],
          why,
        );
      }
    }
  });

  test("a song and its entry pulled with a retag arrive in that sync", async () => {
    const { a, b } = await fixedOnOne();
    const karma: Song = { ...AIRBAG, title: "Karma Police", trackNumber: 6, durationMs: 264_000 };
    a.addFile(karma);
    addToPlaylist(
      a.db,
      lastAdded(a),
      [{ source: "library", trackId: a.track("Karma Police") }],
      a.now(),
    );
    await a.sync({ songsChanged: true });
    // Nothing changed on b, so no later sync looks at its songs again.
    await b.sync();
    assert.deepEqual(entries(b.db), [
      ["Lucky", true],
      ["Airbag", true],
      ["Karma Police", false],
    ]);
  });

  test("a song that reaches the account while a phone sends its own arrives in that sync", async () => {
    const service = testSyncService();
    const a = await phone(service, []);
    const b = await phone(service, []);
    await settled(a, b);
    a.addFile(LUCKY);
    await a.sync({ songsChanged: true });
    b.addFile({ ...AIRBAG, title: "Karma Police" });
    let sent = false;
    const to: SyncTransport = {
      request: async (method, path, body) => {
        if (method === "POST" && !sent) {
          sent = true;
          a.addFile(AIRBAG);
          await a.sync({ songsChanged: true });
        }
        return service.request(method, path, body);
      },
    };
    await b.sync({ songsChanged: true, to });
    assert.deepEqual(
      files(b.db)
        .map(([title]) => title)
        .toSorted(),
      ["Airbag", "Karma Police", "Lucky"],
    );
  });

  test("an entry and a star made on the old tags while the other phone retagged still arrive", async () => {
    const service = testSyncService();
    const a = await phone(service, UNNUMBERED);
    const b = await phone(service, UNNUMBERED);
    await a.sync();
    await b.sync();
    createPlaylist(b.db, "Drive", [{ source: "library", trackId: b.track("Lucky") }], b.now());
    setFavorites(b.db, [b.track("Lucky")], true, b.now());
    await b.sync();
    a.retag(LUCKY, { trackNumber: 11 });
    await a.sync({ songsChanged: true });
    await settled(b, a);
    for (const { db } of [a, b]) {
      assert.deepEqual(entries(db), [["Lucky", true]]);
      assert.deepEqual(favoriteTitles(db), ["Lucky"]);
    }
  });

  test("files tagged differently from the start are one song on each phone, and its marks reach both", async () => {
    const service = testSyncService();
    const a = await phone(service, [{ ...LUCKY, trackNumber: 11 }]);
    const b = await phone(service, [LUCKY]);
    createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Lucky") }], a.now());
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    await settled(a, b);
    for (const { db } of [a, b]) {
      assert.deepEqual(files(db), [["Lucky", true]]);
      assert.deepEqual(entries(db), [["Lucky", true]]);
      assert.deepEqual(favoriteTitles(db), ["Lucky"]);
    }
    setFavorites(b.db, [b.track("Lucky")], false, 1_000_000);
    await settled(b, a);
    for (const { db } of [a, b]) assert.deepEqual(favoriteTitles(db), []);
  });

  test("whatever the order of retags and syncs, a favorite and an entry nobody touched stay", async () => {
    // Every order of up to four retags and syncs that lost the favorite on both phones: a phone
    // writes the number (n) or takes it off (-), or syncs (s).
    const orders = `A- An B-|A- An B- As|A- An Bs B-|A- As An B-|A- As B- Bn|A- B- As Bn|A- B- Bn
      |A- B- Bn As|A- Bs An B-|A- Bs B- Bn|As A- An B-|As A- B- Bn|B- A- An Bs|B- A- Bs An
      |B- Bn A- Bs|B- Bs A- An|Bs A- An B-|Bs A- B- Bn`;
    const numbered = { ...LUCKY, trackNumber: 11 };
    for (const order of orders.split("|").map((each) => each.trim())) {
      const service = testSyncService();
      const a = await phone(service, [numbered]);
      const b = await phone(service, [numbered]);
      await settled(a, b);
      setFavorites(a.db, [a.track("Lucky")], true, a.now());
      createPlaylist(b.db, "Drive", [{ source: "library", trackId: b.track("Lucky") }], b.now());
      await settled(a, b);
      for (const step of order.split(" ")) {
        const on = step.startsWith("A") ? a : b;
        if (step.endsWith("s")) await on.sync({ songsChanged: true });
        else on.retag(numbered, step.endsWith("n") ? {} : { trackNumber: undefined });
      }
      await settled(a, b);
      for (const { db } of [a, b]) {
        assert.deepEqual(favoriteTitles(db), ["Lucky"], order);
        assert.deepEqual(entries(db), [["Lucky", true]], order);
        assert.deepEqual(files(db), [["Lucky", true]], order);
      }
    }
  });

  test("a Library doubled before heals at the next sync, on both phones, once", async () => {
    const { service, a, b, before } = await fixedOnOne();
    await settled(b, a);
    endPlay(
      b.db,
      recordPlay(b.db, played(b.track("Lucky"), 7_000)),
      played(b.track("Lucky"), 7_000),
    );
    await settled(b, a);
    doubledByOldWave(b, before);
    // As the bug left it: each song twice, the playlist on the copies with no file.
    assert.equal(files(b.db).length, 4);
    assert.deepEqual(entries(b.db), [
      ["Lucky", false],
      ["Airbag", false],
    ]);
    const accountBefore = service.rows();

    const { pushed } = await b.sync({ songsChanged: true });

    assert.deepEqual(files(b.db).toSorted(), [
      ["Airbag", true],
      ["Lucky", true],
    ]);
    assert.deepEqual(entries(b.db), [
      ["Lucky", true],
      ["Airbag", true],
    ]);
    assert.deepEqual(favoriteTitles(b.db), ["Lucky"]);
    assert.equal(playCounts(b.db).length, 1);
    // The account already names each song once: nothing changes there or on a.
    assert.equal(pushed, 0);
    assert.deepEqual(service.rows(), accountBefore);
    const healed = b.db.select().from(schema.tracks).all();
    await settled(a, b);
    assert.deepEqual(b.db.select().from(schema.tracks).all(), healed);
    assert.deepEqual(entries(a.db), [
      ["Lucky", true],
      ["Airbag", true],
    ]);
  });

  test("healing a doubled Library keeps the copy's dislike, and one entry where a playlist holds both", async () => {
    const { a, b, before } = await fixedOnOne();
    await settled(b, a);
    doubledByOldWave(b, before);
    const copy = (title: string) =>
      b.db
        .select()
        .from(schema.tracks)
        .all()
        .find((row) => row.title === title && row.path === null)?.id ?? -1;
    setDislikes(b.db, [disliked(copy("Airbag"), "Airbag")], b.now());
    const [playlist] = selectPlaylists(b.db);
    const file = [{ source: "library" as const, trackId: b.track("Lucky") }];
    addToPlaylist(b.db, playlist?.id ?? -1, file, b.now());
    assert.equal(entries(b.db).length, 3);

    await settled(b, a);

    for (const each of [a, b]) {
      assert.deepEqual(entries(each.db), [
        ["Lucky", true],
        ["Airbag", true],
      ]);
      assert.deepEqual(
        selectDislikes(each.db).map((row) => row.key),
        [String(each.track("Airbag"))],
      );
    }
  });

  test("a Library doubled before and then fixed here too, under one key, heals", async () => {
    const { a, b, before } = await fixedOnOne();
    await settled(b, a);
    doubledByOldWave(b, before);
    b.retag(LUCKY, { trackNumber: 11 });
    b.retag(AIRBAG, { trackNumber: 1 });
    assert.equal(files(b.db).length, 4);
    await settled(b, a);
    assert.deepEqual(files(b.db).toSorted(), [
      ["Airbag", true],
      ["Lucky", true],
    ]);
    assert.deepEqual(entries(b.db), [
      ["Lucky", true],
      ["Airbag", true],
    ]);
  });

  test("songs with no file here, and other recordings of a title, keep their Tracks", async () => {
    const service = testSyncService();
    const others: Song[] = [
      { ...EXIT_MUSIC },
      // Another album, another version, another length, and another song of one name on the album.
      { ...LUCKY, album: "Lucky (Single)" },
      { ...LUCKY, title: "Lucky (Live)", trackNumber: 12 },
      { ...LUCKY, album: "Help", durationMs: 259_500 },
      {
        title: "Untitled",
        album: "Demos",
        artist: "Radiohead",
        trackNumber: 7,
        durationMs: 60_500,
      },
    ];
    const a = await phone(service, others);
    const untitled = { ...(others[4] as Song), trackNumber: 3, durationMs: 60_000 };
    const mine = [LUCKY, untitled];
    const b = await phone(service, mine);
    await settled(a, b);
    await settled(a, b);
    assert.equal(files(b.db).length, others.length + mine.length);
    assert.equal(files(b.db).filter(([, filed]) => !filed).length, others.length);
    assert.equal(files(a.db).filter(([, filed]) => !filed).length, mine.length);
    assert.equal(liveSongs(service).length, others.length + mine.length);

    // One of them deleted elsewhere isn't a retag to the other: both stay apart.
    a.remove("Untitled");
    await settled(a, b);
    assert.ok(files(b.db).some(([title, filed]) => title === "Untitled" && filed));
  });

  test("a second copy whose file went missing is not taken for one a sync made", async () => {
    const service = testSyncService();
    const a = await phone(service, [LUCKY]);
    const copy = { ...LUCKY, title: "Lucky (Remastered)" };
    a.addFile(copy);
    await a.sync({ songsChanged: true });
    a.loseFiles(["Lucky (Remastered)"]);
    await settled(a);
    assert.deepEqual(files(a.db).toSorted(), [
      ["Lucky (Remastered)", false],
      ["Lucky", true],
    ]);
  });

  test("random retags on one phone, with edits on both, leave each song once and the phones alike", async () => {
    for (let seed = 1; seed <= 8; seed++) {
      let state = seed;
      /** A whole number under [below] (mulberry32's step). */
      const pick = (below: number): number => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) % below;
      };
      const service = testSyncService();
      const songs = [...UNNUMBERED, { ...EXIT_MUSIC, videoId: "exit-video" }];
      const a = await phone(service, songs);
      const b = await phone(service, songs);
      await settled(a, b);
      createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Lucky") }], a.now());
      await settled(a, b);
      const did: string[] = [];
      for (let step = 0; step < 14; step++) {
        const song = songs[pick(songs.length)] as Song;
        const on = pick(2) === 0 ? a : b;
        const name = on === a ? "a" : "b";
        const what = pick(5);
        did.push(`${name}${what}:${song.title}`);
        if (what === 0) a.retag(song, { trackNumber: 1 + pick(12) });
        else if (what === 1) b.retag(song, {});
        else if (what === 2) setFavorites(on.db, [on.track(song.title)], pick(2) === 0, on.now());
        else if (what === 3) {
          const [playlist] = selectPlaylists(on.db);
          const added = [{ source: "library" as const, trackId: on.track(song.title) }];
          addToPlaylist(on.db, playlist?.id ?? -1, added, on.now());
        } else await on.sync({ songsChanged: true });
      }
      const why = `seed ${seed}: ${did.join(" ")}`;
      await settled(a, b);
      const titles = songs.map((song) => song.title).toSorted();
      for (const { db } of [a, b]) {
        assert.deepEqual(
          files(db).toSorted(),
          titles.map((title) => [title, true]),
          why,
        );
        assert.ok(
          entries(db).every(([, filed]) => filed),
          why,
        );
      }
      assert.deepEqual(entries(b.db), entries(a.db), why);
      assert.deepEqual(favoriteTitles(b.db).toSorted(), favoriteTitles(a.db).toSorted(), why);
      assert.deepEqual(
        liveSongs(service).map(([title]) => title),
        titles,
        why,
      );
    }
  });
});

const lastAdded = (each: Phone) => selectPlaylists(each.db)[0]?.id ?? -1;

const streamedSong = (videoId: string, song: FixtureTrack) => ({
  source: "stream" as const,
  song: {
    videoId,
    title: song.title,
    artists: [song.artist ?? ""],
    album: song.album ?? null,
    durationMs: song.durationMs ?? 0,
    artworkUrl: null,
    explicit: false,
  },
});

/** The live entries' account ids of [each]'s playlists. */
const liveEntryIds = (each: Phone): string[] =>
  each.db
    .select()
    .from(schema.playlistItems)
    .all()
    .flatMap((row) => (row.deleted ? [] : [row.syncId]))
    .toSorted();

describe("one song added as a stream on one phone and as a file on another (#2648)", () => {
  /** a has Lucky's file; each phone added the song before it pulled the other's entry. */
  const addedOnBoth = async (first: "stream" | "file") => {
    const service = testSyncService();
    const a = await phone(service, [LUCKY]);
    const b = await phone(service, []);
    createPlaylist(a.db, "Drive", [], a.now());
    await a.sync();
    await b.sync();
    const later = first === "stream" ? a : b;
    for (let tick = 0; tick < 20; tick++) later.now();
    addToPlaylist(
      b.db,
      lastAdded(b),
      [streamedSong("vLucky", LUCKY), streamedSong("vAirbag", AIRBAG)],
      b.now(),
    );
    addToPlaylist(a.db, lastAdded(a), [{ source: "library", trackId: a.track("Lucky") }], a.now());
    const added = (first === "stream" ? b : a).db
      .select()
      .from(schema.playlistItems)
      .all()
      .toSorted((x, y) => x.addedAt - y.addedAt || x.id - y.id)[0];
    assert.ok(added);
    return { a, b, first: added.syncId };
  };

  for (const first of ["stream", "file"] as const) {
    test(`whatever the order of scans and syncs, both keep the ${first} added first, playing the file`, async () => {
      // Every order that can end differently: a scan or a download on one phone and anything on
      // the other can swap.
      const orders = [
        ["a scans", "a syncs", "b downloads", "b syncs"],
        ["a scans", "a syncs", "b syncs", "b downloads"],
        ["a syncs", "a scans", "b downloads", "b syncs"],
        ["a syncs", "a scans", "b syncs", "b downloads"],
        ["b downloads", "b syncs", "a scans", "a syncs"],
        ["b downloads", "b syncs", "a syncs", "a scans"],
        ["b syncs", "b downloads", "a scans", "a syncs"],
        ["b syncs", "b downloads", "a syncs", "a scans"],
      ] as const;
      for (const order of orders) {
        const { a, b, first: kept } = await addedOnBoth(first);
        // b sent its entries up first, as in the report.
        await b.sync();
        await a.sync({ songsChanged: true });
        for (const step of order) {
          if (step === "a syncs") await a.sync();
          else if (step === "a scans") a.scanEnds();
          else if (step === "b syncs") await b.sync();
          else b.addFile({ ...LUCKY, videoId: "vLucky" });
        }
        await settled(a, b);
        a.scanEnds();
        b.scanEnds();
        await settled(a, b);
        const why = order.join(", ");
        for (const each of [a, b]) {
          assert.deepEqual(
            entries(each.db).toSorted(),
            [
              ["Airbag", false],
              ["Lucky", true],
            ],
            why,
          );
          assert.ok(liveEntryIds(each).includes(kept), why);
          assert.deepEqual(selectPlaylistRemovals(each.db, lastAdded(each)), [], why);
        }
        assert.deepEqual(liveEntryIds(a), liveEntryIds(b), why);
      }
    });
  }
});

describe("playlist entries of songs whose files are gone for a while (#2648)", () => {
  const drive = (each: Phone, titles: readonly string[]) =>
    createPlaylist(
      each.db,
      "Drive",
      titles.map((title) => ({ source: "library" as const, trackId: each.track(title) })),
      each.now(),
    );

  test("a song added offline, its file gone before the account had it, keeps its place and plays again", async () => {
    const service = testSyncService();
    const a = await phone(service, []);
    await a.sync();
    a.addFile(LUCKY);
    a.addFile(AIRBAG);
    drive(a, ["Lucky", "Airbag"]);
    const ids = liveEntryIds(a);
    a.loseFiles(["Lucky"]);
    await settled(a);
    assert.deepEqual(entries(a.db), [
      ["Lucky", false],
      ["Airbag", true],
    ]);
    // Another phone gets it too, in its place.
    const b = await phone(service, []);
    await settled(b, a);
    assert.deepEqual(
      entries(b.db).map(([title]) => title),
      ["Lucky", "Airbag"],
    );

    a.addFile(LUCKY);
    a.scanEnds();
    await settled(a, b);
    assert.deepEqual(entries(a.db), [
      ["Lucky", true],
      ["Airbag", true],
    ]);
    assert.deepEqual(liveEntryIds(a), ids);
    assert.deepEqual(liveEntryIds(b), ids);
  });

  test("songs another phone took out of the Library keep their entries while the files here are gone", async () => {
    const service = testSyncService();
    const a = await phone(service, UNNUMBERED);
    const b = await phone(service, []);
    drive(a, ["Lucky", "Airbag"]);
    await settled(a, b);
    const ids = liveEntryIds(a);
    b.remove("Lucky");
    await settled(b, a);
    a.scanEnds();
    await settled(a, b);

    a.loseFiles(["Lucky", "Airbag"]);
    await settled(a, b);
    for (const each of [a, b]) {
      assert.deepEqual(entries(each.db), [
        ["Lucky", false],
        ["Airbag", false],
      ]);
    }
    // The song itself left the Library, as its removal asked.
    assert.deepEqual(files(a.db), [["Airbag", false]]);

    a.addFile(LUCKY);
    a.addFile(AIRBAG);
    a.scanEnds();
    await settled(a, b);
    assert.deepEqual(entries(a.db), [
      ["Lucky", true],
      ["Airbag", true],
    ]);
    for (const each of [a, b]) assert.deepEqual(liveEntryIds(each), ids);
  });

  test("a song retagged elsewhere while its file is gone here keeps the entry the other phone sent", async () => {
    const service = testSyncService();
    const a = await phone(service, [LUCKY]);
    const b = await phone(service, [LUCKY]);
    drive(a, ["Lucky"]);
    await settled(a, b);
    const ids = liveEntryIds(a);
    a.loseFiles(["Lucky"]);
    await settled(a, b);
    b.retag(LUCKY, { trackNumber: 11 });
    await settled(b, a);
    // Still the Library's song on both, under its new tags: a's isn't turned into a search.
    const [item] = selectPlaylist(a.db, lastAdded(a))?.items ?? [];
    assert.equal(item?.source, "library");
    assert.deepEqual(entries(b.db), [["Lucky", true]]);
    for (const each of [a, b]) assert.deepEqual(liveEntryIds(each), ids);
  });

  test("a song taken out of a playlist elsewhere stays out while its file is gone, and once it's back", async () => {
    const service = testSyncService();
    const a = await phone(service, UNNUMBERED);
    const b = await phone(service, UNNUMBERED);
    drive(a, ["Lucky", "Airbag"]);
    await settled(a, b);
    a.loseFiles(["Lucky"]);
    await settled(a, b);
    // b retags the song and takes it out of the playlist, then it leaves the account: the removal
    // names a key a never gets a song for, and takes out the entry a holds all the same.
    b.retag(LUCKY, { trackNumber: 11 });
    const [lucky] = selectPlaylist(b.db, lastAdded(b))?.items ?? [];
    removePlaylistItems(b.db, lastAdded(b), [lucky?.itemId ?? -1], b.now());
    await b.sync({ songsChanged: true });
    const key = keyOf(b.db, "Lucky") ?? "";
    service.pushTables({
      songs: [{ id: key, changedAt: b.now() + 1_000, phoneId: "another", deleted: true }],
    });
    await a.sync();
    assert.deepEqual(entries(a.db), [["Airbag", true]]);
    await settled(b, a);
    for (const each of [a, b]) assert.deepEqual(entries(each.db), [["Airbag", true]]);
    a.addFile(LUCKY);
    a.scanEnds();
    await settled(a, b);
    for (const each of [a, b]) assert.deepEqual(entries(each.db), [["Airbag", true]]);
  });

  test("a song taken out of a playlist leaves it on a phone that retagged the song meanwhile", async () => {
    const download: Song = { ...LUCKY, videoId: "vLucky" };
    // The phone that takes it out has the song without a file, or downloads it right after.
    for (const downloads of [false, true]) {
      const service = testSyncService();
      const a = await phone(service, []);
      const b = await phone(service, []);
      drive(a, []);
      await settled(a, b);
      b.addFile(download);
      const added = [{ source: "library" as const, trackId: b.track("Lucky") }];
      addToPlaylist(b.db, lastAdded(b), added, b.now());
      await b.sync({ songsChanged: true });
      await a.sync();
      b.retag(download, { trackNumber: 11 });
      const [item] = selectPlaylist(a.db, lastAdded(a))?.items ?? [];
      removePlaylistItems(a.db, lastAdded(a), [item?.itemId ?? -1], a.now());
      if (downloads) a.download({ ...download, trackNumber: 11 }, a.track("Lucky"));
      await settled(a, b);
      for (const each of [a, b]) assert.deepEqual(entries(each.db), [], `downloads: ${downloads}`);
    }
  });

  test("a song added to a playlist before its removal elsewhere arrives shows on the phone that removed it", async () => {
    const service = testSyncService();
    const a = await phone(service, [LUCKY]);
    const b = await phone(service, []);
    drive(a, []);
    await settled(a, b);
    b.remove("Lucky");
    const added = [{ source: "library" as const, trackId: a.track("Lucky") }];
    addToPlaylist(a.db, lastAdded(a), added, a.now());
    await a.sync();
    await settled(b, a);
    const c = await phone(service, []);
    await settled(c, a, b);
    assert.deepEqual(entries(a.db), [["Lucky", true]]);
    for (const each of [b, c]) assert.deepEqual(entries(each.db), [["Lucky", false]]);
    for (const each of [b, c]) assert.deepEqual(liveEntryIds(each), liveEntryIds(a));
  });

  test("a playlist holding a song's two copies keeps one entry when the one whose file is gone leaves", async () => {
    const service = testSyncService();
    const a = await phone(service, []);
    a.addFile(LUCKY);
    await a.sync({ songsChanged: true });
    const copy = { ...LUCKY, title: "Lucky (Remastered)" };
    a.addFile(copy);
    drive(a, ["Lucky (Remastered)", "Lucky"]);
    a.loseFiles(["Lucky (Remastered)"]);
    await settled(a);
    assert.deepEqual(entries(a.db), [["Lucky", true]]);
  });
});

/** Wave's check for a music video the Library has on an album: the two become one song (#2650). */
const mergeVideos = (on: Phone): number => {
  const pairs = albumVersionDuplicates(selectDuplicateCheckFiles(on.db), []);
  for (const pair of pairs) {
    const lengths = { old: pair.old.durationMs, new: pair.new.durationMs };
    const fix = replacementDuplicateFix(pair, lengths, "albumVersion");
    assert.ok(fix.kind === "fix" && fixReplacementDuplicate(on.db, creditSplits(), fix, on.now()));
  }
  return pairs.length;
};

describe("retags, merges, stars and playlist entries together, on two phones (#2636)", () => {
  const VIDEO: Song = {
    title: "Lucky (Official Video)",
    artist: "Radiohead",
    durationMs: 275_000,
    videoId: "vLuckyMV",
  };
  const SONGS: readonly Song[] = [...UNNUMBERED, { ...EXIT_MUSIC, videoId: "vExit" }];
  /** The song a title is: the video and the album's Lucky are one once merged. */
  const songOf = (title: string) => (title === VIDEO.title ? LUCKY.title : title);

  test("a song unstarred on one phone whose starred video joins it on the other ends alike on both", async () => {
    const service = testSyncService();
    const a = await phone(service, SONGS);
    const b = await phone(service, SONGS);
    await settled(a, b);
    setFavorites(b.db, [b.addFile(VIDEO)], true, 1_000_000);
    setFavorites(a.db, [a.track("Lucky")], true, 1_001_000);
    setFavorites(a.db, [a.track("Lucky")], false, 1_002_000);
    await settled(a, b);
    assert.equal(mergeVideos(b), 1);
    await settled(b, a);
    // As in every merge, the song is starred when either was.
    for (const { db } of [a, b])
      assert.deepEqual(
        listFavoriteEntries(db).map((each) => each.source === "library" && each.track.title),
        ["Lucky"],
      );
  });

  /** Both phones holding the three songs, after [steps] random changes of [seed], settled. */
  const run = async (seed: number, steps: number) => {
    let state = seed * 7_919;
    const pick = (count: number) => {
      state = (state * 48_271) % 2_147_483_647;
      return state % count;
    };
    const service = testSyncService();
    const phones = [await phone(service, SONGS), await phone(service, SONGS)] as const;
    createPlaylist(phones[0].db, "Drive", [], phones[0].now());
    await settled(...phones);
    const starred = new Map<string, boolean>();
    const added = new Set<string>();
    const takenOut = new Map<string, string>();
    const plays: number[] = [];
    const did: string[] = [];
    let videoStarred = false;
    let videoAdded = false;
    let merged = false;
    for (let step = 1; step <= steps; step++) {
      // One time for both phones, so the later of two changes is the listener's last.
      for (const each of phones) while (each.now() < step * 20_000 + 100_000);
      const on = phones[pick(2)] as Phone;
      const song = SONGS[pick(SONGS.length)] as Song;
      const what = pick(12);
      const play = (trackId: number, { durationMs }: Song) => {
        const startedAt = on.now();
        const event = played(trackId, startedAt, { durationMs });
        endPlay(on.db, recordPlay(on.db, event), event);
        plays.push(startedAt);
      };
      const add = (trackId: number, title: string) => {
        const [playlist] = selectPlaylists(on.db);
        addToPlaylist(on.db, playlist?.id ?? -1, [{ source: "library", trackId }], on.now());
        added.add(songOf(title));
      };
      const track = on.track(song.title);
      if (what <= 1) {
        // Any number on the one with a video; on the others, their number or none.
        const number = song.videoId === undefined ? song.durationMs! % 7 : 1 + pick(9);
        on.retag(song, { trackNumber: pick(2) === 0 ? number : undefined });
      } else if (what === 2 || what === 3) {
        // Marked so already, it changes nothing.
        if (selectFavoriteTrackIds(on.db).includes(track) === (what === 2)) continue;
        setFavorites(on.db, [track], what === 2, on.now());
        starred.set(song.title, what === 2);
        // Once the video and Lucky are one song, an unstar takes the star of both.
        if (merged && what === 3 && song.title === LUCKY.title) videoStarred = false;
      } else if (what === 4 || what === 5) add(track, song.title);
      else if (what === 6 && step % 3 === 0) {
        const [playlist] = selectPlaylists(on.db);
        const items = selectPlaylist(on.db, playlist?.id ?? -1)?.items ?? [];
        const item = items[pick(items.length + 1)];
        if (item?.source !== "library") continue;
        const row = on.db
          .select()
          .from(schema.playlistItems)
          .where(eq(schema.playlistItems.id, item.itemId))
          .get();
        takenOut.set(row?.syncId ?? "", songOf(item.track.title));
        removePlaylistItems(on.db, playlist?.id ?? -1, [item.itemId], on.now());
      } else if (what === 7) play(track, song);
      else if (what === 8 && !videoAdded) {
        videoAdded = true;
        const id = on.addFile(VIDEO);
        play(id, VIDEO);
        if (pick(2) === 0) add(id, VIDEO.title);
        videoStarred = pick(2) === 0;
        if (videoStarred) setFavorites(on.db, [id], true, on.now());
      } else if (what === 9) merged = mergeVideos(on) > 0 || merged;
      else await on.sync({ songsChanged: true });
      const name = on === phones[0] ? "a" : "b";
      did.push(`${name}${what}:${song.title}`);
    }
    await settled(...phones);
    for (const each of phones) mergeVideos(each);
    await settled(...phones);
    const why = `seed ${seed}: ${did.join(" ")}`;
    return { phones, starred, videoStarred, added, takenOut, plays, why };
  };

  test("both phones end alike, with every song, star, entry and play the listener left", async () => {
    // Each of these once lost or doubled something.
    for (const seed of [20, 24, 26, 42, 166, 223, 304, 450]) {
      const { phones, starred, videoStarred, added, takenOut, plays, why } = await run(seed, 40);
      const [a, b] = phones;
      const titles = SONGS.map((song) => song.title).toSorted();
      const favorites = (each: Phone) =>
        listFavoriteEntries(each.db).map((favorite) =>
          songOf(favorite.source === "library" ? favorite.track.title : favorite.song.title),
        );
      for (const each of phones) {
        assert.deepEqual(
          files(each.db).toSorted(),
          titles.map((title) => [title, true]),
          why,
        );
        assert.deepEqual(
          listeningHistory(each.db)
            .rows.map((row) => row.startedAt)
            .toSorted((x, y) => x - y),
          plays,
          why,
        );
        const stars = favorites(each);
        assert.equal(new Set(stars).size, stars.length, why);
        for (const [title, on] of starred) {
          // The video's own star may stay with the song the two are.
          if (!on && title === LUCKY.title && videoStarred) continue;
          assert.equal(stars.includes(title), on, `${title}, ${why}`);
        }
        const listed = entries(each.db);
        assert.equal(new Set(listed.map(([title]) => title)).size, listed.length, why);
        assert.ok(
          listed.every(([, filed]) => filed),
          why,
        );
        for (const id of liveEntryIds(each)) assert.ok(!takenOut.has(id), why);
        for (const title of added)
          if (![...takenOut.values()].includes(title))
            assert.ok(
              listed.some(([held]) => held === title),
              `${title}, ${why}`,
            );
      }
      assert.deepEqual(favorites(b).toSorted(), favorites(a).toSorted(), why);
      assert.deepEqual(entries(b.db), entries(a.db), why);
      assert.deepEqual(liveEntryIds(b), liveEntryIds(a), why);
    }
  });
});

/** When each play in Listening History started, the newest first. */
const historyTimes = (db: TestDatabase) => listeningHistory(db).rows.map((row) => row.startedAt);

/** The removals kept here: the play, whether it was brought back, and whether the account has it. */
const removalsKept = (db: TestDatabase) =>
  db
    .select()
    .from(schema.playRemovals)
    .all()
    .map(({ playId, deleted, pushed }) => ({ playId, undone: deleted, pushed }));

describe("removed plays", () => {
  type Phone = Awaited<ReturnType<typeof phone>>;

  /** Plays Airbag here at [startedAt] and gives the play's local id. */
  const listen = ({ db, track }: Phone, startedAt: number): number => {
    const play = played(track("Airbag"), startedAt);
    const id = recordPlay(db, play);
    endPlay(db, id, play);
    return id;
  };

  const playAt = (db: TestDatabase, startedAt: number): number =>
    db
      .select({ id: schema.playEvents.id })
      .from(schema.playEvents)
      .where(eq(schema.playEvents.startedAt, startedAt))
      .get()?.id ?? -1;

  test("a play removed on one phone leaves the other and never comes back, and Undo returns it at its time", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const removed = listen(a, 5_000);
    listen(a, 6_000);
    await a.sync();
    await b.sync();
    const whole = playCounts(b.db);
    assert.deepEqual(historyTimes(b.db), [6_000, 5_000]);

    assert.deepEqual(removePlays(a.db, [removed], a.now()), [removed]);
    await a.sync();
    const pulled = (await b.sync()).pulled;
    assert.deepEqual([pulled.playRemovals, pulled.plays], [true, false]);
    assert.deepEqual(historyTimes(b.db), [6_000]);
    assert.deepEqual(playCounts(b.db), playCounts(a.db));

    // Nothing more to say, and the whole account pulled again brings nothing back.
    for (const each of [a, b]) {
      each.db.update(schema.syncState).set({ cursor: null }).run();
      const again = await each.sync();
      assert.deepEqual([again.pulled.playRemovals, again.pushed], [false, 0]);
      assert.deepEqual(historyTimes(each.db), [6_000]);
    }

    // Undone on the other phone.
    restorePlays(b.db, [playAt(b.db, 5_000)], b.now());
    await b.sync();
    assert.equal((await a.sync()).pulled.playRemovals, true);
    for (const { db } of [a, b]) {
      assert.deepEqual(historyTimes(db), [6_000, 5_000]);
      assert.deepEqual(playCounts(db), whole);
    }
  });

  test("a sync that fails after a page still says what the page changed", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const id = listen(a, 5_000);
    await a.sync();
    await b.sync();
    removePlays(a.db, [id], a.now());
    await a.sync();
    // B has something to push, which the service never answers.
    listen(b, 6_000);
    const told: boolean[] = [];
    await assert.rejects(
      syncCycle({
        db: b.db,
        splits: creditSplits(),
        transport: {
          request: async (method, path, body) => {
            if (method === "POST") throw new Error("offline");
            return service.request(method, path, body);
          },
        },
        account: "ana@example.com",
        preferences: { value: () => null, apply: () => {} },
        now: b.now,
        songsChanged: false,
        wait: async () => {},
        stopped: ({ playRemovals }) => void told.push(playRemovals),
      }),
      /offline/u,
    );
    assert.deepEqual(told, [true]);
    assert.deepEqual(historyTimes(b.db), [6_000]);
    assert.equal(
      (await b.sync()).pulled.playRemovals,
      false,
      "the next one doesn't bring it again",
    );
  });

  test("a play that goes up after its removal stays removed everywhere", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    // Still going on, so only its removal goes up.
    const play = played(a.track("Airbag"), 5_000);
    const id = recordPlay(a.db, play);
    removePlays(a.db, [id], a.now());
    await a.sync();
    assert.deepEqual([service.rows().playRemovals.length, service.rows().plays.length], [1, 0]);
    // No play of b's changed: nothing there to read again.
    assert.equal((await b.sync()).pulled.playRemovals, false);

    endPlay(a.db, id, play);
    await a.sync();
    await b.sync();
    const c = await phone(service);
    await c.sync();
    for (const { db } of [a, b, c]) {
      assert.deepEqual(historyTimes(db), []);
      assert.deepEqual(playCounts(db), []);
    }
    assert.equal(service.rows().plays.length, 1);
  });

  test("two phones that disagree both keep the later change, whichever syncs first", async () => {
    for (const laterFirst of [true, false]) {
      const service = testSyncService();
      const a = await phone(service);
      const b = await phone(service);
      const id = listen(a, 5_000);
      await a.sync();
      await b.sync();
      const at = a.now();
      removePlays(a.db, [id], at);
      const onB = playAt(b.db, 5_000);
      removePlays(b.db, [onB], at + 1_000);
      restorePlays(b.db, [onB], at + 2_000);
      const order = laterFirst ? [b, a, b] : [a, b, a];
      for (const each of order) await each.sync();
      for (const { db } of [a, b]) assert.deepEqual(historyTimes(db), [5_000], String(laterFirst));
    }
  });

  test("changes made at one time settle alike on both phones and the account", async () => {
    for (const order of ["ab", "ba"]) {
      const service = testSyncService();
      const a = await phone(service);
      const b = await phone(service);
      const id = listen(a, 5_000);
      await a.sync();
      await b.sync();
      const at = a.now();
      removePlays(a.db, [id], at + 1);
      const onB = playAt(b.db, 5_000);
      removePlays(b.db, [onB], at);
      restorePlays(b.db, [onB], at + 1);
      for (const each of order === "ab" ? [a, b, a] : [b, a, b]) await each.sync();
      const kept = service.rows().playRemovals[0];
      const history = kept?.deleted === true ? [5_000] : [];
      for (const { db } of [a, b]) assert.deepEqual(historyTimes(db), history, order);
    }
  });

  test("a removal on a phone whose clock runs behind still wins over the Undo it had pulled", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service);
    const id = listen(a, 5_000);
    await a.sync();
    removePlays(a.db, [id], a.now());
    restorePlays(a.db, [id], a.now());
    await a.sync();
    // b never had the removal, only its Undo.
    await b.sync();
    assert.deepEqual(historyTimes(b.db), [5_000]);
    removePlays(b.db, [playAt(b.db, 5_000)], 1);
    await b.sync();
    await a.sync();
    for (const { db } of [a, b]) assert.deepEqual(historyTimes(db), []);
  });

  test("a service from before them gets everything else, and the removals once it takes them", async () => {
    const service = testSyncService();
    service.unknownTables = ["playRemovals"];
    const a = await phone(service);
    const b = await phone(service);
    const id = listen(a, 5_000);
    await a.sync();
    await b.sync();
    removePlays(a.db, [id], a.now());
    setFavorites(a.db, [a.track("Lucky")], true, a.now());
    const synced = await a.sync();
    assert.equal(synced.pushed, 1);
    assert.deepEqual(
      removalsKept(a.db).map((row) => row.pushed),
      [false],
    );
    assert.deepEqual(historyTimes(a.db), []);
    await b.sync();
    assert.deepEqual(favoriteTitles(b.db), ["Lucky"]);
    assert.deepEqual(historyTimes(b.db), [5_000]);

    service.unknownTables = [];
    assert.equal((await a.sync()).pushed, 1);
    assert.equal((await b.sync()).pulled.playRemovals, true);
    assert.deepEqual(historyTimes(b.db), []);
    assert.deepEqual(
      removalsKept(a.db).map((row) => row.pushed),
      [true],
    );
  });

  test("signing out keeps the removals, and signing in again, to this account or another, sends them", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const id = listen(a, 5_000);
    listen(a, 6_000);
    removePlays(a.db, [id], a.now());
    await a.sync();
    a.signOut();
    assert.deepEqual(historyTimes(a.db), [6_000]);

    const other = testSyncService();
    await a.sync({ to: other, account: "bruno@example.com" });
    assert.deepEqual(other.rows().playRemovals, service.rows().playRemovals);
    // A new phone's first sync gets both plays and shows one.
    const fresh = await phone(other, []);
    await fresh.sync();
    assert.deepEqual([other.rows().plays.length, historyTimes(fresh.db)], [2, [6_000]]);
  });

  test("the update that brings removed plays pulls the account from the start once", async () => {
    const db = await openTestDatabase({ through: "0097_deleted_genre_copies" });
    db.update(schema.syncState).set({ account: "ana@example.com", cursor: "90" }).run();
    await migrateTestDatabase(db);
    assert.equal(selectSyncCursor(db), null);
    assert.equal(selectJoinedAccount(db), "ana@example.com");
  });
});

describe("a sync does work only for what changed (#2734)", () => {
  /** Whether the song list needs no going over, though a scan asks. */
  const songListSettled = (db: TestDatabase): boolean =>
    songListDue(db, { asked: true, release: "" }) === null;

  /** Everything going over the song list may write, as it stands. */
  const dump = (db: TestDatabase): string =>
    JSON.stringify(
      ["tracks", "account_songs", "song_files", "song_stars", "playlist_items", "dislikes"].map(
        (table) => db.all(sql.raw(`SELECT * FROM ${table} ORDER BY 1`)),
      ),
    );

  /** Goes over the song list whether it's settled or not, and says whether that changed anything. */
  const goingOverChanges = (db: TestDatabase, now: number): boolean => {
    const before = dump(db);
    finishSteps(claimAccountSongsSteps(db, creditSplits(), now));
    planSongs(db, now);
    syncMissingSongs(db, creditSplits(), now);
    return dump(db) !== before;
  };

  /** Rows a sync of [each] after a scan steps through. */
  const rowsOfSync = async (each: Phone, options: Parameters<Phone["sync"]>[0] = {}) => {
    const counter = countStatements(each.db);
    await each.sync({ songsChanged: true, ...options }).finally(counter.stop);
    return counter.counted().rows;
  };

  /** What an empty sync after a scan runs. */
  const costOfSync = async (each: Phone) => {
    const counter = countStatements(each.db);
    const { pushed } = await each.sync({ songsChanged: true }).finally(counter.stop);
    return { ...counter.counted(), pushed };
  };

  test("a song playing, or a row that can't go up, costs a sync nothing, and the play goes up once it ends", async () => {
    const service = testSyncService();
    const a = await phone(service);
    // A file's first play gives it its song here, which the app's start does: a song changed.
    linkSongs(a.db);
    for (const title of ["Lucky", "Airbag"])
      endPlay(a.db, recordPlay(a.db, played(a.track(title), 1_000)), played(a.track(title), 1_000));
    await settled(a);
    await a.sync({ songsChanged: true });
    const quiet = await costOfSync(a);
    assert.ok(quiet.statements < 40, `${quiet.statements} statements`);

    const lucky = played(a.track("Lucky"), 5_000);
    const playing = recordPlay(a.db, lucky);
    // As `recordPlay` leaves it: one row waiting, still going on.
    assert.deepEqual(a.db.all(sql`SELECT ongoing, pushed FROM play_events WHERE id = ${playing}`), [
      { ongoing: 1, pushed: 0 },
    ]);
    assert.deepEqual(await costOfSync(a), quiet, "a song playing");

    for (const key of RETIRED_PREFERENCES) a.setPreference(key, "1");
    assert.deepEqual(await costOfSync(a), quiet, "retired stamps");

    a.db.run(sql`INSERT INTO play_events (track_id, started_at, listened_ms, end_reason, counted,
      source, sync_id) VALUES (${a.track("Airbag")}, 1, 1, 'skipped', 0, 'phone', 'unkeyed')`);
    a.db.run(sql`UPDATE play_events SET recording_key = NULL WHERE sync_id = 'unkeyed'`);
    setDislikes(a.db, [disliked(987_654, "Gone")], a.now());
    assert.equal(a.db.all(sql`SELECT 1 FROM dislikes WHERE NOT pushed`).length, 1);
    assert.deepEqual(await costOfSync(a), quiet, "a play and a dislike no song names");

    endPlay(a.db, playing, lucky);
    assert.equal((await costOfSync(a)).pushed, 1);
    assert.deepEqual(
      service.rows().plays.map((play) => play.startedAt),
      [1_000, 1_000, 5_000],
    );
  });

  test("the release date lookup's notes leave nothing for a sync, and a date it finds goes to the other phone (#2735)", async () => {
    const service = testSyncService();
    const a = await phone(service);
    const b = await phone(service, []);
    createPlaylist(
      a.db,
      "Drive",
      [{ source: "stream", song: streamedSong("drive-video", EXIT_MUSIC).song }],
      a.now(),
    );
    await settled(a, b);
    await a.sync({ songsChanged: true });
    const quiet = await costOfSync(a);
    assert.equal(quiet.pushed, 0);

    const videos = selectUnkeyedReleaseVideos(a.db, "");
    assert.equal(videos.length, 1);
    keepReleaseVideos(
      a.db,
      videos.map(({ video, entry }) => ({ video, entry, key: "exit", typedKey: "exit" })),
    );
    saveReleaseAnswer(a.db, "exit", {
      date: null,
      source: "failed",
      retryAt: 1,
      version: 3,
      failures: 2,
    });
    assert.deepEqual(await costOfSync(a), quiet);

    const dateOf = (each: Phone) =>
      each.db
        .select({ date: schema.tracks.releaseDate })
        .from(schema.tracks)
        .where(eq(schema.tracks.title, "Lucky"))
        .all();
    assert.deepEqual(dateOf(b), [{ date: null }]);
    saveReleaseDate(a.db, a.track("Lucky"), "1997-05-21");
    assert.equal((await costOfSync(a)).pushed, 1);
    await b.sync();
    assert.deepEqual(dateOf(b), [{ date: "1997-05-21" }]);
    assert.equal((await costOfSync(a)).pushed, 0);
  });

  test("a page whose plays leave while it waits builds the credit splitter once", async () => {
    const service = testSyncService();
    const a = await phone(service);
    for (const n of [1, 2, 3]) {
      const play = { ...played(1, n * 1_000), trackId: `yt:video-${n}` };
      const { song } = streamedSong(`video-${n}`, EXIT_MUSIC);
      endPlay(a.db, recordPlay(a.db, play, false, { ...song, albumId: null }), play);
    }
    await a.sync();
    const page = readPullPage(JSON.stringify(service.pullTables(0)));
    assert.ok(page !== null && page.plays.length === 3);
    const steps = applyPulledPageSteps(a.db, page, a.now(), () => {});
    steps.next();
    a.db.run(sql`DELETE FROM play_events`);
    const { queries } = traceQueries(a.db, () => finishSteps(steps));
    assert.equal(a.db.all(sql`SELECT 1 FROM play_events`).length, 3);
    assert.equal(
      queries.filter((query) => query.sql.startsWith('select "name" from "artists"')).length,
      1,
    );
  });

  test("what the songs are read from raises the revision, and what they aren't doesn't", async () => {
    const service = testSyncService();
    const a = await phone(service, [...OK_COMPUTER, { ...EXIT_MUSIC, genre: "Rock" } as Song]);
    await settled(a);
    const { db } = a;
    const id = a.track("Lucky");
    db.run(sql`INSERT INTO genres (id, key, name, sort) VALUES (900, 'k', 'K', 'k')`);
    db.run(sql`UPDATE tracks SET genre_id = 900 WHERE id = ${id}`);
    const revision = () =>
      db.get<{ revision: number }>(sql`SELECT revision FROM song_list_state`)!.revision;
    const raises = (statement: string): boolean => {
      const before = revision();
      db.run(sql.raw(statement));
      return revision() > before;
    };
    const song = songOfTrack(db, id) ?? -1;
    for (const statement of [
      `UPDATE tracks SET title = 'Lucky (Live)' WHERE id = ${id}`,
      `UPDATE tracks SET artist_credit = 'On a Friday' WHERE id = ${id}`,
      `UPDATE tracks SET disc_number = 2 WHERE id = ${id}`,
      `UPDATE tracks SET track_number = 9 WHERE id = ${id}`,
      `UPDATE tracks SET duration_ms = 5 WHERE id = ${id}`,
      `UPDATE tracks SET release_date = '1997-05-21' WHERE id = ${id}`,
      `UPDATE tracks SET year = 1801 WHERE id = ${id}`,
      `UPDATE tracks SET video_id = 'v' WHERE id = ${id}`,
      `UPDATE tracks SET added_at = 7 WHERE id = ${id}`,
      `UPDATE tracks SET size_bytes = 0 WHERE id = ${id}`,
      `UPDATE tracks SET recording_key = 'other' WHERE id = ${id}`,
      `UPDATE tracks SET path = CASE WHEN path IS NULL THEN '/a' END WHERE id = ${id}`,
      `UPDATE genres SET name = 'Rock' WHERE id = 900`,
      `UPDATE tracks SET genre_id = NULL WHERE id = ${id}`,
      `UPDATE albums SET title = 'OK' WHERE title = 'OK Computer'`,
      `UPDATE albums SET album_artist_credit = 'R'`,
      `UPDATE account_songs SET deleted = 1`,
      `UPDATE account_songs SET song = NULL`,
      `UPDATE account_songs SET local = NULL`,
      `INSERT INTO song_aliases (alias, song_id) VALUES ('v:new', ${song})`,
      `DELETE FROM song_aliases WHERE alias = 'v:new'`,
      `DELETE FROM song_files WHERE track_id = ${id}`,
      `INSERT INTO song_files (track_id, song_id) VALUES (${id}, ${song})`,
      `DELETE FROM account_songs`,
    ])
      assert.equal(raises(statement), true, statement);
    for (const statement of [
      `UPDATE tracks SET title = title, year = year WHERE id = ${id}`,
      `UPDATE tracks SET modified_at = 99, title_sort = 'z' WHERE id = ${id}`,
      `UPDATE albums SET compilation = 1, title = title`,
      `UPDATE playlist_items SET pushed = 0`,
      `INSERT INTO song_aliases (alias, song_id) VALUES ('v:stream', 12345)`,
    ])
      assert.equal(raises(statement), false, statement);
  });

  test("a sync with nothing to send or bring reads no song, on the phone with the files and on the one without", async () => {
    const service = testSyncService();
    const songs = Array.from({ length: 60 }, (_, n) => ({ ...EXIT_MUSIC, title: `Song ${n}` }));
    const a = await phone(service, songs);
    const b = await phone(service, []);
    await settled(a, b);
    for (const each of [a, b]) {
      await each.sync({ songsChanged: true });
      assert.ok((await rowsOfSync(each)) < 30);
      assert.equal(goingOverChanges(each.db, each.now()), false);
    }
    // An update may find what the last version's rules didn't.
    assert.ok((await rowsOfSync(a, { release: "2.24.0" })) > 200);
    assert.ok((await rowsOfSync(a, { release: "2.24.0" })) < 30);
  });

  test("a song list gone over before the push failed isn't gone over again", async () => {
    const service = testSyncService();
    const songs = Array.from({ length: 60 }, (_, n) => ({ ...EXIT_MUSIC, title: `Song ${n}` }));
    const a = await phone(service, songs);
    await settled(a);
    await a.sync({ songsChanged: true });
    a.retag(songs[0] as Song, { trackNumber: 9 });
    await a.sync({ songsChanged: true });
    setFavorites(a.db, [a.track("Song 1")], true, a.now());
    const noPush: SyncTransport = {
      request: async (method, path, body) => {
        if (method === "POST") throw new Error("no answer");
        return service.request(method, path, body);
      },
    };
    await assert.rejects(a.sync({ songsChanged: true, to: noPush }), /no answer/u);
    assert.ok((await rowsOfSync(a)) < 60);
    assert.equal(service.rows().favorites.length, 1);
  });

  test("songs a sync pulled before it was cut short come in with the next, whatever asks for it", async () => {
    const service = testSyncService({ pageSize: 3 });
    const a = await phone(service, []);
    const b = await phone(service, []);
    await settled(a, b);
    a.addFile(OK_COMPUTER[0] as Song);
    a.addFile(OK_COMPUTER[1] as Song);
    a.addFile(OK_COMPUTER[2] as Song);
    // The page after the songs' brings none, so it doesn't ask for them itself.
    createPlaylist(a.db, "Drive", [{ source: "library", trackId: a.track("Lucky") }], a.now());
    await a.sync({ songsChanged: true });
    let pulls = 0;
    const secondPageFails: SyncTransport = {
      request: async (method, path, body) => {
        if (++pulls === 2) throw new Error("no answer");
        return service.request(method, path, body);
      },
    };
    await assert.rejects(b.sync({ to: secondPageFails }), /no answer/u);
    await b.sync();
    assert.deepEqual(
      files(b.db)
        .map(([title]) => title)
        .toSorted(),
      ["Airbag", "Lucky", "Paranoid Android"],
    );
  });

  test("a sync cut short at any step or request, then the next, ends where an uncut one does", async () => {
    /** Phone A removes a song that B retags, stars and lists; both add one. [cut] stops B's sync. */
    const scenario = async (cut: { readonly turn?: number; readonly request?: number }) => {
      const service = testSyncService({ pageSize: 3 });
      const a = await phone(service, OK_COMPUTER);
      const b = await phone(service, OK_COMPUTER);
      await settled(a, b);
      createPlaylist(b.db, "Drive", [{ source: "library", trackId: b.track("Lucky") }], b.now());
      setFavorites(b.db, [b.track("Lucky")], true, b.now());
      b.retag(OK_COMPUTER[2] as Song, { trackNumber: 12 });
      b.addFile({ ...EXIT_MUSIC });
      a.remove("Airbag");
      a.addFile({ ...EXIT_MUSIC, title: "Karma Police", trackNumber: 6 });
      await a.sync({ songsChanged: true });
      let turns = 0;
      let requests = 0;
      let fired = false;
      const stop = () => {
        fired = true;
        throw new Error("cut");
      };
      await b
        .sync({
          songsChanged: true,
          turn: async () => void (++turns === cut.turn && stop()),
          to: {
            request: async (method, path, body) => {
              // Cut after the service took it: its answer never arrives.
              const answer = await service.request(method, path, body);
              if (++requests === cut.request) stop();
              return answer;
            },
          },
        })
        .catch((error: unknown) => assert.match(String(error), /cut/u));
      await settled(b, a);
      const end = [a, b].map(({ db }) => ({
        files: files(db).toSorted(),
        entries: entries(db),
        favorites: favoriteTitles(db),
        pending: db.all(sql`SELECT count(*) AS n FROM sync_pending`),
      }));
      return { fired, end: { end, songs: liveSongs(service), rows: service.rows().songs.length } };
    };
    const { end } = await scenario({});
    for (const kind of ["turn", "request"] as const) {
      let at = 1;
      for (; ; at++) {
        const cut = await scenario({ [kind]: at });
        assert.deepEqual(cut.end, end, `${kind} ${at}`);
        if (!cut.fired) break;
      }
      assert.ok(at > 3, `${kind}s were cut`);
    }
  });

  test("signing in to another account, or to the same one again, gets and gives every song", async () => {
    const ana = testSyncService();
    const a = await phone(ana);
    await settled(a);
    const b = await phone(ana, []);
    await settled(b);
    assert.equal(files(b.db).length, 3);
    await b.sync({ songsChanged: true });
    assert.ok(songListSettled(b.db));
    b.signOut();
    assert.equal(files(b.db).length, 0);
    await b.sync();
    assert.equal(files(b.db).length, 3, "the same account's songs come back");
    const bea = testSyncService();
    await a.sync({ to: bea, account: "bea@example.com" });
    assert.equal(liveSongs(bea).length, 3, "the other account gets the phone's");
    b.signOut();
    await b.sync({ to: bea, account: "bea@example.com" });
    assert.equal(files(b.db).length, 3);
  });

  test("whatever two phones do, a song list held as settled has nothing to go over", async () => {
    let checked = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let state = seed * 7919;
      const pick = (below: number): number => {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
        return (state >>> 8) % below;
      };
      const service = testSyncService({ pageSize: 5 });
      const songs: Song[] = [...OK_COMPUTER, { ...EXIT_MUSIC, videoId: "exit-video" }];
      const phones = [await phone(service, songs), await phone(service, songs.slice(0, 2))];
      await settled(...phones);
      const did: string[] = [];
      for (let step = 0; step < 30; step++) {
        const at = pick(2);
        const on = phones[at] as Phone;
        const song = songs[pick(songs.length)] as Song;
        const what = pick(9);
        did.push(`${at}:${what}:${song.title}`);
        const here = files(on.db).some(([title]) => title === song.title);
        if (what === 0) on.addFile(song);
        else if (what === 1) on.retag(song, { trackNumber: 1 + pick(12) });
        else if (what === 2) on.loseFiles([song.title]);
        else if (what === 3 && here)
          removeSongs(
            on.db,
            creditSplits(),
            on.db
              .select({ id: schema.tracks.id })
              .from(schema.tracks)
              .where(eq(schema.tracks.title, song.title))
              .all()
              .map((row) => row.id),
            on.now(),
          );
        else if (what === 4) await on.sync();
        else await on.sync({ songsChanged: true });
        for (const each of phones) {
          if (!songListSettled(each.db)) continue;
          checked += 1;
          assert.equal(
            goingOverChanges(each.db, each.now()),
            false,
            `seed ${seed}: ${did.join(" ")}`,
          );
        }
      }
    }
    assert.ok(checked > 100, `${checked} settled song lists`);
  });
});
