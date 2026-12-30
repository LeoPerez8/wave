/**
 * Kept play totals (#1349): what Stats, Home's sections and the Magic Queue
 * rank by, read from the per-day and per-block sums that migration
 * `0069_kept_play_totals` keeps (`keptTotalsMigration.ts`) rather than summed
 * from the history on every read. Core plans which rows a window reads
 * (`keptTotalsPlan`) and credits streamed songs (`streamedCredits`); this
 * module settles what the triggers leave owed and reads the totals. Kept free
 * of Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import {
  finishSteps,
  KEPT_BLOCK_DAYS,
  keptTotalsPlan,
  rankEntityPlays,
  releaseTitle,
  sortKey,
  streamedCreditResolverSteps,
  type ArtistFirstPlay,
  type CreditedPlayTotals,
  type KeptTotalsPlan,
  type SongPlayTotals,
  type StatsWindow,
  type StreamedCreditResolver,
  type YtAlbumSong,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import type { AlbumRow, ArtistRow } from "../types.ts";
import { selectAlbums } from "./albums.ts";
import { selectArtists } from "./artists.ts";
import type { LibraryDatabase } from "./database.ts";
import { BLOCK_MS, DAY_MS, songKeySql } from "./keptTotalsMigration.ts";
import type {
  OnlineAlbum,
  OnlineArtist,
  PlayedAlbum,
  PlayedArtist,
  PlayedEntityTotal,
  PlayedEntityTotals,
} from "./playedEntities.ts";
import { playedLibraryRowsSteps } from "./playedLibrary.ts";
import * as schema from "./schema.ts";
import { songCreditLinks, songSources, type CreditLink } from "./songCredits.ts";
import { firstPlaySql, resolvesCredits, songRankings } from "./songs.ts";
import { streamedSongsOf } from "./streamedSongs.ts";

/** What a song's plays count for: an album, an artist, a Stats credit row or a ranked song. */
export type CreditKind = "album" | "artist" | "credit" | "song";

interface Credit {
  readonly kind: CreditKind;
  readonly entity: string;
  readonly weight: number;
  readonly albumId: number | null;
  readonly artistId: number | null;
}

interface KeptState {
  readonly generation: number;
  readonly seededThrough: number;
  readonly seedUntil: number;
}

const keptState = (db: LibraryDatabase): KeptState =>
  db.get<KeptState>(sql`SELECT generation, seeded_through AS "seededThrough",
    seed_until AS "seedUntil" FROM kept_totals_state WHERE id = 1`)!;

const owedSongs = (db: LibraryDatabase, state: 0 | 1, limit: number): string[] =>
  db
    .all<{ song: string }>(
      sql`SELECT song FROM played_songs WHERE state = ${state} ORDER BY song LIMIT ${limit}`,
    )
    .map((row) => row.song);

/**
 * Whether the kept totals hold every play: seeded, summed and credited. While
 * they don't, readers sum from the history and the startup job settles them.
 */
export const keptTotalsSettled = (db: LibraryDatabase): boolean =>
  db.get<{ settled: number }>(sql`SELECT seeded_through >= seed_until
      AND NOT EXISTS (SELECT 1 FROM played_songs WHERE state < 2)
      AND NOT EXISTS (SELECT 1 FROM owed_days) AS settled
    FROM kept_totals_state WHERE id = 1`)!.settled === 1;

/** Names the songs of the plays after the last one seeded, up to [rows] plays (an upgrade's history). */
const seed = (db: LibraryDatabase, kept: KeptState, rows: number) => {
  const to = Math.min(kept.seedUntil, kept.seededThrough + rows);
  db.transaction((tx) => {
    tx.run(sql`INSERT INTO played_songs (song, track_id, video_id, recording_key, state)
      SELECT DISTINCT ${sql.raw(songKeySql("e"))}, e.track_id, e.video_id, e.recording_key, 0
      FROM play_events AS e WHERE e.id > ${kept.seededThrough} AND e.id <= ${to}
      ON CONFLICT (song) DO UPDATE SET state = 0`);
    tx.run(sql`INSERT INTO played_recordings (recording_key, counted_plays)
      SELECT recording_key, count(*) FROM play_events
      WHERE id > ${kept.seededThrough} AND id <= ${to} AND counted AND NOT removed AND recording_key IS NOT NULL
      GROUP BY recording_key
      ON CONFLICT (recording_key) DO UPDATE SET counted_plays = counted_plays + excluded.counted_plays`);
    tx.run(sql`INSERT INTO playlist_play_buckets (context_id, span, bucket, counted_plays, latest_play_at)
      SELECT * FROM (
        SELECT context_id, 0, started_at / ${sql.raw(String(DAY_MS))} AS bucket, count(*), max(started_at)
        FROM play_events WHERE id > ${kept.seededThrough} AND id <= ${to} AND counted AND NOT removed
          AND context_type = 'playlist' AND context_id IS NOT NULL GROUP BY context_id, bucket
        UNION ALL
        SELECT context_id, 1, started_at / ${sql.raw(String(BLOCK_MS))} AS bucket, count(*), max(started_at)
        FROM play_events WHERE id > ${kept.seededThrough} AND id <= ${to} AND counted AND NOT removed
          AND context_type = 'playlist' AND context_id IS NOT NULL GROUP BY context_id, bucket
      ) WHERE true
      ON CONFLICT (context_id, span, bucket) DO UPDATE SET
        counted_plays = counted_plays + excluded.counted_plays,
        latest_play_at = max(coalesce(latest_play_at, 0), excluded.latest_play_at)`);
    tx.run(sql`UPDATE kept_totals_state SET seeded_through = ${to} WHERE id = 1`);
  });
};

