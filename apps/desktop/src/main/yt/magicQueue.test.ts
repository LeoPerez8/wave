import assert from "node:assert/strict";
import { test } from "node:test";
import {
  artistGraph,
  completeMagicRadioBatch,
  EMPTY_QUEUE,
  parseMagicSession,
  reduceQueue,
  ytTrackId,
  type ArtistGraph,
  type MixSliders,
  type QueueCommand,
  type QueueState,
  type SleepTimer,
  type SongSearchKey,
  type StreamGenres,
  type YtAlbumSong,
} from "@wave/core";
import { createMagicQueue, type MagicQueueInput, type MagicQueueSong } from "./magicQueue.ts";
import { queueCaptureReport, type QueueCapture } from "@wave/client";
import type { YtRadioRead } from "./ytPages.ts";

const librarySong = (id: number, title: string): MagicQueueSong => ({
  id,
  title,
  artist: "Daft Punk",
  artistIds: [1],
  durationMs: 240_000,
  genre: "Electronic",
});

const getLucky = { ...librarySong(1, "Get Lucky"), videoId: "5NV6Rdv1a3I" };

/** A radio song of its own artist, so no artist fills a batch alone. */
const radioSong = (n: number): YtAlbumSong => ({
  videoId: `radio${String(n).padStart(6, "0")}`,
  title: `Radio Song ${n}`,
  artists: [`Radio Artist ${n}`],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

/** A radio of [size] songs a page, with more after each page. */
const radioPage = (page: number, size = 12): YtRadioRead => ({
  status: "ok",
  songs: Array.from({ length: size }, (_, n) => radioSong(page * size + n)),
  continuation: `more-${page + 1}`,
});

/** The Magic Queue over Core's queue, a Library and YT Music pages as given. */
const setup = ({
  library = [getLucky, librarySong(2, "Instant Crush")],
  songRadio = async (): Promise<YtRadioRead> => radioPage(0),
  findSong = async (): Promise<string | null> => null,
  online = true,
  continuation = (): MagicQueueInput | null => null,
  sliders,
  graph,
  streamGenres,
  captures,
  rejectAppend,
  warmDuringAppend,
}: {
  readonly streamGenres?: ReadonlyMap<string, StreamGenres>;
  readonly sliders?: MixSliders;
  readonly graph?: ArtistGraph;
  readonly library?: readonly MagicQueueSong[];
  readonly songRadio?: (videoId: string) => Promise<YtRadioRead>;
  readonly findSong?: (song: SongSearchKey) => Promise<string | null>;
  readonly online?: boolean;
  readonly continuation?: () => MagicQueueInput | null;
  readonly captures?: QueueCapture[];
  readonly warmDuringAppend?: boolean;
  readonly rejectAppend?: boolean;
} = {}) => {
  let state: QueueState = EMPTY_QUEUE;
  const asked: string[] = [];
  const requested: string[] = [];
  const world = {
    online,
    songRadio,
    playing: true,
    sleepTimer: null as SleepTimer | null,
    continueQueue: true,
  };
  let warm = false;
  const magic = createMagicQueue({
    cachedFeatureOf: () => (warm ? { energy: 0.8, acousticness: 0.2, valence: 0.5 } : undefined),
    sound: (songs, ids) => requested.push(...ids.map(String), ...songs.map((s) => s.videoId)),
    queue: () => state,
    dispatch: async (command: QueueCommand) => {
      if (warmDuringAppend && command.type === "append") warm = true;
      if (rejectAppend && command.type === "append") throw new Error("Queue replaced");
      state = reduceQueue(state, command, () => 0).state;
    },
    library: () => ({ songs: library, artists: [{ id: 1, name: "Daft Punk" }] }),
    pages: {
      songRadio: (videoId) => {
        asked.push(`songRadio ${videoId}`);
        return world.songRadio(videoId);
      },
      radioMore: async (continuation) => {
        asked.push(`radioMore ${continuation}`);
        return radioPage(Number(continuation.slice("more-".length)));
      },
      artistRadio: async () => radioPage(50),
      findSong: (song) => {
        asked.push(`findSong ${song.title}`);
        return findSong(song);
      },
      findArtist: async () => ({ status: "ok", browseId: null }),
    },
    ...(sliders === undefined ? {} : { sliders: () => sliders }),
    ...(graph === undefined ? {} : { graph: () => graph }),
    ...(streamGenres === undefined
      ? {}
      : {
          streamGenres: (videoIds: readonly string[]) =>
            new Map(
              videoIds.flatMap((id) =>
                streamGenres.has(id) ? [[id, streamGenres.get(id)!] as const] : [],
              ),
            ),
        }),
    ytMusic: () => true,
    online: () => world.online,
    continueQueue: () => world.continueQueue,
    playing: () => world.playing,
    sleepTimer: () => world.sleepTimer,
    ahead: () => null,
    continuation,
    load: () => null,
    save: () => {},
    ...(captures === undefined
      ? {}
      : { capture: (capture: QueueCapture) => captures.push(capture) }),
    random: () => 0,
    now: () => 1_000,
  });
  const play = async (command: QueueCommand) => {
    state = reduceQueue(state, command, () => 0).state;
    magic.queueChanged();
    await magic.settled();
  };
  /** Jumps to the queue's last song, as Next does at its end. */
  const toLast = () => play({ type: "jumpTo", key: state.entries.at(-1)!.key });
  return { magic, asked, world, play, toLast, requested, queue: () => state };
};

test("the seed and entire unpublished radio page request background profiles", async () => {
  const { magic, requested } = setup();
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  assert.deepEqual(requested.slice(0, 13), ["1", ...radioPage(0).songs.map((s) => s.videoId)]);
});

test("opted-in capture freezes first play and a real first batch for local replay", async () => {
  const captures: QueueCapture[] = [];
  const { magic, queue } = setup({ captures });
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  assert.deepEqual(
    captures.map((row) => row.phase),
    ["firstPlay", "start"],
  );
  const batch = captures[1]!;
  assert.equal(batch.sessionId, queue().context?.id);
  assert.equal(batch.candidates.length, 9);
  assert.deepEqual(
    batch.accepted,
    queue()
      .entries.slice(1)
      .map((entry) => entry.trackId),
  );
  assert.equal(batch.tailComplete, true);
  assert.equal(batch.playableTail, "1");
  assert.deepEqual(batch.tailArtists, ["daft punk"]);
  assert.equal(batch.settings["shuffle"], false);
  const session = parseMagicSession(batch.session);
  assert.ok(session);
  const replay = completeMagicRadioBatch(
    session,
    batch.candidates
      .filter((candidate) => candidate.pool === "seed")
      .map(
        (candidate) => candidate.snapshot as Parameters<typeof completeMagicRadioBatch>[1][number],
      ),
    batch.candidates
      .filter((candidate) => candidate.pool === "liked")
      .map(
        (candidate) => candidate.snapshot as Parameters<typeof completeMagicRadioBatch>[2][number],
      ),
  );
  assert.deepEqual(replay.trackIds, batch.accepted);
});

test("captured first batch and append count the seed's transition and the seam once, replayed by Core", async () => {
  const captures: QueueCapture[] = [];
  const { magic, toLast } = setup({ captures });
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  await toLast();
  assert.deepEqual(
    captures
      .filter((row) => row.phase !== "progress")
      .map((row) => [row.phase, row.platform, row.kind]),
    [
      ["firstPlay", "desktop", "ordinary"],
      ["start", "desktop", "ordinary"],
      ["append", "desktop", "ordinary"],
    ],
  );
  const append = captures.find((row) => row.phase === "append")!;
  assert.equal(append.playableTail, captures[1]!.accepted.at(-1));
  assert.equal(queueCaptureReport(captures).cohorts.ordinary.edges.played, 0);
  const report = queueCaptureReport(captures);
  const { ordinary } = report.cohorts;
  assert.equal(ordinary.reproduced, 2);
  assert.equal(ordinary.mismatched, 0);
  assert.equal(ordinary.edges.first, 1);
  assert.equal(ordinary.edges.seam, 1);
  assert.equal(ordinary.edges.total, captures[1]!.accepted.length + append.accepted.length);
  assert.equal(report.sessions[0]!.edges[0], `1>${captures[1]!.accepted[0]}`);
  // No DJ cache was resident: every edge is reported missing, none dropped.
  assert.equal(ordinary.edges.missing, ordinary.edges.total);
  assert.equal(ordinary.sessionsWithoutChange, 1);
});

test("another file for a sampled video cannot enter evaluation", async () => {
  const { magic } = setup({ captures: [], library: [getLucky, { ...getLucky, id: 2 }] });
  assert.equal(await magic.startSampled("evaluation", new Set(["1"])), null);
  assert.equal(
    await magic.startSampled("evaluation", new Set(["video:" + getLucky.videoId])),
    null,
  );
});

test("a sampled session starts from a random Library song not sampled before, tagged by cohort", async () => {
  const captures: QueueCapture[] = [];
  const { magic, queue } = setup({ captures });
  const seed = await magic.startSampled("evaluation", new Set(["1"]));
  await magic.settled();
  assert.equal(seed, "2");
  assert.equal(queue().entries[0]?.trackId, "2");
  assert.ok(captures.length >= 2);
  for (const row of captures) {
    assert.equal(row.kind, "sampled-library-seed");
    assert.equal(row.cohort, "evaluation");
  }
  assert.equal(await magic.startSampled("evaluation", new Set(["1", "2"])), null);
  captures.length = 0;
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  assert.ok(captures.every((row) => row.kind === "ordinary" && row.cohort === undefined));
});

test("a Magic Queue from a Library song plays it, with nine recommendations after it", async () => {
  const { magic, queue } = setup();
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  const state = queue();
  assert.equal(state.context?.kind, "magic");
  assert.equal(state.entries[0]?.trackId, "1");
  assert.equal(state.index, 0);
  assert.equal(state.entries.length, 1 + 9);
  assert.deepEqual(magic.view(), { title: "Get Lucky", status: "idle" });
});

test("at its last recommendation, ten more join: the queue goes past its first batch", async () => {
  const { magic, queue, toLast, asked } = setup();
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  await toLast();
  assert.equal(queue().entries.length, 1 + 9 + 10);
  await toLast();
  assert.equal(queue().entries.length, 1 + 9 + 10 + 10);
  // Its radio was read on past the first page.
  assert.ok(asked.includes("radioMore more-1"), asked.join(", "));
  const ids = queue().entries.map((entry) => entry.trackId);
  assert.equal(new Set(ids).size, ids.length, "no song comes twice");
});

test("offline with nothing to add, it says so; Try Again picks once back online", async () => {
  const { magic, queue, world } = setup({
    library: [getLucky],
    online: false,
    songRadio: async () => ({ status: "offline", songs: [], continuation: null }),
  });
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  assert.equal(queue().entries.length, 1);
  assert.equal(magic.view().status, "offline");
  world.online = true;
  world.songRadio = async () => radioPage(0);
  magic.retry();
  await magic.settled();
  assert.equal(queue().entries.length, 1 + 9);
  assert.equal(magic.view().status, "idle");
});

test("a faithful queue weighs a stream by its own genre, and never leaves it out for a hint", async () => {
  const radio = radioPage(0).songs.map((song) => song.videoId);
  const own = radio.filter((_, at) => at % 2 === 0);
  const hinted = radio[1]!;
  const { magic, queue } = setup({
    streamGenres: new Map<string, StreamGenres>([
      ...own.map((id) => [id, { genres: ["Metal"] }] as const),
      [hinted, { genreHints: ["Metal"] }],
    ]),
  });
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
    faithful: true,
  });
  await magic.settled();
  const queued = new Set(queue().entries.map((entry) => entry.trackId));
  assert.ok(queued.has(ytTrackId(hinted)), "a hint alone never leaves a song out");
  assert.deepEqual(
    own.filter((id) => queued.has(ytTrackId(id))),
    [],
    "a stream's own genre far from the seed's leaves it out",
  );
});

