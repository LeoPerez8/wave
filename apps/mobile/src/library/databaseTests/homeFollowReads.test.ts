/** #3461: Home reads its release cards again only when something they are read from changed. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { recordingKey, type FollowRelease, type PlayEvent, type YtAlbumSong } from "@wave/core";
import { followReleaseListening } from "@wave/client/db/followReleases";
import { homeFollowRevision } from "@wave/client/db/homeFollowRevision";
import * as schema from "@wave/client/db/schema";
import { linkSongs } from "@wave/client/db/songs";
import { readHomeFollowSnapshot } from "@wave/client/follows/homeFollowSnapshot";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "@wave/client/testing";

import { harness, push } from "../../../../sync/src/testing.ts";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));
type Store = Awaited<ReturnType<typeof loadLibraryStore>>;

let db: TestDatabase;
let store: Store;
let bumps: number;
let stop: () => void;
let ownedSong: number;
let otherSong: number;

const keyOf = (title: string, album: string, albumArtist: string) =>
  recordingKey({ title, album, albumArtist, discNumber: null, trackNumber: null });

const release = (key: string, title: string, more: Partial<FollowRelease> = {}): FollowRelease => ({
  key,
  artistKey: "ana",
  title,
  type: "album",
  releaseDate: new Date().toISOString().slice(0, 10),
  artworkUrl: null,
  explicit: false,
  browseId: `MPREb_${key}`,
  videoIds: [],
  recordingKeys: [],
  ...more,
});
/** One the Library has, one only streamed, and one known by a recording's key. */
const RELEASES = [
  release("owned", "Red"),
  release("streamed", "Blue", { videoIds: ["blue-video"] }),
  release("keyed", "Green", { recordingKeys: [keyOf("Leaf", "Green", "Ana")] }),
];
const STREAMED: YtAlbumSong = {
  videoId: "blue-video",
  title: "Sky",
  artists: ["Ana"],
  album: "Blue",
  durationMs: 180_000,
  artworkUrl: "",
  explicit: false,
  albumId: null,
};

let startedAt = 1_792_929_600_000;
const play = (trackId: number | string, more: Partial<PlayEvent> = {}): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 0,
  durationMs: 180_000,
  endReason: "interrupted",
  counted: false,
  source: "phone",
  ...more,
});
const run = <A, E>(effect: Effect.Effect<A, E>): A => Effect.runSync(effect);

/** How many times [act] tells Home to read again. */
const told = (act: () => void): number => {
  const before = bumps;
  act();
  return bumps - before;
};

/** Reads the listening as Home does: how many times it was read from the Library's rows. */
const reads = (releases: readonly FollowRelease[] = RELEASES): number => {
  const { result, queries } = traceQueries(db, () => run(store.followReleaseListening(releases)));
  // Kept or read, it answers what a read from the rows does.
  assert.deepEqual(result, followReleaseListening(db, releases));
  const heavy = queries.filter(({ sql }) => /from "?artists"?/i.test(sql)).length;
  if (heavy === 0) assert.equal(queries.length, 1, "a kept answer reads one row");
  return heavy;
};
const cards = () =>
  run(readHomeFollowSnapshot(store, "BR", Date.now()))
    .known.releases.map(({ key }) => key)
    .sort();

/** Plays [trackId] from its start to its end, counted halfway; the play's id. */
const playWhole = (trackId: number | string, song?: YtAlbumSong): number => {
  startedAt += 1_000_000;
  const id = run(store.recordPlay(play(trackId), false, song));
  run(
    store.endPlay(
      id,
      play(trackId, { listenedMs: 180_000, counted: true, endReason: "completed" }),
    ),
  );
  return id;
};

beforeEach(async () => {
  db = await openTestDatabase();
  store = await loadLibraryStore(root, db);
  ownedSong = addTrack(db, { title: "First", artist: "Ana", album: "Red" });
  otherSong = addTrack(db, { title: "Other", artist: "Bia", album: "Else" });
  run(store.setFollow({ name: "Ana" }, "releases"));
  run(store.saveFollowReleases("ana", RELEASES, Date.now()));
  bumps = 0;
  stop = store.homeFollowVersion.subscribe(() => bumps++);
  // The Library filled behind the store: told at the next history write, as before.
  playWhole(otherSong);
  assert.equal(reads(), 1);
  bumps = 0;
});
afterEach(() => {
  stop();
  closeTestDatabase(db);
});