/**
 * The plays of the song [key] (`songKeySql`), through the song index: `s:<id>`'s, or `u:`'s,
 * the plays not linked to a song yet.
 */
const playsOf = (key: string): SQL =>
  key.startsWith("s:") ? sql`e.song_id = ${Number(key.slice(2))}` : sql`e.song_id IS NULL`;

/** Sums each of [songs]' days and blocks again from their counted plays. */
const sumSongs = (db: LibraryDatabase, songs: readonly string[]) => {
  db.transaction((tx) => {
    for (const song of songs) {
      tx.run(sql`DELETE FROM play_buckets WHERE song = ${song}`);
      tx.run(sql`DELETE FROM owed_days WHERE song = ${song}`);
      tx.run(sql`INSERT INTO play_buckets (song, span, bucket, counted_plays, listened_ms, latest_play_at)
        SELECT ${song}, 0, e.started_at / ${sql.raw(String(DAY_MS))}, count(*), sum(e.listened_ms), max(e.started_at)
        FROM play_events AS e WHERE e.counted AND NOT e.removed AND ${playsOf(song)} GROUP BY 3
        UNION ALL
        SELECT ${song}, 1, e.started_at / ${sql.raw(String(BLOCK_MS))}, count(*), sum(e.listened_ms), max(e.started_at)
        FROM play_events AS e WHERE e.counted AND NOT e.removed AND ${playsOf(song)} GROUP BY 3`);
    }
    tx.run(sql`UPDATE played_songs SET state = 1 WHERE state = 0
      AND song IN (SELECT value FROM json_each(${JSON.stringify(songs)}))`);
  });
};

interface Sums {
  readonly song: string;
  readonly bucket: number;
  readonly plays: number;
  readonly listened: number;
  readonly latest: number;
}

/**
 * Writes [sums] as `play_buckets` rows of [span] in one statement, and drops
 * that span's rows of [gone]: a statement whatever their number, since each
 * one compiles the credit triggers. An unchanged row isn't written, so its
 * credits aren't summed again.
 */
const writeBuckets = (
  tx: LibraryDatabase,
  span: 0 | 1,
  sums: readonly Sums[],
  gone: readonly { song: string; bucket: number }[],
) => {
  if (sums.length > 0)
    tx.run(sql`INSERT INTO play_buckets (song, span, bucket, counted_plays, listened_ms, latest_play_at)
      SELECT json_extract(value, '$.song'), ${span}, json_extract(value, '$.bucket'), json_extract(value, '$.plays'), json_extract(value, '$.listened'),
        json_extract(value, '$.latest')
      FROM json_each(${JSON.stringify(sums)}) WHERE true
      ON CONFLICT (song, span, bucket) DO UPDATE SET counted_plays = excluded.counted_plays,
        listened_ms = excluded.listened_ms, latest_play_at = excluded.latest_play_at
      WHERE counted_plays <> excluded.counted_plays OR listened_ms <> excluded.listened_ms
        OR latest_play_at <> excluded.latest_play_at`);
  if (gone.length > 0)
    tx.run(sql`DELETE FROM play_buckets WHERE span = ${span} AND (song, bucket) IN
      (SELECT json_extract(value, '$.song'), json_extract(value, '$.bucket') FROM json_each(${JSON.stringify(gone)}))`);
};

/**
 * Counts up to [limit] of the days the history's triggers marked owed again
 * from their counted plays, then their blocks from their days, in one
 * transaction; returns how many days.
 */
const recountDays = (db: LibraryDatabase, limit: number): number => {
  const owed = db.all<{ song: string; day: number }>(
    sql`SELECT song, day FROM owed_days LIMIT ${limit}`,
  );
  if (owed.length === 0) return 0;
  db.transaction((tx) => {
    const sums = (
      rows: readonly { song: string; bucket: number }[],
      read: (asked: string) => SQL,
    ) => {
      const kept: Sums[] = [];
      const gone: { song: string; bucket: number }[] = [];
      const found = new Map(
        tx
          .all<{ at: number; plays: number; listened: number | null; latest: number | null }>(
            read(JSON.stringify(rows.map((row) => [row.song, row.bucket]))),
          )
          .map((row) => [Number(row.at), row]),
      );
      for (const [i, row] of rows.entries()) {
        const sum = found.get(i) ?? { plays: 0, listened: null, latest: null };
        if (sum.plays > 0)
          kept.push({
            ...row,
            plays: sum.plays,
            listened: sum.listened ?? 0,
            latest: sum.latest ?? 0,
          });
        else gone.push(row);
      }
      return { kept, gone };
    };
    // IS also finds the unlinked plays (u:, with a null song_id) through the song index.
    const days = sums(
      owed.map(({ song, day }) => ({ song, bucket: day })),
      (asked) => sql`SELECT o.key AS at, count(e.id) AS plays, sum(e.listened_ms) AS listened,
        max(e.started_at) AS latest FROM json_each(${asked}) AS o CROSS JOIN play_events AS e
        ON e.song_id IS CASE WHEN (o.value ->> 0) LIKE 's:%' THEN CAST(substr(o.value ->> 0, 3) AS integer) END
        AND e.started_at BETWEEN (o.value ->> 1) * ${sql.raw(String(DAY_MS))}
          AND (o.value ->> 1) * ${sql.raw(String(DAY_MS))} + ${sql.raw(String(DAY_MS - 1))}
        WHERE e.counted AND NOT e.removed GROUP BY o.key`,
    );
    writeBuckets(tx, 0, days.kept, days.gone);
    const blocks = new Map<string, { song: string; bucket: number }>();
    for (const { song, day } of owed) {
      const bucket = Math.floor(day / KEPT_BLOCK_DAYS);
      blocks.set(`${bucket}|${song}`, { song, bucket });
    }
    const sum = sums(
      [...blocks.values()],
      (
        asked,
      ) => sql`SELECT o.key AS at, sum(b.counted_plays) AS plays, sum(b.listened_ms) AS listened,
        max(b.latest_play_at) AS latest FROM json_each(${asked}) AS o CROSS JOIN play_buckets AS b
        ON b.song = o.value ->> 0 AND b.span = 0
        AND b.bucket BETWEEN (o.value ->> 1) * ${sql.raw(String(KEPT_BLOCK_DAYS))}
          AND (o.value ->> 1) * ${sql.raw(String(KEPT_BLOCK_DAYS))} + ${sql.raw(String(KEPT_BLOCK_DAYS - 1))}
        GROUP BY o.key`,
    );
    writeBuckets(tx, 1, sum.kept, sum.gone);
    tx.run(sql`DELETE FROM owed_days WHERE (song, day) IN
      (SELECT json_extract(value, '$.song'), json_extract(value, '$.day') FROM json_each(${JSON.stringify(owed)}))`);
  });
  return owed.length;
};