test("files of another genre join up to Balanced only when the radio is short of songs that fit", async () => {
  const metal = Array.from({ length: 10 }, (_, n) => ({
    ...librarySong(10 + n, `Heavy ${n}`),
    genre: "Metal",
  }));
  const files = async (faithfulness: MixSliders["faithfulness"], radioSongs: number) => {
    const { magic, queue } = setup({
      library: [getLucky, ...metal],
      sliders: { faithfulness, popularity: 3 },
      songRadio: async () => ({ ...radioPage(0, radioSongs), continuation: null }) as YtRadioRead,
    });
    await magic.start({
      seed: { kind: "track", id: "1", title: "Get Lucky" },
      songs: [getLucky],
      streamed: [],
    });
    await magic.settled();
    const batch = queue().entries.slice(1);
    assert.equal(batch.length, 9);
    return batch.flatMap((entry, at) => (entry.trackId.startsWith("yt:") ? [] : [at]));
  };
  for (const step of [1, 2, 3] as const) {
    assert.deepEqual(await files(step, 12), [], `step ${step}`);
    assert.deepEqual(await files(step, 6), [6, 7, 8], `step ${step}, short radio`);
  }
  assert.ok((await files(4, 12)).length > 0);
});

test("a YT Music song starts a Magic Queue of its own radio", async () => {
  const { magic, queue, asked } = setup();
  const song = radioSong(900);
  await magic.startStreamed(song);
  await magic.settled();
  assert.equal(queue().entries[0]?.trackId, ytTrackId(song.videoId));
  assert.equal(queue().entries.length, 1 + 9);
  assert.equal(asked[0], `songRadio ${song.videoId}`);
});

