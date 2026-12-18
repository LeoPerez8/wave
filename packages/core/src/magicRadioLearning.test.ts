import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseMagicSession,
  magicSignal,
  completeMagicRadioBatch,
  djArtistTile,
  magicBatchRadios,
  magicRadioReadPlan,
  magicArtistKey,
  startDjQueue,
  startMagicQueue,
  type RankedRadioSong,
} from "./index.ts";

const candidate = (
  id: string,
  source: "library" | "stream" = "stream",
  artist = id,
): RankedRadioSong => ({
  trackId: source === "library" ? id : `yt:${id}`,
  artists: [magicArtistKey(artist)],
  genre: null,
  style: null,
  source,
  score: 10,
  radio: { id: "radio", position: 0 },
  song: {
    videoId: id,
    title: id,
    artists: [artist],
    album: null,
    albumId: null,
    durationMs: 180000,
    artworkUrl: null,
    explicit: false,
  },
});

test("a DJ batch fills after selected artists take their turns", () => {
  const started = startDjQueue([djArtistTile("Solo Artist")!], { id: "dj" })!;
  const session = magicBatchRadios(started, () => 0).session;
  const songs = Array.from({ length: 12 }, (_, n) =>
    candidate(`song${n}`, "stream", "Solo Artist"),
  );
  const batch = completeMagicRadioBatch(session, songs, []);

  assert.equal(batch.trackIds.length, 10);
  assert.equal(new Set(batch.trackIds).size, 10);
  assert.ok(batch.songs.every((song) => song.artists.includes(magicArtistKey("Solo Artist"))));
});

test("radio reads account for batch size, learned quota and each pool's stream shortage", () => {
  const streams = Array.from({ length: 12 }, (_, n) => candidate(`s${n}`));
  const files = Array.from({ length: 12 }, (_, n) => candidate(`l${n}`, "library"));
  const session = started();
  assert.deepEqual(magicRadioReadPlan(session, streams, streams, true), {
    size: 9,
    likedQuota: 3,
    seedLow: false,
    likedLow: false,
  });
  assert.equal(
    magicRadioReadPlan({ ...session, batches: 1 }, streams.slice(0, 9), [], false).seedLow,
    true,
  );
  assert.equal(magicRadioReadPlan(session, files, streams, true).seedLow, true);
  assert.equal(magicRadioReadPlan(session, streams, files, true).likedLow, true);
  assert.equal(
    magicRadioReadPlan(session, streams.slice(0, 4), streams.slice(0, 4), true).likedLow,
    true,
  );
  assert.deepEqual(magicRadioReadPlan(session, streams, [], false), {
    size: 9,
    likedQuota: 0,
    seedLow: false,
    likedLow: false,
  });
});
const started = () =>
  startMagicQueue(
    { kind: "track", id: "seed", title: "seed" },
    [{ trackId: "seed", artists: [magicArtistKey("Seed")], genre: null, style: null }],
    { id: "session", random: () => 0, ytShare: 0.6 },
  )!.session;

test("completing a batch records queue ids and video aliases, preserves learning and advances once", () => {
  const session = { ...started(), used: ["seed", "yt:used"], seedDraws: ["drawn"] };
  const original = Array.from({ length: 12 }, (_, n) =>
    candidate(String(n), n < 4 ? "library" : "stream"),
  );
  const liked = [
    candidate("liked1"),
    candidate("liked2"),
    candidate("liked3"),
    candidate("used", "library"),
  ];
  const batch = completeMagicRadioBatch(session, original, liked);
  assert.equal(batch.trackIds.length, 9);
  assert.equal(batch.trackIds.filter((id) => id.startsWith("yt:liked")).length, 3);
  assert.ok(!batch.trackIds.includes("used"));
  assert.equal(batch.session.batches, 1);
  assert.deepEqual(batch.session.seedDraws, ["drawn"]);
  assert.ok(batch.session.used.includes("0"));
  assert.ok(batch.session.used.includes("yt:0"));
  assert.equal(new Set(batch.session.used).size, batch.session.used.length);
  assert.deepEqual(session.used, ["seed", "yt:used"]);
  const next = completeMagicRadioBatch(
    batch.session,
    Array.from({ length: 15 }, (_, n) => candidate(`next${n}`)),
    [],
  );
  assert.equal(next.trackIds.length, 10);
  assert.equal(next.session.batches, 2);
  const empty = completeMagicRadioBatch(session, [candidate("used")], []);
  assert.deepEqual(empty.trackIds, []);
  assert.equal(empty.session, session);
});