test("the same visit twice reads the rows once", () => {
  assert.equal(reads(), 0);
  assert.equal(reads(), 0);
});

test("the visit's releases and the check's are each kept", () => {
  const checked = RELEASES.slice(0, 1);
  assert.equal(reads(checked), 1);
  assert.deepEqual([reads(), reads(checked), reads(), reads(checked)], [0, 0, 0, 0]);
});

for (const [name, song] of [
  ["a song never heard", () => ownedSong],
  ["a song heard before", () => otherSong],
] as const)
  test(`progress saves of ${name} read nothing, and only its first count tells Home`, () => {
    const first = song() === ownedSong ? 1 : 0;
    const at = (listenedMs: number, counted: boolean) => play(song(), { listenedMs, counted });
    startedAt += 1_000_000;
    let id = 0;
    assert.equal(
      told(() => (id = run(store.recordPlay(at(0, false))))),
      0,
    );
    const saves = (from: number, counted: boolean) => () => {
      for (let n = 1; n <= 10; n++) run(store.updatePlay(id, at(from + n * 1_000, counted)));
    };
    assert.equal(told(saves(0, false)), 0);
    assert.equal(reads(), 0);
    assert.equal(
      told(() => run(store.updatePlay(id, at(90_000, true)))),
      first,
    );
    assert.equal(reads(), first);
    assert.equal(told(saves(90_000, true)), 0);
    assert.equal(reads(), 0);
    assert.equal(
      told(() => run(store.endPlay(id, { ...at(180_000, true), endReason: "completed" }))),
      0,
    );
    assert.equal(reads(), 0);
  });

test("a play that first counts as it ends tells Home once, and its release leaves", () => {
  assert.deepEqual(cards(), ["keyed", "owned", "streamed"]);
  assert.equal(
    told(() => playWhole(ownedSong)),
    1,
  );
  assert.deepEqual(cards(), ["keyed", "streamed"]);
  assert.equal(
    told(() => playWhole(ownedSong)),
    0,
  );
});

test("a stream of a release's song takes it off Home", () => {
  assert.equal(
    told(() => playWhole("yt:blue-video", STREAMED)),
    1,
  );
  assert.equal(reads(), 1);
  assert.deepEqual(cards(), ["keyed", "owned"]);
});

test("a recording of a release heard under another song takes it off Home", () => {
  const leaf: YtAlbumSong = { ...STREAMED, videoId: "leaf-video", title: "Leaf", album: "Green" };
  assert.equal(
    told(() => playWhole("yt:leaf-video", leaf)),
    1,
  );
  assert.deepEqual(cards(), ["owned", "streamed"]);
});

test("removing the only play brings the release back, and Undo takes it off again", () => {
  const id = playWhole(ownedSong);
  assert.equal(reads(), 1);
  assert.equal(
    told(() => run(store.removePlays([id]))),
    1,
  );
  assert.equal(reads(), 1);
  assert.ok(cards().includes("owned"));
  assert.equal(
    told(() => run(store.restorePlays([id]))),
    1,
  );
  assert.equal(reads(), 1);
  assert.ok(!cards().includes("owned"));
});

test("removing one of two plays says nothing, the last one does", () => {
  const ids = [playWhole(ownedSong), playWhole(ownedSong)];
  reads();
  assert.equal(
    told(() => run(store.removePlays([ids[0]!]))),
    0,
  );
  assert.equal(reads(), 0);
  assert.equal(
    told(() => run(store.removePlays([ids[1]!]))),
    1,
  );
  assert.equal(reads(), 1);
});

test("removing both plays at once tells Home once", () => {
  const ids = [playWhole(ownedSong), playWhole(ownedSong)];
  reads();
  assert.equal(
    told(() => run(store.removePlays(ids))),
    1,
  );
  assert.equal(reads(), 1);
  assert.ok(cards().includes("owned"));
});