/** Core's resolver as the Library stood at a generation, knowing every streamed song's release. */
interface Resolver extends StreamedCreditResolver {
  readonly generation: number;
  readonly known: Set<string>;
}

const resolvers = new WeakMap<object, Resolver>();

/** The connection [db] runs on: a transaction shares its database's, so both find one resolver. */
const connectionOf = (db: LibraryDatabase): object =>
  (db as unknown as { readonly session?: object }).session ?? db;

const releaseOf = (song: YtAlbumSong): string | null =>
  song.album === null || song.albumId == null
    ? null
    : `${releaseTitle(song.album)}|${song.albumId}`;

/** How many played videos' streamed songs one step of `resolverSteps` reads. */
const VIDEOS_STEP = 100;

/**
 * Builds the resolver of [generation] (a whole-Library read) in steps: each
 * read on its own, then Core's resolver a credit, artist, album or release
 * at a time. Kept between settles until the Library changes.
 */
function* resolverSteps(db: LibraryDatabase, generation: number): Generator<void, Resolver> {
  const videos = db
    .all<{ videoId: string }>(
      sql`SELECT DISTINCT video_id AS "videoId" FROM played_songs WHERE video_id IS NOT NULL`,
    )
    .map((row) => row.videoId);
  yield;
  const releases: YtAlbumSong[] = [];
  for (let from = 0; from < videos.length; from += VIDEOS_STEP) {
    for (const song of streamedSongsOf(db, videos.slice(from, from + VIDEOS_STEP)).values())
      if (releaseOf(song) !== null) releases.push(song);
    yield;
  }
  const rows = yield* playedLibraryRowsSteps(db);
  const resolver: Resolver = {
    ...(yield* streamedCreditResolverSteps({ ...rows, releases })),
    generation,
    known: new Set(releases.map((song) => releaseOf(song)!)),
  };
  resolvers.set(connectionOf(db), resolver);
  return resolver;
}

/** The resolver of [generation], when it was built and the Library hasn't changed since. */
const builtResolver = (db: LibraryDatabase, generation: number): Resolver | undefined => {
  const cached = resolvers.get(connectionOf(db));
  return cached?.generation === generation ? cached : undefined;
};

/** An online album, artist or song as the latest played song crediting it names it. */
interface OnlineEntity {
  readonly kind: CreditKind;
  readonly entity: string;
  readonly sortKey: string;
  readonly item: unknown;
  readonly playedAt: number;
}

interface Settled {
  readonly credits: Credit[];
  readonly songTrack: number | null;
  readonly online: boolean;
  readonly albumHint: string | null;
}

const count = (credits: Map<string, Credit>, credit: Omit<Credit, "weight">) => {
  const key = `${credit.kind}\u0000${credit.entity}`;
  const previous = credits.get(key);
  credits.set(key, { ...credit, weight: (previous?.weight ?? 0) + 1 });
};

/**
 * A song's plays count, as `creditedPlayTotals` sums them, for each artist [links] name, for
 * its album once per primary credit, and for each such Stats row.
 */
const libraryCredits = (credits: Map<string, Credit>, links: readonly CreditLink[]) => {
  for (const row of links) {
    const ids = { albumId: row.albumId, artistId: row.artistId };
    count(credits, { kind: "artist", entity: String(row.artistId), ...ids });
    if (row.primary === 1 && row.albumId !== null)
      count(credits, { kind: "album", entity: String(row.albumId), ...ids });
    // A song whose album left counts for its artists under no album (`0:`).
    count(credits, {
      kind: "credit",
      entity: `${row.albumId ?? 0}:${row.artistId}:${row.primary}`,
      ...ids,
    });
  }
};

/**
 * Credits [songs] owe (keys of `songKeySql`), writes them and marks them settled: each song's
 * own (`songs.ts`), its file's while it has one. A streamed song with no file needs Core's
 * resolver: without [resolver] those wait, and it returns false (build it, `resolverSteps`).
 */