test("a session remembers versions across batches and restarts, but allows covers and fresh sessions", () => {
  const first = completeMagicRadioBatch(started(), [candidate("Ride", "stream", "Pilots")], []);
  const versions = [
    "Live",
    "Remix",
    "Acoustic",
    "Sped Up",
    "Slowed",
    "Lyric Video",
    "Lyrics Video",
  ].map((note) => candidate("Ride - " + note, "stream", "Guest & Pilots"));
  const cover = candidate("Ride (Live)", "stream", "Other");
  const restored = parseMagicSession(JSON.parse(JSON.stringify(first.session)))!;
  assert.deepEqual(completeMagicRadioBatch(restored, [...versions, cover], []).trackIds, [
    cover.trackId,
  ]);
  assert.deepEqual(completeMagicRadioBatch(started(), versions.slice(0, 1), []).trackIds, [
    "yt:Ride - Live",
  ]);
});

test("the original wins across ranked pools, and a Library song protects the next batch", () => {
  const live = candidate("Ride (Live)", "stream", "Pilots");
  const original = { ...candidate("Ride", "library", "Pilots"), song: null, title: "Ride" };
  const batch = completeMagicRadioBatch(started(), [live], [original]);
  assert.deepEqual(batch.trackIds, ["Ride"]);
  assert.deepEqual(completeMagicRadioBatch(batch.session, [live], []).trackIds, []);
});

test("the seed is protected even when the video id changes", () => {
  assert.deepEqual(
    completeMagicRadioBatch(started(), [candidate("Seed - Demo", "stream", "Seed")], []).trackIds,
    [],
  );
});

test("a fallback cannot add a second version of a primary pick", () => {
  const live = candidate("Ride (Live)", "stream", "Pilots");
  const original = candidate("Ride", "stream", "Pilots");
  const batch = completeMagicRadioBatch(started(), [live], [], () => ({
    seed: [original],
    liked: [],
  }));
  assert.deepEqual(batch.trackIds, [live.trackId]);
});

test("within one ranked pool the original wins over a longer version ranked above it", () => {
  const live = candidate("Ride (Live)", "stream", "Pilots");
  const longLive = { ...live, song: { ...live.song!, durationMs: 420000 } };
  const original = candidate("Ride", "stream", "Pilots");
  assert.deepEqual(completeMagicRadioBatch(started(), [longLive, original], []).trackIds, [
    original.trackId,
  ]);
});

test("a Library seed's artist matches the same artist credited on YouTube Music", () => {
  for (const artist of ["AC/DC", "Florence + The Machine", "Tyler, The Creator"]) {
    const session = startMagicQueue(
      { kind: "track", id: "seed", title: "Ride" },
      [
        {
          trackId: "seed",
          title: "Ride",
          artists: [magicArtistKey(artist)],
          genre: null,
          style: null,
        },
      ],
      { id: "session", random: () => 0, ytShare: 0.6 },
    )!.session;
    const live = candidate("Ride (Live)", "stream", artist);
    assert.deepEqual(completeMagicRadioBatch(session, [live], []).trackIds, [], artist);
  }
});

test("a played song's artist radio doesn't stand for the song", () => {
  const played = magicSignal(started(), {
    kind: "favorite",
    song: {
      trackId: "yt:x",
      title: "Ride",
      artists: [magicArtistKey("Pilots")],
      genre: null,
      style: null,
    },
    radio: {
      id: "artist:pilots",
      title: "Pilots",
      artists: ["Pilots"],
      durationMs: null,
      kind: "artist",
    },
  });
  const named = candidate("Pilots", "stream", "Pilots");
  assert.deepEqual(completeMagicRadioBatch(played, [named], []).trackIds, [named.trackId]);
});
