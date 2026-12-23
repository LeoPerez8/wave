/**
 * #1661: a download's playlist link reads only the entries whose match title is one of its
 * songs', by `playlist_items_match_title_idx`, instead of every streamed entry in the Library.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { finishSteps, recordingMatchTitle } from "@wave/core";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import {
  appendPlaylistSongs,
  createPlaylist,
  linkPlaylistEntries,
  playlistLinkSteps,
  readPlaylistLinks,
  selectPlaylistEntries,
} from "./playlists.ts";
import { keyPlaylistMatchTitles, storedMatchTitle } from "./playlistMatchTitles.ts";
import { playlistItems, tracks } from "./schema.ts";
import {
  addTrack,
  closeTestDatabase,
  migrateTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

const streamed = (videoId: string, title: string, artist = "Radiohead") =>
  ({
    source: "stream",
    song: {
      videoId,
      title,
      artists: [artist],
      album: "In Rainbows",
      albumId: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    },
  }) as const;

/** A playlist of [count] YT Music songs no download in these tests is. */
const unrelated = (db: TestDatabase, name: string, count: number) =>
  createPlaylist(
    db,
    name,
    Array.from({ length: count }, (_, i) => streamed(`u${name}${i}`, `Song ${name} ${i}`)),
    0,
  );

const matchTitles = (db: TestDatabase) =>
  db
    .select({ title: playlistItems.matchTitle })
    .from(playlistItems)
    .where(isNotNull(playlistItems.ytSong))
    .all()
    .map((row) => row.title);

/** The rows the trace's reads of stored songs stepped through. */
const entryRowsRead = (queries: ReturnType<typeof traceQueries>["queries"]) =>
  queries
    .filter((query) => /^select[\s\S]*"yt_song"[\s\S]*from "playlist_items"/iu.test(query.sql))
    .reduce((sum, query) => sum + query.rows, 0);

test("a download's link reads only the entries whose match title is its song's, by index", async () => {
  const db = await openTestDatabase();
  try {
    unrelated(db, "A", 1500);
    const drive = createPlaylist(
      db,
      "Drive",
      [streamed("a", "Lucky"), streamed("b", "Reckoner (2007 Remaster)")],
      0,
    );
    const night = createPlaylist(
      db,
      "Night",
      [streamed("c", "Nude"), streamed("d", "Reckoner")],
      0,
    );
    unrelated(db, "B", 1500);
    const reckoner = addTrack(db, { title: "Reckoner", artist: "Radiohead", durationMs: 180_000 });
    appendPlaylistSongs(db, night.playlistId, [{ source: "library", trackId: reckoner }], 1);

    const { result: linked, queries } = traceQueries(db, () =>
      db.transaction((tx) => linkPlaylistEntries(tx, 2, [reckoner])),
    );

    assert.equal(linked, 3);
    assert.deepEqual(
      selectPlaylistEntries(db, drive.playlistId).map((entry) => entry.source),
      ["stream", "library"],
    );
    // Night's YT Music entry was added first: it becomes the song, and the later copy goes.
    assert.deepEqual(
      selectPlaylistEntries(db, night.playlistId).map((entry) => entry.source),
      ["stream", "library"],
    );
    assert.equal(entryRowsRead(queries), 2, "only the two Reckoner entries were read");
    const plans = queries.flatMap((query) => query.plan);
    assert.ok(
      plans.some((step) => step.includes("playlist_items_match_title_idx")),
      JSON.stringify(plans),
    );
    assert.ok(
      !plans.some((step) => /^SCAN playlist_items\b/u.test(step)),
      `a read scanned every entry: ${JSON.stringify(plans)}`,
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("entries saved before the column link too, and are keyed in slices after launch", async () => {
  const db = await openTestDatabase({ through: "0072_artist_follow_keys" });
  try {
    unrelated(db, "A", 450);
    const drive = createPlaylist(
      db,
      "Drive",
      [streamed("a", "Lucky"), streamed("b", "Reckoner")],
      0,
    );
    await migrateTestDatabase(db);
    assert.ok(
      matchTitles(db).every((title) => title === null),
      "the migration leaves them unkeyed",
    );

    const reckoner = addTrack(db, { title: "Reckoner", artist: "Radiohead", durationMs: 180_000 });
    assert.equal(
      db.transaction((tx) => linkPlaylistEntries(tx, 1, [reckoner])),
      1,
    );
    assert.deepEqual(
      selectPlaylistEntries(db, drive.playlistId).map((entry) => entry.source),
      ["stream", "library"],
    );

    let turns = 0;
    // No time to spare: a slice keys one batch, then gives the turn back.
    const keyed = await keyPlaylistMatchTitles(
      db,
      async () => {
        turns++;
      },
      0,
    );
    assert.equal(keyed, 451);
    assert.equal(turns, Math.ceil(451 / 25) - 1, `keyed in ${turns + 1} slices`);
    assert.ok(matchTitles(db).every((title) => title !== null));
    assert.equal(await keyPlaylistMatchTitles(db, async () => {}), 0);

    const lucky = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 180_000 });
    const { result, queries } = traceQueries(db, () =>
      db.transaction((tx) => linkPlaylistEntries(tx, 2, [lucky])),
    );
    assert.equal(result, 1);
    assert.equal(entryRowsRead(queries), 1, "keyed, only Lucky's entry is read");
  } finally {
    closeTestDatabase(db);
  }
});

test("every streamed entry is saved with its match title; a title changed without it is cleared", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(
      db,
      "Mixed",
      [
        streamed("a", "Reckoner (feat. Someone)"),
        { source: "unsearched", song: { ...streamed("x", "Nude").song } },
      ],
      0,
    );
    const track = addTrack(db, { title: "Weird Fishes", artist: "Radiohead" });
    appendPlaylistSongs(db, playlistId, [{ source: "library", trackId: track }], 0);
    const rows = db
      .select({ id: playlistItems.id, title: playlistItems.matchTitle })
      .from(playlistItems)
      .orderBy(playlistItems.id)
      .all();
    assert.deepEqual(
      rows.map((row) => row.title),
      [recordingMatchTitle("Reckoner"), recordingMatchTitle("Nude"), null],
    );
    const [first] = rows;
    assert.ok(first !== undefined);
    const rewrite = (title: string) =>
      db
        .update(playlistItems)
        .set({ ytSong: JSON.stringify({ ...streamed("a", title).song }) })
        .where(eq(playlistItems.id, first.id))
        .run();
    const titleOf = () =>
      db
        .select({ title: playlistItems.matchTitle })
        .from(playlistItems)
        .where(eq(playlistItems.id, first.id))
        .get()?.title;
    // Another cover or album, same title: the kept title still holds.
    rewrite("Reckoner (feat. Someone)");
    assert.equal(titleOf(), recordingMatchTitle("Reckoner"));
    // Another title, written without its match title: cleared, so it's read as unkeyed.
    rewrite("Bodysnatchers");
    assert.equal(titleOf(), null);
  } finally {
    closeTestDatabase(db);
  }
});