const creditSongs = (
  db: LibraryDatabase,
  songs: readonly string[],
  resolver: Resolver | undefined,
): boolean => {
  const settled = new Map<string, Settled>();
  const online: OnlineEntity[] = [];
  // Plays not linked to a song yet count for nothing until they are.
  for (const song of songs)
    if (!song.startsWith("s:"))
      settled.set(song, { credits: [], songTrack: null, online: false, albumHint: null });
  const sources = songSources(
    db,
    songs.flatMap((song) => (song.startsWith("s:") ? [Number(song.slice(2))] : [])),
  );
  const streamed = sources.filter((song) => resolvesCredits(song.track, song.source));
  const own = sources.filter((song) => !resolvesCredits(song.track, song.source));
  if (streamed.length > 0 && resolver === undefined && own.length === 0) return false;
  const links = new Map<number, CreditLink[]>();
  for (const link of songCreditLinks(db, own)) {
    const list = links.get(link.songId) ?? [];
    list.push(link);
    links.set(link.songId, list);
  }
  for (const song of own) {
    const credits = new Map<string, Credit>();
    count(credits, { kind: "song", entity: `s:${song.id}`, albumId: null, artistId: null });
    libraryCredits(credits, links.get(song.id) ?? []);
    settled.set(`s:${song.id}`, {
      credits: [...credits.values()],
      songTrack: song.track,
      online: false,
      albumHint: null,
    });
  }
  const hinted: string[] = [];
  if (resolver !== undefined && streamed.length > 0) {
    const metadata = streamedSongsOf(
      db,
      streamed.flatMap((song) => (song.video === null ? [] : [song.video])),
    );
    const playedAt = new Map(
      db
        .all<{ songId: number; playedAt: number }>(
          sql`SELECT song_id AS "songId", max(started_at) AS "playedAt" FROM play_events
          WHERE song_id IN (SELECT value FROM json_each(${JSON.stringify(streamed.map((song) => song.id))}))
          GROUP BY song_id`,
        )
        .map((row) => [row.songId, row.playedAt]),
    );
    // A song naming its release can give another song of that album its id: theirs owe again.
    const fresh = [...metadata.values()].filter((song) => {
      const release = releaseOf(song);
      return release !== null && !resolver.known.has(release);
    });
    for (const song of fresh) {
      resolver.known.add(releaseOf(song)!);
      hinted.push(releaseTitle(song.album!));
    }
    resolver.learn(fresh);
    for (const entry of streamed) {
      const credits = new Map<string, Credit>();
      count(credits, { kind: "song", entity: `s:${entry.id}`, albumId: null, artistId: null });
      const song = entry.video === null ? undefined : metadata.get(entry.video);
      const at = playedAt.get(entry.id) ?? 0;
      if (song !== undefined) {
        const resolved = resolver.resolve(song);
        for (const artist of resolved.artists) {
          if (typeof artist.id === "number") {
            count(credits, {
              kind: "artist",
              entity: String(artist.id),
              albumId: null,
              artistId: artist.id,
            });
            continue;
          }
          count(credits, { kind: "artist", entity: artist.id, albumId: null, artistId: null });
          const item: OnlineArtist = {
            ...artist,
            id: artist.id,
            online: true,
            thumbPath: null,
            artworkPath: null,
          };
          online.push({
            kind: "artist",
            entity: artist.id,
            sortKey: sortKey(artist.name),
            item,
            playedAt: at,
          });
        }
        const album = resolved.album;
        if (album !== null) {
          if (typeof album.id === "number")
            count(credits, {
              kind: "album",
              entity: String(album.id),
              albumId: album.id,
              artistId: null,
            });
          else {
            count(credits, { kind: "album", entity: album.id, albumId: null, artistId: null });
            const item: OnlineAlbum = {
              ...album,
              id: album.id,
              online: true,
              albumArtist: album.artists.join(", "),
            };
            online.push({
              kind: "album",
              entity: album.id,
              sortKey: sortKey(album.title),
              item,
              playedAt: at,
            });
          }
        }
      }
      settled.set(`s:${entry.id}`, {
        credits: [...credits.values()],
        songTrack: null,
        online: true,
        albumHint:
          song !== undefined && song.album !== null && song.albumId == null
            ? releaseTitle(song.album)
            : null,
      });
    }
  }
  writeCredits(db, settled, online, hinted);
  return streamed.length === 0 || resolver !== undefined;
};

const sameCredit = (a: Credit, b: Credit) =>
  a.weight === b.weight && a.albumId === b.albumId && a.artistId === b.artistId;

/** Writes what changed of [settled]'s credits (the triggers move their sums), and marks them settled. */
const writeCredits = (
  db: LibraryDatabase,
  settled: ReadonlyMap<string, Settled>,
  online: readonly OnlineEntity[],
  hinted: readonly string[],
) => {
  db.transaction((tx) => {
    // Each statement compiles the credit triggers, so group the writes by kind.
    const keptOf = new Map<string, Map<string, Credit>>();
    for (const { song, ...credit } of tx.all<Credit & { song: string }>(
      sql`SELECT song, kind, entity, weight, album_id AS "albumId", artist_id AS "artistId"
        FROM play_credits WHERE song IN (SELECT value FROM json_each(${JSON.stringify([...settled.keys()])}))`,
    )) {
      let kept = keptOf.get(song);
      if (kept === undefined) keptOf.set(song, (kept = new Map()));
      kept.set(`${credit.kind}\u0000${credit.entity}`, credit);
    }
    const gone: [string, string, string][] = [];
    const added: (string | number | null)[][] = [];
    const marks: (string | number | null)[][] = [];
    for (const [song, { credits, songTrack, online: isOnline, albumHint }] of settled) {
      const kept = keptOf.get(song);
      const wanted = new Map(
        credits.map((credit) => [`${credit.kind}\u0000${credit.entity}`, credit]),
      );
      for (const [key, credit] of kept ?? []) {
        const next = wanted.get(key);
        if (next === undefined || !sameCredit(next, credit))
          gone.push([song, credit.kind, credit.entity]);
      }
      for (const [key, credit] of wanted) {
        const previous = kept?.get(key);
        if (previous === undefined || !sameCredit(previous, credit))
          added.push([
            song,
            credit.kind,
            credit.entity,
            credit.weight,
            credit.albumId,
            credit.artistId,
          ]);
      }
      marks.push([song, songTrack, isOnline ? 1 : 0, albumHint]);
    }
    if (gone.length > 0)
      tx.run(sql`DELETE FROM play_credits WHERE (song, kind, entity) IN (SELECT value ->> 0, value ->> 1,
        value ->> 2 FROM json_each(${JSON.stringify(gone)}))`);
    if (added.length > 0)
      tx.run(sql`INSERT INTO play_credits (song, kind, entity, weight, album_id, artist_id)
        SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5
        FROM json_each(${JSON.stringify(added)})`);
    // +state keeps the lookup on the song key instead of scanning every unsettled song.
    if (marks.length > 0)
      tx.run(sql`UPDATE played_songs SET state = 2, song_track = m.value ->> 1,
        online = m.value ->> 2, album_hint = m.value ->> 3
        FROM json_each(${JSON.stringify(marks)}) AS m WHERE song = m.value ->> 0 AND +state = 1`);
    for (const entity of online)
      // The latest played song crediting it names it, as Home's Recently played does.
      tx.run(sql`INSERT INTO played_entities (kind, entity, sort_key, item, played_at)
        VALUES (${entity.kind}, ${entity.entity}, ${entity.sortKey}, ${JSON.stringify(entity.item)},
          ${entity.playedAt})
        ON CONFLICT (kind, entity) DO UPDATE SET sort_key = excluded.sort_key, item = excluded.item,
          played_at = excluded.played_at
        WHERE excluded.played_at >= played_entities.played_at`);
    for (const hint of new Set(hinted))
      tx.run(sql`UPDATE played_songs SET state = 1 WHERE album_hint = ${hint} AND +state = 2`);
  });
};