test("an imported play takes the release off Home", () => {
  assert.equal(
    told(() => run(store.saveImportedPlays([{ trackId: ownedSong, startedAt: 5 }]))),
    1,
  );
  assert.ok(!cards().includes("owned"));
});

test("a play pulled from the account tells Home once, and a pull of nothing doesn't", async () => {
  const service = await harness();
  const session = await service.signIn();
  await push(service, session, {
    plays: [
      {
        id: "desktop-device:1",
        songId: keyOf("First", "Red", "Ana"),
        startedAt: 1_792_929_000_000,
        listenedMs: 180_000,
        durationMs: 180_000,
        endReason: "completed",
        counted: true,
        contextType: null,
        contextId: null,
        source: "desktop",
        importedFrom: null,
        snapshot: {
          title: "First",
          artist: "Ana",
          album: "Red",
          artworkPath: null,
          thumbPath: null,
        },
      },
    ],
  });
  const sync = () =>
    Effect.runPromise(
      store.syncWithAccount({
        transport: {
          request: async (method, path, body) => {
            const response = await service.request(method, path, {
              session,
              ...(body === null ? {} : { body, headers: { "content-type": "application/json" } }),
            });
            return { status: response.status, body: await response.text() };
          },
        },
        account: "ana@example.com",
        preferences: { value: () => null, apply: () => {} },
        now: () => 1_792_929_700_000,
        songsChanged: false,
        wait: async () => {},
      }),
    );
  await sync();
  assert.equal(bumps, 1);
  assert.equal(reads(), 1);
  assert.ok(!cards().includes("owned"));
  bumps = 0;
  await sync();
  assert.equal(bumps, 0);
  assert.equal(reads(), 0);
});

test("writes the cards aren't read from leave the answer kept", () => {
  db.run(sql`UPDATE tracks SET title = 'Retitled', size_bytes = 7 WHERE id = ${ownedSong}`);
  db.run(sql`UPDATE albums SET year = 1999`);
  db.run(sql`UPDATE artists SET sort = 'z'`);
  run(store.markScanned(["/Music"], 1));
  assert.equal(reads(), 0);
});

for (const [name, change] of [
  ["an album's title", () => sql`UPDATE albums SET title = 'Redder' WHERE title = 'Red'`],
  [
    "an album's artist",
    () => sql`UPDATE albums SET album_artist_id = (SELECT id FROM artists WHERE name = 'Bia')
      WHERE title = 'Red'`,
  ],
  [
    "an artist's name",
    () => sql`UPDATE artists SET name = 'Eva', follow_key = NULL WHERE name = 'Ana'`,
  ],
  ["a song's album", () => sql`UPDATE tracks SET album_id = 2 WHERE id = ${ownedSong}`],
  [
    "a song's recording key",
    () => sql`UPDATE tracks SET recording_key = 'k' WHERE id = ${ownedSong}`,
  ],
  ["a song's video", () => sql`UPDATE tracks SET video_id = 'blue-video' WHERE id = ${ownedSong}`],
  [
    "a heard song's video",
    () => sql`INSERT INTO song_aliases (alias, song_id)
    SELECT 'v:blue-video', song_id FROM song_files WHERE track_id = ${otherSong}`,
  ],
  ["a deleted song", () => sql`DELETE FROM tracks WHERE id = ${ownedSong}`],
] as const)
  test(`${name} changed reads the rows once`, () => {
    db.run(change());
    assert.equal(reads(), 1);
    assert.equal(reads(), 0);
  });

test("a song added to a release's album reads the rows once", () => {
  addTrack(db, { title: "Second", artist: "Ana", album: "Red" });
  assert.equal(reads(), 1);
  assert.equal(reads(), 0);
});

test("a follow, a level, a saved release or a hidden one behind Home is told at the next save", () => {
  startedAt += 1_000_000;
  const id = run(store.recordPlay(play(otherSong)));
  const save = () => run(store.updatePlay(id, play(otherSong, { listenedMs: 1_000 })));
  let n = 0;
  for (const write of [
    () => run(store.setFollow({ name: "Bia" }, "releases")),
    () => run(store.setFollow({ name: "Bia" }, "shows")),
    () => run(store.unfollow("Bia")),
    () => run(store.saveFollowReleases("ana", RELEASES.slice(1), Date.now())),
    () => run(store.hideFollowRelease("keyed")),
  ]) {
    write();
    assert.equal(told(save), 1, `write ${n++}`);
    assert.equal(told(save), 0);
  }
  // The same releases checked again change no card.
  run(store.saveFollowReleases("ana", RELEASES.slice(1), Date.now() + 1));
  assert.equal(told(save), 0);
});