test("an official video (OMV) seed with an empty radio falls back to the searched song's radio", async () => {
  const { magic, queue, asked } = setup({
    // The OMV id's own radio comes back with just the seed; the searched recording's fills.
    songRadio: async (videoId) =>
      videoId === "omv1" ? { status: "ok", songs: [], continuation: null } : radioPage(0),
    findSong: async () => "atv1",
  });
  const omv = { ...radioSong(900), videoId: "omv1", title: "Stressed Out" };
  await magic.startStreamed(omv);
  await magic.settled();
  assert.equal(queue().entries[0]?.trackId, ytTrackId("omv1"));
  assert.equal(queue().entries.length, 1 + 9);
  assert.deepEqual(
    asked,
    ["songRadio omv1", "findSong Stressed Out", "songRadio atv1"],
    asked.join(", "),
  );
});

test("a queue at its last song goes on only once that song plays, as on the phone", async () => {
  const { magic, queue, play, world } = setup({
    continuation: () => ({
      seed: { kind: "album", id: "7", title: "Random Access Memories" },
      songs: [getLucky],
      streamed: [],
    }),
  });
  world.playing = false;
  await play({ type: "addToQueue", trackIds: ["1"] });
  assert.equal(queue().entries.length, 1);
  world.playing = true;
  magic.queueChanged();
  await magic.settled();
  assert.equal(queue().context?.kind, "magic");
  assert.equal(queue().entries.length, 1 + 10);
});