export interface SettleStep {
  /** At most this many songs are summed or credited in one step. */
  readonly songs?: number;
  /** At most this many plays are seeded in one step. */
  readonly plays?: number;
  /** At most this many owed days (and their blocks) are counted again in one step. */
  readonly days?: number;
}

/**
 * One bounded piece of what the kept totals owe, as steps for work that runs
 * in slices: seed the next plays of an upgrade's history, sum a few songs'
 * days and blocks, count again the days a write to the history marked
 * owed and their blocks, or credit a few songs. When the Library changed since
 * Core's resolver was built, it builds it again first, a read or a few
 * hundred credits, artists or albums per step, and credits on the next
 * piece. Each step is one transaction at most. Returns true once nothing is
 * owed. What the startup job runs on settled turns.
 */
export function* settleKeptTotalsSteps(
  db: LibraryDatabase,
  { songs = 50, plays = 2_000, days = 200 }: SettleStep = {},
): Generator<void, boolean> {
  const kept = keptState(db);
  if (kept.seededThrough < kept.seedUntil) {
    seed(db, kept, plays);
    return false;
  }
  const unsummed = owedSongs(db, 0, songs);
  if (unsummed.length > 0) {
    sumSongs(db, unsummed);
    return false;
  }
  if (recountDays(db, days) > 0) return false;
  const uncredited = owedSongs(db, 1, songs);
  if (uncredited.length > 0 && !creditSongs(db, uncredited, builtResolver(db, kept.generation))) {
    yield;
    // Built under the generation read before it: a change meanwhile builds it again.
    yield* resolverSteps(db, kept.generation);
    return false;
  }
  return keptTotalsSettled(db);
}

/**
 * Every piece `settleKeptTotalsSteps` owes, one after another, until nothing
 * is: what the app's job runs in the scheduler's slices. Each step is one
 * transaction at most, so the app's other writes come between them; a piece
 * reads what's owed again when it starts.
 */
export function* keptTotalsSteps(
  db: LibraryDatabase,
  step: SettleStep = {},
): Generator<void, true> {
  while (!(yield* settleKeptTotalsSteps(db, step))) yield;
  return true;
}

/** `settleKeptTotalsSteps` run whole: for tests and desktop benches. */
export const settleKeptTotals = (db: LibraryDatabase, step: SettleStep = {}): boolean =>
  finishSteps(settleKeptTotalsSteps(db, step));

const keeping = new WeakSet<object>();

/** Whether [db] has the kept totals' tables: a database from before 0069 (in tests) writes plays without. */
const keepsTotals = (db: LibraryDatabase): boolean => {
  if (keeping.has(connectionOf(db))) return true;
  const found =
    db.get<{ found: number }>(
      sql`SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE name = 'kept_totals_state') AS found`,
    )!.found === 1;
  if (found) keeping.add(connectionOf(db));
  return found;
};

/** How many songs a play's write credits itself: the rest wait for the job's slices. */
const WRITE_SONGS = 8;
/** How many owed days a play's write counts itself (its own is one). */
const WRITE_DAYS = 8;
/** How many a write to many plays (a removal) counts itself at most: as many as a step of the job. */
const MOST_WRITE_DAYS = 200;

/**
 * Counts the days a play's write marked owed (and their blocks) and credits a few of
 * the songs owed (the play's among them, as a play owes little), within its
 * write, when that needs no whole-Library read. What's left, past
 * [WRITE_DAYS] and [WRITE_SONGS] or a streamed song that needs Core's
 * resolver built again, the startup job settles in its slices: the play's
 * Library change wakes it. A write to [plays] plays counts as many days, within
 * [MOST_WRITE_DAYS].
 */
export const settlePlayWrite = (db: LibraryDatabase, plays = 1): void => {
  if (!keepsTotals(db)) return;
  const kept = keptState(db);
  if (kept.seededThrough < kept.seedUntil) return;
  recountDays(db, Math.min(Math.max(plays, WRITE_DAYS), MOST_WRITE_DAYS));
  const resolver = builtResolver(db, kept.generation);
  // Without the resolver a streamed song may need it and waits (`creditSongs`): songs played
  // from a file come first.
  const songs = db
    .all<{ song: string }>(
      resolver === undefined
        ? sql`SELECT song FROM played_songs WHERE state = 1 ORDER BY video_id IS NOT NULL
          LIMIT ${WRITE_SONGS}`
        : sql`SELECT song FROM played_songs WHERE state = 1 LIMIT ${WRITE_SONGS}`,
    )
    .map((row) => row.song);
  if (songs.length > 0) creditSongs(db, songs, resolver);
};