test("a stored song's match title is Core's for its title, and '' when it has none", () => {
  assert.equal(storedMatchTitle(null), null);
  assert.equal(
    storedMatchTitle(JSON.stringify({ title: "Song (Remastered 2011)" })),
    recordingMatchTitle("Song"),
  );
  assert.equal(storedMatchTitle("not json"), "");
  assert.equal(storedMatchTitle(JSON.stringify({ title: 3 })), "");
});

test("keying gives a stored song that isn't JSON, or has no text title, the title no song has", async () => {
  const db = await openTestDatabase();
  try {
    createPlaylist(
      db,
      "Odd",
      [streamed("a", "Lucky"), streamed("b", "Nude"), streamed("c", "Reckoner")],
      0,
    );
    const ids = db
      .select({ id: playlistItems.id })
      .from(playlistItems)
      .orderBy(playlistItems.id)
      .all()
      .map((row) => row.id);
    const stored = [
      "not json",
      JSON.stringify({ title: 3 }),
      JSON.stringify({ title: "Reckoner (Live)" }),
    ];
    ids.forEach((id, i) =>
      db
        .update(playlistItems)
        .set({ ytSong: stored[i], matchTitle: null })
        .where(eq(playlistItems.id, id))
        .run(),
    );
    assert.equal(await keyPlaylistMatchTitles(db, async () => {}), 3);
    assert.deepEqual(matchTitles(db), ["", "", recordingMatchTitle("Reckoner (Live)")]);
    assert.deepEqual(
      stored.map((ytSong) => storedMatchTitle(ytSong)),
      matchTitles(db),
      "keying in SQL gives what a writer stores",
    );
  } finally {
    closeTestDatabase(db);
  }
});