test("a release out at UTC midnight is told at the next save, at 21:00 in São Paulo", (t) => {
  const zone = process.env.TZ;
  process.env.TZ = "America/Sao_Paulo";
  t.after(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  const midnight = (Math.floor(Date.now() / 86_400_000) + 2) * 86_400_000;
  const tenMinutes = 600_000;
  t.mock.timers.enable({ apis: ["Date"], now: midnight - tenMinutes });
  assert.equal(new Date().getHours(), 20);
  const coming = release("coming", "Soon", {
    releaseDate: new Date(midnight).toISOString().slice(0, 10),
  });
  run(store.saveFollowReleases("ana", [coming], 1));
  const save = () => {
    startedAt += 1_000_000;
    return told(() => run(store.recordPlay(play(otherSong))));
  };
  save();
  assert.deepEqual(cards(), []);
  assert.equal(save(), 0);
  t.mock.timers.setTime(midnight + tenMinutes);
  assert.equal(save(), 1);
  assert.deepEqual(cards(), ["coming"]);
  assert.equal(save(), 0);
  // The local midnight after it changes no card.
  t.mock.timers.setTime(midnight + 3 * 3_600_000 + tenMinutes);
  assert.equal(new Date().getHours(), 0);
  assert.equal(save(), 0);
});

test("a release hidden and brought back leaves Home and returns", () => {
  const save = () => {
    startedAt += 1_000_000;
    run(store.recordPlay(play(otherSong)));
  };
  const hiddenAt = run(store.hideFollowRelease("keyed"))!;
  assert.equal(told(save), 1);
  assert.ok(!cards().includes("keyed"));
  run(store.unhideFollowRelease("keyed", hiddenAt));
  assert.equal(told(save), 1);
  assert.ok(cards().includes("keyed"));
});

const HEARD = sql`(SELECT song_id FROM song_files WHERE track_id = (SELECT id FROM tracks WHERE title = 'Other'))`;
const OWNED = sql`(SELECT id FROM tracks WHERE title = 'First')`;
const showsOf = (country: string) =>
  run(store.saveFollowShows({ key: "ana", attractionId: "a1", country, shows: [], checkedAt: 1 }));
const none = () => {};
/** Each trigger by name: what comes before, and a write only it sees. */
const TRIGGERS: Record<string, readonly [before: () => void, write: () => void]> = {
  artists_change: [none, () => db.run(sql`UPDATE artists SET name = 'Eva' WHERE name = 'Ana'`)],
  albums_insert: [
    none,
    () =>
      db.run(sql`INSERT INTO albums (key, title, title_sort, album_artist_id)
        SELECT 'blue', 'Blue', 'blue', id FROM artists WHERE name = 'Ana'`),
  ],
  albums_delete: [
    () => db.run(sql`DELETE FROM tracks WHERE id = ${OWNED}`),
    () => db.run(sql`DELETE FROM albums WHERE title = 'Red'`),
  ],
  albums_change: [none, () => db.run(sql`UPDATE albums SET title = 'Blue' WHERE title = 'Red'`)],
  tracks_insert: [
    none,
    () =>
      db.run(sql`INSERT INTO tracks (path, folder_id, file_name, size_bytes, modified_at, title,
          title_sort, artist_id, album_id, duration_ms, added_at, scanned_at)
        SELECT '/new.mp3', folder_id, 'new.mp3', 1, 1, 'New', 'new', artist_id, album_id, 1, 1, 1
        FROM tracks WHERE id = ${OWNED}`),
  ],
  tracks_delete: [none, () => db.run(sql`DELETE FROM tracks WHERE id = ${OWNED}`)],
  tracks_change: [none, () => db.run(sql`UPDATE tracks SET video_id = 'v' WHERE id = ${OWNED}`)],
  song_aliases_insert: [
    none,
    () => db.run(sql`INSERT INTO song_aliases (alias, song_id) VALUES ('v:new', ${HEARD})`),
  ],
  song_aliases_delete: [none, () => db.run(sql`DELETE FROM song_aliases WHERE song_id = ${HEARD}`)],
  song_aliases_change: [
    () => linkSongs(db),
    () =>
      db.run(sql`UPDATE song_aliases SET song_id = ${HEARD} WHERE song_id =
        (SELECT song_id FROM song_files WHERE track_id = ${OWNED})`),
  ],
  song_files_insert: [
    () => db.run(sql`DELETE FROM song_files WHERE track_id = ${OWNED}`),
    () => db.run(sql`INSERT INTO song_files (track_id, song_id) VALUES (${OWNED}, ${HEARD})`),
  ],
  song_files_delete: [none, () => db.run(sql`DELETE FROM song_files WHERE song_id = ${HEARD}`)],
  song_files_change: [
    () => linkSongs(db),
    () => db.run(sql`UPDATE song_files SET song_id = ${HEARD} WHERE track_id = ${OWNED}`),
  ],
  play_insert: [
    none,
    () => run(store.recordPlay(play(ownedSong, { startedAt: 7, listenedMs: 9e4, counted: true }))),
  ],
  play_delete: [none, () => db.run(sql`DELETE FROM play_events`)],
  play_change: [none, () => db.run(sql`UPDATE play_events SET counted = 0`)],
  follows_insert: [none, () => run(store.setFollow({ name: "Bia" }, "releases"))],
  follows_delete: [none, () => db.run(sql`DELETE FROM follows`)],
  follows_change: [none, () => run(store.setFollow({ name: "Ana" }, "shows"))],
  follow_release_cache_insert: [none, () => run(store.saveFollowReleases("bia", [], 1))],
  follow_release_cache_delete: [none, () => db.run(sql`DELETE FROM follow_release_cache`)],
  follow_release_cache_change: [none, () => run(store.saveFollowReleases("ana", [], 1))],
  follow_show_cache_insert: [none, () => showsOf("BR")],
  follow_show_cache_delete: [() => showsOf("BR"), () => db.run(sql`DELETE FROM follow_show_cache`)],
  follow_show_cache_change: [() => showsOf("BR"), () => showsOf("PT")],
  hidden_follow_releases_insert: [none, () => run(store.hideFollowRelease("owned"))],
  hidden_follow_releases_delete: [
    () => run(store.hideFollowRelease("owned")),
    () => db.run(sql`DELETE FROM hidden_follow_releases`),
  ],
  hidden_follow_releases_change: [
    () => run(store.hideFollowRelease("owned")),
    () => db.run(sql`UPDATE hidden_follow_releases SET deleted = 1`),
  ],
};
test("every trigger has its write below", () => {
  const names = db
    .all<{ name: string }>(
      sql`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'home_follow_%'`,
    )
    .map(({ name }) => name.slice("home_follow_".length));
  assert.deepEqual(names.sort(), Object.keys(TRIGGERS).sort());
});
for (const [name, [before, write]] of Object.entries(TRIGGERS))
  test(`${name} raises its revision`, () => {
    before();
    const was = homeFollowRevision(db);
    write();
    const is = homeFollowRevision(db);
    const [moved, still] = /^(?:follow|hidden)/.test(name)
      ? (["follows", "listening"] as const)
      : (["listening", "follows"] as const);
    assert.ok(is[moved] > was[moved]);
    assert.equal(is[still], was[still]);
  });

test("the play triggers look a song's plays up by its index", () => {
  const plan = db.all<{ detail: string }>(sql`EXPLAIN QUERY PLAN SELECT 1 FROM play_events AS p
    WHERE p.song_id = 1 AND p.id <> 1 AND p.recording_key IS 'k' AND (p.counted AND NOT p.removed)`);
  assert.match(plan.map(({ detail }) => detail).join(), /play_events_song_idx/);
  assert.ok(
    db.select().from(schema.playEvents).where(eq(schema.playEvents.counted, true)).all().length,
  );
});