/**
 * Which of [keys] have a counted play, from the kept counts per recording:
 * null until an upgrade's history is seeded.
 */
export const countedRecordings = (
  db: LibraryDatabase,
  keys: readonly string[],
): string[] | null => {
  if (!keepsTotals(db)) return null;
  const kept = keptState(db);
  if (kept.seededThrough < kept.seedUntil) return null;
  if (keys.length === 0) return [];
  return db
    .all<{ key: string }>(
      sql`SELECT recording_key AS key FROM played_recordings WHERE counted_plays > 0
      AND recording_key IN (SELECT value FROM json_each(${JSON.stringify(keys)}))`,
    )
    .map((row) => row.key);
};

/** A playlist's counted plays by play context id: in a window, of all time, and the latest. */
export interface KeptPlaylistPlays {
  readonly contextId: string;
  readonly recentPlays: number;
  readonly plays: number;
  readonly latestPlayAt: number | null;
}

/**
 * Each playlist play context's counted plays within [window] and of all
 * time, from the kept counts: null until an upgrade's history is seeded.
 */
export const keptPlaylistPlays = (
  db: LibraryDatabase,
  window: StatsWindow,
): KeptPlaylistPlays[] | null => {
  if (!keepsTotals(db)) return null;
  const kept = keptState(db);
  if (kept.seededThrough < kept.seedUntil) return null;
  const plan = keptTotalsPlan(window);
  const recent: SQL[] = [];
  const buckets = (span: number, from: number, to: number) =>
    sql`SELECT context_id, counted_plays FROM playlist_play_buckets
      WHERE span = ${span} AND bucket BETWEEN ${from} AND ${to}`;
  if (plan.blocks !== null) recent.push(buckets(1, plan.blocks.from, plan.blocks.to));
  for (const days of plan.days) recent.push(buckets(0, days.from, days.to));
  for (const plays of plan.plays)
    // The partial days' plays, through their start (not every playlist play through the context's index).
    recent.push(sql`SELECT context_id, 1 FROM play_events
      WHERE started_at BETWEEN ${plays.from} AND ${plays.to} AND counted AND NOT removed
        AND +context_type = 'playlist' AND context_id IS NOT NULL`);
  const inWindow =
    recent.length === 0 ? sql`SELECT NULL, 0 WHERE false` : sql.join(recent, sql` UNION ALL `);
  return db.all<KeptPlaylistPlays>(sql`WITH
    total AS (
      SELECT context_id, sum(counted_plays) AS plays, max(latest_play_at) AS latest
      FROM playlist_play_buckets WHERE span = 1 GROUP BY context_id
    ),
    recent (context_id, plays) AS (${inWindow}),
    recent_total AS (SELECT context_id, sum(plays) AS plays FROM recent GROUP BY context_id)
    SELECT total.context_id AS "contextId", coalesce(recent_total.plays, 0) AS "recentPlays",
      total.plays AS plays, total.latest AS "latestPlayAt"
    FROM total LEFT JOIN recent_total ON recent_total.context_id = total.context_id`);
};

export interface KeptTotal {
  readonly entity: string;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly latestPlayAt: number;
}

const boundOf = (limit: number | undefined): number | undefined =>
  limit === undefined || !Number.isFinite(limit) ? undefined : Math.max(0, Math.floor(limit));

/** The sums [plan] reads of every [kind] entity: its kept blocks and days, and its partial days' plays. */
export const creditedTotals = (
  db: LibraryDatabase,
  kind: CreditKind,
  plan: KeptTotalsPlan,
  limit?: number,
): KeptTotal[] => {
  const bound = boundOf(limit);
  if (bound === 0) return [];
  const totals = creditedTotalsSql(kind, plan, bound);
  return totals === null ? [] : db.all<KeptTotal>(totals);
};