test("an album's queue at its last song goes on as a Magic Queue of the album", async () => {
  const album = [getLucky, librarySong(2, "Instant Crush")];
  const { queue, play, toLast } = setup({
    continuation: () => ({
      seed: { kind: "album", id: "7", title: "Random Access Memories" },
      songs: album,
      streamed: [],
    }),
  });
  await play({ type: "play", trackIds: ["1", "2"], context: { kind: "album", id: "7" } });
  assert.equal(queue().entries.length, 2);
  await toLast();
  const state = queue();
  assert.equal(state.context?.kind, "magic");
  assert.deepEqual(
    state.entries.slice(0, 2).map((entry) => entry.trackId),
    ["1", "2"],
  );
  assert.equal(state.index, 1);
  assert.equal(state.entries.length, 2 + 10);
});

test("with Continue with Magic Queue off a queue stops at its last song, and goes on once it is on", async () => {
  const { magic, queue, toLast, play, world, asked } = setup({
    continuation: () => ({
      seed: { kind: "album", id: "7", title: "Random Access Memories" },
      songs: [getLucky, librarySong(2, "Instant Crush")],
      streamed: [],
    }),
  });
  world.continueQueue = false;
  await play({ type: "play", trackIds: ["1", "2"], context: { kind: "album", id: "7" } });
  await toLast();
  assert.equal(queue().context?.kind, "album");
  assert.equal(queue().entries.length, 2);
  assert.deepEqual(asked, [], "nothing is read for a queue that stops");

  // Settings › Playback turns it on: the queue at its last song goes on.
  world.continueQueue = true;
  magic.queueChanged();
  await magic.settled();
  assert.equal(queue().context?.kind, "magic");
  assert.equal(queue().entries.length, 2 + 10);
});

test("with the sleep timer at End of Queue no batch joins and no queue goes on, until it is off", async () => {
  const { magic, queue, play, toLast, world, asked } = setup({
    continuation: () => ({
      seed: { kind: "album", id: "7", title: "Random Access Memories" },
      songs: [getLucky],
      streamed: [],
    }),
  });
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  assert.equal(queue().entries.length, 1 + 9);

  world.sleepTimer = { type: "endOfQueue" };
  const read = asked.length;
  await toLast();
  assert.equal(queue().entries.length, 1 + 9, "the queue plays out");
  assert.equal(asked.length, read, "and no radio is read for it");
  assert.deepEqual(magic.view(), { title: "Get Lucky", status: "idle" });

  // The timer turned off: playback tells the Magic Queue, and the batch joins.
  world.sleepTimer = null;
  magic.queueChanged();
  await magic.settled();
  assert.equal(queue().entries.length, 1 + 9 + 10);

  // An ordinary queue at its last song doesn't go on either.
  world.sleepTimer = { type: "endOfQueue" };
  await play({ type: "play", trackIds: ["2"], context: { kind: "album", id: "7" } });
  assert.equal(queue().context?.kind, "album");
  assert.equal(queue().entries.length, 1);
  world.sleepTimer = null;
  magic.queueChanged();
  await magic.settled();
  assert.equal(queue().context?.kind, "magic");
});