/** What linking read before #2702: every live streamed entry, for the songs with a file. */
const everyEntryRead = (db: TestDatabase, trackIds?: readonly number[]) => ({
  entries: db
    .select({
      itemId: playlistItems.id,
      playlistId: playlistItems.playlistId,
      id: playlistItems.syncId,
      addedAt: playlistItems.addedAt,
      ytSong: playlistItems.ytSong,
    })
    .from(playlistItems)
    .where(and(isNotNull(playlistItems.ytSong), eq(playlistItems.deleted, false)))
    .orderBy(asc(playlistItems.playlistId), asc(playlistItems.orderKey), asc(playlistItems.syncId))
    .all()
    .map((row) => ({ ...row, ytSong: row.ytSong! })),
  library: db
    .select({
      id: tracks.id,
      title: tracks.title,
      artist: tracks.artistCredit,
      durationMs: tracks.durationMs,
    })
    .from(tracks)
    .where(
      and(
        isNotNull(tracks.path),
        trackIds === undefined ? undefined : inArray(tracks.id, [...trackIds]),
      ),
    )
    .all(),
  held: db
    .select({
      itemId: playlistItems.id,
      playlistId: playlistItems.playlistId,
      id: playlistItems.syncId,
      addedAt: playlistItems.addedAt,
      trackId: playlistItems.trackId,
    })
    .from(playlistItems)
    .where(and(isNotNull(playlistItems.trackId), eq(playlistItems.deleted, false)))
    .all()
    .map((row) => ({ ...row, trackId: row.trackId! })),
});

/** Keeps [trackId]'s match title, as a save does (`addTrack` leaves it null). */
const keyTrack = (db: TestDatabase, trackId: number) => {
  const { title } = db
    .select({ title: tracks.title })
    .from(tracks)
    .where(eq(tracks.id, trackId))
    .get()!;
  db.update(tracks)
    .set({ matchTitle: recordingMatchTitle(title) })
    .where(eq(tracks.id, trackId))
    .run();
};

/** A repeatable random number in [0, below). */
const seededRandom = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
};

test("a scan's link finds what reading every entry found, on random Libraries (#2702)", async () => {
  const names = ["Lucky", "Reckoner", "Nude", "Creep", "Airbag", "Let Down", "2 + 2 = 5", "..."];
  const notes = ["", " (Remastered 2011)", " (feat. Thom Yorke)", " (Live)"];
  const artists = ["Radiohead", "Blur"];
  let links = 0;
  let drops = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const random = seededRandom(seed);
    const pick = <T>(from: readonly T[]): T => from[random(from.length)]!;
    const db = await openTestDatabase();
    try {
      const ids = Array.from({ length: 12 }, (_, i) =>
        addTrack(db, {
          title: `${pick(names)}${pick(notes)}`,
          artist: pick(artists),
          durationMs: 180_000 + random(3) * 4_000,
          album: `Album ${i}`,
        }),
      );
      for (let p = 0; p < 4; p++) {
        const { playlistId } = createPlaylist(
          db,
          `P${p}`,
          Array.from({ length: 15 }, (_, i) =>
            streamed(`s${p}-${i}`, `${pick(names)}${pick(notes)}`, pick(artists)),
          ),
          0,
        );
        appendPlaylistSongs(db, playlistId, [{ source: "library", trackId: pick(ids) }], 0);
      }
      // Songs and entries from before the columns, a song whose file is gone, a removed entry.
      for (const id of ids) {
        if (random(3) > 0) keyTrack(db, id);
        if (random(6) === 0) db.update(tracks).set({ path: null }).where(eq(tracks.id, id)).run();
      }
      for (const { id } of db.select({ id: playlistItems.id }).from(playlistItems).all()) {
        if (random(4) === 0)
          db.update(playlistItems).set({ matchTitle: null }).where(eq(playlistItems.id, id)).run();
        if (random(8) === 0)
          db.update(playlistItems).set({ deleted: true }).where(eq(playlistItems.id, id)).run();
      }
      for (const some of [undefined, ids.slice(0, 4)]) {
        const found = finishSteps(playlistLinkSteps(readPlaylistLinks(db, some)));
        assert.deepEqual(
          found,
          finishSteps(playlistLinkSteps(everyEntryRead(db, some))),
          `seed ${seed}`,
        );
        links += found.links.length;
        drops += found.drops.length;
      }
    } finally {
      closeTestDatabase(db);
    }
  }
  assert.ok(links > 20 && drops > 5, `the Libraries had ${links} links and ${drops} drops`);
});

test("a scan's link reads only the entries sharing a title with a song (#2702)", async () => {
  const db = await openTestDatabase();
  try {
    unrelated(db, "A", 1500);
    createPlaylist(db, "Drive", [streamed("a", "Lucky"), streamed("b", "Reckoner")], 0);
    keyTrack(db, addTrack(db, { title: "Reckoner", artist: "Radiohead", durationMs: 180_000 }));
    // From before the column: its title isn't kept.
    addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 180_000 });

    const { result, queries } = traceQueries(db, () => readPlaylistLinks(db));

    assert.equal(result?.entries.length, 2);
    // The two entries, and the one row that says some entry streams.
    assert.ok(entryRowsRead(queries) <= 3, `${entryRowsRead(queries)} entry rows read`);
    const plans = queries.flatMap((query) => query.plan);
    assert.ok(
      plans.some((step) => step.includes("playlist_items_match_title_idx")),
      JSON.stringify(plans),
    );
  } finally {
    closeTestDatabase(db);
  }
});