/** `creditedTotals`' statement, for a reader that joins more to it; null when [plan] reads nothing. */
const creditedTotalsSql = (kind: CreditKind, plan: KeptTotalsPlan, limit?: number): SQL | null => {
  const parts: SQL[] = [];
  const kept = (span: number, from: number, to: number) =>
    sql`SELECT entity, counted_plays, listened_ms, latest_play_at FROM credited_buckets
      WHERE kind = ${kind} AND span = ${span} AND bucket BETWEEN ${from} AND ${to}`;
  if (plan.blocks !== null) parts.push(kept(1, plan.blocks.from, plan.blocks.to));
  for (const days of plan.days) parts.push(kept(0, days.from, days.to));
  for (const plays of plan.plays)
    parts.push(sql`SELECT c.entity, c.weight, c.weight * e.listened_ms, e.started_at
      FROM play_events AS e
      -- The partial days' plays lead: each finds its song's credits by key.
      CROSS JOIN play_credits AS c ON c.song = ${sql.raw(songKeySql("e"))} AND c.kind = ${kind}
      WHERE e.counted AND NOT e.removed AND e.started_at BETWEEN ${plays.from} AND ${plays.to}`);
  if (parts.length === 0) return null;
  const totals = sql`WITH totals (entity, plays, listened, latest) AS (
      ${sql.join(parts, sql` UNION ALL `)})
    SELECT entity, sum(plays) AS "countedPlays", sum(listened) AS "listenedMs",
      max(latest) AS "latestPlayAt"
    FROM totals GROUP BY entity HAVING sum(plays) > 0`;
  if (limit === undefined || (kind !== "artist" && kind !== "album")) return totals;
  const numericId = sql`ranked.entity GLOB '[0-9]*' AND ranked.entity NOT GLOB '*[^0-9]*'`;
  const eligible =
    kind === "artist"
      ? sql`
      SELECT ranked.entity AS entity, ranked."countedPlays", ranked."listenedMs", ranked."latestPlayAt"
      FROM ranked
      LEFT JOIN artists AS library_artist
        ON ${numericId} AND library_artist.id = CAST(ranked.entity AS INTEGER)
      LEFT JOIN played_entities AS online_artist
        ON NOT (${numericId}) AND online_artist.kind = 'artist' AND online_artist.entity = ranked.entity
      WHERE (
        library_artist.id IS NOT NULL
        AND (
          EXISTS (SELECT 1 FROM track_artists WHERE track_artists.artist_id = library_artist.id)
          OR EXISTS (
            SELECT 1 FROM album_artists
            JOIN tracks ON tracks.album_id = album_artists.album_id
            WHERE album_artists.artist_id = library_artist.id
          )
        )
      ) OR online_artist.entity IS NOT NULL`
      : sql`
    SELECT ranked.entity AS entity, ranked."countedPlays", ranked."listenedMs", ranked."latestPlayAt"
    FROM ranked
    LEFT JOIN albums AS library_album
      ON ${numericId} AND library_album.id = CAST(ranked.entity AS INTEGER)
    LEFT JOIN played_entities AS online_album
      ON NOT (${numericId}) AND online_album.kind = 'album' AND online_album.entity = ranked.entity
    WHERE (
      library_album.id IS NOT NULL
      AND EXISTS (SELECT 1 FROM artists WHERE artists.id = library_album.album_artist_id)
      AND EXISTS (SELECT 1 FROM tracks WHERE tracks.album_id = library_album.id)
    ) OR online_album.entity IS NOT NULL`;
  // SQLite compares text as UTF-8, Core as UTF-16. Keep the entire numeric boundary
  // tie so Core can order it by sort key and id before truncating the hydrated rows.
  return sql`WITH ranked AS (${totals}), eligible AS (${eligible}), leaders AS (
      SELECT "countedPlays", "listenedMs", "latestPlayAt" FROM eligible
      ORDER BY "countedPlays" DESC, "listenedMs" DESC, "latestPlayAt" DESC
      LIMIT ${limit}
    )
    SELECT * FROM eligible
    WHERE ("countedPlays", "listenedMs", "latestPlayAt") >= (
      SELECT * FROM leaders
      ORDER BY "countedPlays", "listenedMs", "latestPlayAt" LIMIT 1
    )`;
};

const LIBRARY_ID = /^\d+$/u;