test("Discover's Artist variety keeps a batch near the seed's artists by the artist graph (#1753)", async () => {
  // Get Lucky's radio: Daft Punk's own songs, its neighbour Justice's, and strangers', in turn.
  const by = ["Stranger", "Justice", "Daft Punk"];
  const songs = Array.from({ length: 12 }, (_, n) => ({
    ...radioSong(1000 + n),
    artists: [by[n % 3] === "Stranger" ? `Stranger ${n}` : by[n % 3]!],
  }));
  const artistOf = new Map(songs.map((song) => [ytTrackId(song.videoId), song.artists[0]!]));
  const graph = artistGraph({
    catalog: [],
    pages: [
      { name: "Daft Punk", similar: [{ name: "Justice", browseId: "UCjustice", audience: null }] },
    ],
    plays: [],
  });
  const batch = async (faithfulness: 1 | 5) => {
    const { magic, queue } = setup({
      songRadio: async () => ({ status: "ok", songs, continuation: null }),
      sliders: { faithfulness, popularity: 3 },
      graph,
    });
    await magic.start({
      seed: { kind: "track", id: "1", title: "Get Lucky" },
      songs: [getLucky],
      streamed: [],
    });
    await magic.settled();
    return queue()
      .entries.slice(1)
      .flatMap((entry) => {
        const artist = artistOf.get(entry.trackId);
        return artist === undefined ? [] : [artist.split(" ")[0]!];
      });
  };
  // Same artists: Daft Punk and its nearest neighbour, no stranger (#2057).
  const same = await batch(1);
  assert.deepEqual(new Set(same), new Set(["Daft", "Justice"]), same.join());
  // Wander reaches past the graph's neighbours.
  assert.ok((await batch(5)).includes("Stranger"));
});

test("phone replay fills a short primary pool from frozen lower-priority mood candidates", async () => {
  const captures: QueueCapture[] = [];
  const { magic } = setup({ captures });
  await magic.startSampled("development", new Set());
  await magic.settled();
  const row = captures[1]!;
  assert.ok(row.accepted.length > 1);
  const phone = {
    ...row,
    platform: "mobile" as const,
    candidates: row.candidates.map((song) => ({
      ...song,
      priority: song.trackId === row.accepted.at(-1) ? 0 : 1,
    })),
    accepted: [row.accepted.at(-1)!, ...row.accepted.slice(0, -1)],
  };
  assert.equal(queueCaptureReport([phone]).cohorts.development.reproduced, 1);
});

test("sampling stops without starting a queue when radio is offline", async () => {
  const captures: QueueCapture[] = [];
  const { magic, queue } = setup({ captures, online: false });
  assert.equal(await magic.startSampled("evaluation", new Set()), null);
  await magic.settled();
  assert.deepEqual(queue(), EMPTY_QUEUE);
  assert.deepEqual(captures, []);
});

test("the first recommendation is reached even if the listener stops before an append", async () => {
  const captures: QueueCapture[] = [];
  const { magic, play, queue } = setup({ captures });
  await magic.startSampled("evaluation", new Set());
  await magic.settled();
  await play({ type: "jumpTo", key: queue().entries[1]!.key });
  assert.equal(queueCaptureReport(captures).cohorts.evaluation.edges.played, 1);
});

test("a rejected append contributes no recommendations to replay", async () => {
  const captures: QueueCapture[] = [];
  const { magic } = setup({ captures, rejectAppend: true });
  await magic.startSampled("development", new Set());
  await magic.settled();
  assert.equal(queueCaptureReport(captures).cohorts.development.edges.total, 0);
});

test("a cold selection stays cold when the profile worker fills the cache during append", async () => {
  const captures: QueueCapture[] = [];
  const { magic } = setup({ captures, warmDuringAppend: true });
  await magic.start({
    seed: { kind: "track", id: "1", title: "Get Lucky" },
    songs: [getLucky],
    streamed: [],
  });
  await magic.settled();
  const batch = captures[1]!;
  assert.deepEqual(batch.seedFeatures, {});
  assert.deepEqual(batch.tailFeatures, {});
  assert.ok(batch.candidates.length > 0);
  for (const row of batch.candidates) assert.deepEqual(row.features, {});
});