/** The online entities of [kind] among [totals], by id: their kept sort key and item. */
const onlineEntities = <A>(db: LibraryDatabase, kind: CreditKind, totals: readonly KeptTotal[]) => {
  const ids = totals.flatMap((total) => (LIBRARY_ID.test(total.entity) ? [] : [total.entity]));
  return new Map(
    ids.length === 0
      ? []
      : db
          .all<{ entity: string; sortKey: string; item: string }>(
            sql`SELECT entity, sort_key AS "sortKey", item FROM played_entities
            WHERE kind = ${kind} AND entity IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
          )
          .map((row) => [row.entity, { sortKey: row.sortKey, item: JSON.parse(row.item) as A }]),
  );
};

const libraryIds = (totals: readonly KeptTotal[]) =>
  totals.flatMap((total) => (LIBRARY_ID.test(total.entity) ? [Number(total.entity)] : []));

/** [totals] with their items: a Library row (only while it lists), or an online one. */
const withItems = <A extends { readonly id: number | string }>(
  totals: readonly KeptTotal[],
  rows: ReadonlyMap<number, A>,
  rowSort: (row: A) => string,
  online: ReadonlyMap<string, { sortKey: string; item: A }>,
): PlayedEntityTotal<A>[] =>
  totals.flatMap((total): PlayedEntityTotal<A>[] => {
    const sums = {
      countedPlays: total.countedPlays,
      listenedMs: total.listenedMs,
      latestPlayAt: total.latestPlayAt,
    };
    if (LIBRARY_ID.test(total.entity)) {
      const row = rows.get(Number(total.entity));
      return row === undefined ? [] : [{ ...sums, id: row.id, item: row, sortKey: rowSort(row) }];
    }
    const entity = online.get(total.entity);
    return entity === undefined
      ? []
      : [{ ...sums, id: total.entity, item: entity.item, sortKey: entity.sortKey }];
  });

/** The artists [totals] sums with their rows, ranked, the first [bound] of them. */
export const rankedKeptArtists = (
  db: LibraryDatabase,
  totals: readonly KeptTotal[],
  bound = Infinity,
): PlayedEntityTotal<PlayedArtist>[] => {
  const ids = libraryIds(totals);
  const artists = withItems<PlayedArtist>(
    totals,
    new Map((ids.length === 0 ? [] : selectArtists(db, { ids })).map((row) => [row.id, row])),
    (row) => (row as ArtistRow).sort,
    onlineEntities<PlayedArtist>(db, "artist", totals),
  );
  return rankEntityPlays(artists, bound);
};

/**
 * Each album's and artist's counted plays over [window], ranked, as
 * `summedPlayedTotals` sums them from the history; without [withAlbums], no
 * albums. Null while the kept totals owe anything (`keptTotalsSettled`).
 */
export const keptPlayedTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  withAlbums: boolean,
  artistLimit?: number,
  albumLimit?: number,
): PlayedEntityTotals | null => {
  if (!keptTotalsSettled(db)) return null;
  const plan = keptTotalsPlan(window);
  const artistBound = boundOf(artistLimit);
  const artists =
    artistBound === 0
      ? []
      : rankedKeptArtists(db, creditedTotals(db, "artist", plan, artistBound), artistBound);
  const albumBound = withAlbums ? boundOf(albumLimit) : 0;
  if (albumBound === 0) return { albums: [], artists };
  const albumTotals = creditedTotals(db, "album", plan, albumBound);
  const albumIds = libraryIds(albumTotals);
  const albums = withItems<PlayedAlbum>(
    albumTotals,
    new Map(
      (albumIds.length === 0
        ? []
        : selectAlbums(
            db,
            sql`${schema.albums.id} IN (SELECT value FROM json_each(${JSON.stringify(albumIds)}))`,
          )
      ).map((row) => [row.id, row]),
    ),
    (row) => (row as AlbumRow).titleSort,
    onlineEntities<PlayedAlbum>(db, "album", albumTotals),
  );
  return {
    albums: rankEntityPlays(albums, albumBound ?? Infinity),
    artists,
  };
};

/**
 * When each of the artists [ids] had their first counted play ever, in no order, from the songs
 * credited to them (`play_credits`) and each song's first play through the plays' song index.
 * Null while the kept totals owe anything. [importsFirst]: `firstPlaySql`.
 */
export const keptArtistFirstPlays = (
  db: LibraryDatabase,
  ids: readonly (number | string)[],
  importsFirst = false,
): ArtistFirstPlay[] | null => {
  if (!keptTotalsSettled(db)) return null;
  const wanted = new Map(ids.map((id) => [String(id), id]));
  return db
    .all<{ entity: string; firstPlayAt: number }>(
      sql`SELECT entity, min(first) AS "firstPlayAt" FROM (
        SELECT c.entity,
          ${firstPlaySql(sql`CAST(substr(c.song, 3) AS integer)`, importsFirst)} AS first
        FROM play_credits AS c WHERE c.kind = 'artist'
          AND c.entity IN (SELECT value FROM json_each(${JSON.stringify([...wanted.keys()])}))
      ) WHERE first IS NOT NULL GROUP BY entity`,
    )
    .map(({ entity, firstPlayAt }) => ({ id: wanted.get(entity)!, firstPlayAt }));
};

/** Raw song sums for settled totals, before resolving display metadata. */
export const keptSongSums = (window: StatsWindow) =>
  creditedTotalsSql("song", keptTotalsPlan(window));

/**
 * Each song's counted plays over [window], in no order, as `songPlayTotals` sums them: every
 * play of the song, shown by its file or its stream (`songRankings`). Null while the kept
 * totals owe anything.
 */
export const keptSongPlayTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  limit?: number,
): SongPlayTotals[] | null => {
  if (!keptTotalsSettled(db)) return null;
  const totals = keptSongSums(window);
  if (totals === null) return [];
  // Keep every numeric tie so Core still settles the order by title and reference.
  if (limit !== undefined && Number.isSafeInteger(limit) && limit > 0) {
    const triple = sql`"countedPlays", "listenedMs", "latestPlayAt"`;
    return songRankings(
      db,
      sql`WITH t AS MATERIALIZED (${totals}),
      boundary AS MATERIALIZED (SELECT ${triple} FROM t
        ORDER BY 1 DESC, 2 DESC, 3 DESC LIMIT 1 OFFSET ${limit - 1})
      SELECT CAST(substr(entity, 3) AS integer) AS "songId", ${triple} FROM t
      WHERE NOT EXISTS (SELECT 1 FROM boundary) OR (${triple}) >= (SELECT ${triple} FROM boundary)`,
    );
  }
  return songRankings(
    db,
    sql`SELECT CAST(substr(entity, 3) AS integer) AS "songId", "countedPlays", "listenedMs",
      "latestPlayAt" FROM (${totals})`,
  );
};

/**
 * Stats' rows of counted plays over [window] per album and credited artist,
 * in no order, as `creditedPlayTotals` sums them. Null while the kept totals
 * owe anything.
 */
export const keptCreditedPlayTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
): CreditedPlayTotals[] | null => {
  if (!keptTotalsSettled(db)) return null;
  const totals = creditedTotals(db, "credit", keptTotalsPlan(window));
  if (totals.length === 0) return [];
  return db
    .all<Omit<CreditedPlayTotals, "primary"> & { primary: number }>(
      sql`WITH totals AS (
        SELECT json_extract(value, '$[0]') AS entity, json_extract(value, '$[1]') AS plays,
          json_extract(value, '$[2]') AS listened, json_extract(value, '$[3]') AS latest
        FROM json_each(${JSON.stringify(
          totals.map((total) => [
            total.entity,
            total.countedPlays,
            total.listenedMs,
            total.latestPlayAt,
          ]),
        )})
      ), rows AS (
        SELECT totals.*, CAST(substr(entity, 1, instr(entity, ':') - 1) AS integer) AS album_id,
          substr(entity, instr(entity, ':') + 1) AS rest
        FROM totals
      )
      SELECT albums.id AS "albumId", albums.title_sort AS "albumSort",
        artists.id AS "artistId", artists.sort AS "artistSort",
        CAST(substr(rows.rest, instr(rows.rest, ':') + 1) AS integer) AS "primary",
        rows.plays AS "countedPlays", rows.listened AS "listenedMs", rows.latest AS "latestPlayAt"
      FROM rows
      LEFT JOIN albums ON albums.id = rows.album_id
      JOIN artists ON artists.id = CAST(substr(rows.rest, 1, instr(rows.rest, ':') - 1) AS integer)`,
    )
    .map((row) => ({ ...row, primary: row.primary === 1 }));
};
