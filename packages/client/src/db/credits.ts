/**
 * Artist credits (docs/spec.md, glossary: Artist): a track or album belongs to
 * every artist its credit names, as Core's `creditSplitter` splits it with the
 * Library's whole credits in mind. Tracks and albums keep their credit as
 * written, and the separate credits a multi-value tag gave (`artist_credits` /
 * `album_artist_credits`, null for a single one); `track_artists` /
 * `album_artists` link each credited artist in credit order, and `artist_id` /
 * `album_artist_id` hold the primary (first) one. Kept free of Expo so the
 * store tests run it against a real SQLite.
 */
import {
  creditSplitter,
  creditSplitterSteps,
  followArtistKey,
  identityKey,
  respreadDeletedSongs,
  sortKey,
  splitCredit,
} from "@wave/core";
import { sql } from "drizzle-orm";

import { refreshArtistImages } from "./artists.ts";
import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { writeSongArtists } from "./songs.ts";

/** Rows per statement (several values each), well under SQLite's limit on bound values. */
const ROWS_PER_STATEMENT = 200;

/** A track's or album's credits: one per value of its tag, usually one. */
export type Credits = readonly string[];

/** How a row's credits are stored: null for the single one it shows, else each of them. */
export const storedCredits = (credits: Credits): string | null =>
  credits.length === 1 ? null : JSON.stringify(credits);

/** A row's credits from the credit it shows and the stored ones (`storedCredits`). */
export const readCredits = (credit: string, stored: string | null): Credits =>
  stored === null ? [credit] : (JSON.parse(stored) as string[]);

/** The credits of every track (artist) and album (album artist) in the Library. */
const SELECT_CREDITS = sql`SELECT 'track' AS "kind", id AS "id", artist_credit AS "credit",
    artist_credits AS "stored" FROM tracks
  UNION ALL SELECT 'album', id, album_artist_credit, album_artist_credits FROM albums`;

interface CreditRow {
  readonly kind: "track" | "album";
  readonly id: number;
  readonly credits: Credits;
}

const creditRows = (db: LibraryDatabase): CreditRow[] =>
  db
    .all<{ kind: "track" | "album"; id: number; credit: string; stored: string | null }>(
      SELECT_CREDITS,
    )
    .map((row) => ({ kind: row.kind, id: row.id, credits: readCredits(row.credit, row.stored) }));

/** Every whole credit in the Library: the tracks' artist credits and the albums' album artist ones. */
const libraryCredits = (db: LibraryDatabase): Set<string> =>
  new Set(
    db
      .all<{ credit: string; stored: string | null }>(
        sql`SELECT DISTINCT artist_credit AS "credit", artist_credits AS "stored" FROM tracks
          UNION SELECT album_artist_credit, album_artist_credits FROM albums`,
      )
      .flatMap((row) => readCredits(row.credit, row.stored)),
  );

type Splitter = (credits: string | Credits) => readonly string[];

/**
 * The Library's whole credits and the splitter built from them (Core's
 * `creditSplitter`), kept by the store between saves: a scan reads the
 * Library's credits once, builds again only when a batch brings a credit the
 * Library didn't have, and re-files the Library at its end only when its
 * credits changed. Make one per database with `creditSplits`.
 */
export interface CreditSplits {
  /** The whole credits [split] was built from; null until the Library is first read. */
  known: Set<string> | null;
  /** A cold read verified this revision. Save it only if no edit has raced it. */
  checkedRevision?: number;
  split: Splitter;
  /**
   * Whether some links may not follow [split]: a save brought a credit others
   * split by, or this session hasn't re-filed the Library yet (a scan cut short
   * may have left it so).
   */
  stale: boolean;
  readonly build: (knownCredits: Iterable<string>) => Splitter;
  /** The Wave version whose rules clean up the Library (`libraryClean`); "" when none is given. */
  readonly release: string;
}

const unread: Splitter = () => {
  throw new Error("The Library's credits weren't read");
};

/**
 * Credit splits for one database; [build] makes a splitter (Core's `creditSplitter`), and
 * [release] is the running Wave version.
 */
export const creditSplits = (
  build: (knownCredits: Iterable<string>) => Splitter = creditSplitter,
  release = "",
): CreditSplits => ({ known: null, split: unread, stale: true, build, release });

/**
 * What a scan reads ahead of its first save (`warmCreditSplitsSteps`): the
 * Library's whole credits, each track's and album's credit, its artists, and
 * how tracks and albums are filed under them. Plain rows, so the read can
 * leave the JS thread.
 */
export interface LibraryCreditsRead {
  readonly revision: number;
  readonly verified: boolean;
  /** `creditRuleChanged`: the scan's end re-files the Library, whatever its links say. */
  readonly ruleChanged: boolean;
  readonly credits: readonly { readonly credit: string; readonly stored: string | null }[];
  readonly rows: readonly {
    readonly kind: CreditRow["kind"];
    readonly id: number;
    readonly credit: string;
    readonly stored: string | null;
  }[];
  readonly artists: readonly { readonly id: number; readonly key: string; readonly name: string }[];
  readonly trackLinks: readonly { readonly owner: number; readonly artist: number }[];
  readonly albumLinks: readonly { readonly owner: number; readonly artist: number }[];
}

const linkRows = (db: LibraryDatabase, table: LinkTable) =>
  db.all<{ owner: number; artist: number }>(
    sql`SELECT ${sql.raw(table.owner)} AS "owner", artist_id AS "artist" FROM ${sql.raw(table.links)}
      ORDER BY ${sql.raw(table.owner)}, position`,
  );

/** What `warmCreditSplitsSteps` works from. */
export const readLibraryCredits = (db: LibraryDatabase): LibraryCreditsRead => {
  const stamp = db.get<{ revision: number; verified: number | null }>(
    sql`SELECT revision, verified FROM credit_revision`,
  )!;
  const verified = stamp.verified === stamp.revision;
  return {
    revision: stamp.revision,
    verified,
    ruleChanged: stamp.verified === null,
    credits: db.all<{ credit: string; stored: string | null }>(
      sql`SELECT DISTINCT artist_credit AS "credit", artist_credits AS "stored" FROM tracks
      UNION SELECT album_artist_credit, album_artist_credits FROM albums`,
    ),
    rows: verified
      ? []
      : db.all<{ kind: CreditRow["kind"]; id: number; credit: string; stored: string | null }>(
          SELECT_CREDITS,
        ),
    artists: verified
      ? []
      : db.all<{ id: number; key: string; name: string }>(
          sql`SELECT id AS "id", key AS "key", name AS "name" FROM artists`,
        ),
    trackLinks: verified ? [] : linkRows(db, TRACKS),
    albumLinks: verified ? [] : linkRows(db, ALBUMS),
  };
};

/** Whether the Library was never filed as Core splits credits now: it's new, or the rule changed. */
export const creditRuleChanged = (db: LibraryDatabase): boolean =>
  db.get<{ due: number }>(sql`SELECT verified IS NULL AS "due" FROM credit_revision`)!.due === 1;

/** [rows] (in credit order) by what they file, a step per row. */
function* linksByOwner(
  rows: LibraryCreditsRead["trackLinks"],
): Generator<void, Map<number, number[]>> {
  const links = new Map<number, number[]>();
  for (const { owner, artist } of rows) {
    const artists = links.get(owner);
    if (artists === undefined) links.set(owner, [artist]);
    else artists.push(artist);
    yield;
  }
  return links;
}

/**
 * Whether every track and album of [read] is filed as [split] files it, under
 * artists named as `relinkCredits` would name them: then it has nothing to
 * re-file. A step per track or album.
 */
function* filedAsSplit(read: LibraryCreditsRead, split: Splitter): Generator<void, boolean> {
  const artists = new Map(read.artists.map((artist) => [artist.key, artist] as const));
  const tracks = yield* linksByOwner(read.trackLinks);
  const albums = yield* linksByOwner(read.albumLinks);
  // The name each artist is given: the first credit naming it, as `creditArtists` names it.
  const named = new Set<string>();
  for (const row of read.rows) {
    const ids: number[] = [];
    for (const name of split(readCredits(row.credit, row.stored))) {
      const key = identityKey(name);
      const artist = artists.get(key);
      if (artist === undefined) return false;
      if (!named.has(key)) {
        if (artist.name !== name) return false;
        named.add(key);
      }
      ids.push(artist.id);
    }
    if (ids.length > 0 && !sameArtists((row.kind === "track" ? tracks : albums).get(row.id), ids))
      return false;
    yield;
  }
  return true;
}

/**
 * Builds [splits]' splitter from the Library's credits ([read],
 * `readLibraryCredits`) a step at a time, so a scan's first save doesn't
 * build it in one hold, and finds whether the Library is already filed as it
 * splits: then the scan's end has nothing to re-file (`relinkCredits`).
 * Leaves [splits] as it is when a save read the credits first.
 */
export function* warmCreditSplitsSteps(
  splits: CreditSplits,
  read: LibraryCreditsRead,
): Generator<void, void> {
  if (splits.known !== null) return;
  const credits = new Set<string>();
  for (const { credit, stored } of read.credits) {
    for (const each of readCredits(credit, stored)) credits.add(each);
    yield;
  }
  const split =
    splits.build === creditSplitter ? yield* creditSplitterSteps(credits) : splits.build(credits);
  const filed = read.verified || (!read.ruleChanged && (yield* filedAsSplit(read, split)));
  if (splits.known !== null) return;
  splits.known = credits;
  splits.split = split;
  if (filed) {
    splits.stale = false;
    if (!read.verified) splits.checkedRevision = read.revision;
  }
}

/** The splitter for [credits]: the Library's whole credits and theirs. */
const splitterFor = (db: LibraryDatabase, splits: CreditSplits, credits: Credits): Splitter => {
  const known = splits.known ?? libraryCredits(db);
  const fresh = credits.filter((credit) => !known.has(credit));
  if (splits.known !== null && fresh.length === 0) return splits.split;
  for (const credit of fresh) known.add(credit);
  splits.known = known;
  splits.split = splits.build(known);
  if (fresh.length > 0) splits.stale = true;
  return splits.split;
};

const sameCredits = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((credit) => b.has(credit));

/** The ids of the artists [names] (by identity key) holds, making the missing ones. */
const artistIds = (
  db: LibraryDatabase,
  names: ReadonlyMap<string, string>,
): Map<string, number> => {
  const rows = [...names].map(([key, name]) => ({
    key,
    name,
    sort: sortKey(name),
    followKey: followArtistKey(name),
  }));
  // A row from before follow keys (#1552) takes its key the first time a save meets it.
  for (const chunk of chunks(rows, ROWS_PER_STATEMENT)) {
    db.run(sql`INSERT INTO artists (key, name, sort, follow_key) VALUES ${sql.join(
      chunk.map((row) => sql`(${row.key}, ${row.name}, ${row.sort}, ${row.followKey})`),
      sql`, `,
    )} ON CONFLICT (key) DO UPDATE SET name = excluded.name, sort = excluded.sort,
      follow_key = excluded.follow_key
      WHERE artists.name <> excluded.name OR artists.follow_key IS NULL`);
  }
  const ids = new Map<string, number>();
  for (const chunk of chunks(rows)) {
    const found = db.all<{ id: number; key: string }>(
      sql`SELECT id AS "id", key AS "key" FROM artists WHERE key IN (${sql.join(
        chunk.map((row) => sql`${row.key}`),
        sql`, `,
      )})`,
    );
    for (const row of found) ids.set(row.key, row.id);
  }
  return ids;
};

/**
 * The artists each of [credits] names, as ids in credit order (the primary
 * first), split with the Library's whole credits and [credits] in mind; the
 * artists missing from the Library are made. Run it in the transaction that
 * saves what the credits belong to.
 */
export const creditArtists = (
  db: LibraryDatabase,
  splits: CreditSplits,
  credits: readonly Credits[],
): ((credits: Credits) => number[]) => {
  const split = splitterFor(db, splits, credits.flat());
  const names = new Map<string, string>();
  const keysByCredits = new Map<string, string[]>();
  for (const each of credits) {
    const id = JSON.stringify(each);
    if (keysByCredits.has(id)) continue;
    const keys = split(each).map((name) => {
      const key = identityKey(name);
      if (!names.has(key)) names.set(key, name);
      return key;
    });
    keysByCredits.set(id, keys);
  }
  const ids = artistIds(db, names);
  return (row) => {
    const keys = keysByCredits.get(JSON.stringify(row));
    if (keys === undefined) throw new Error(`Credit not split: ${row.join(", ")}`);
    return keys.map((key) => {
      const id = ids.get(key);
      if (id === undefined) throw new Error(`Missing artist id for ${key}`);
      return id;
    });
  };
};

/** A track's or album's credited artists, in credit order. */
export interface CreditLink {
  readonly id: number;
  readonly artistIds: readonly number[];
}

interface LinkTable {
  /** The link table, the column naming what it links, and that thing's table and primary artist. */
  readonly links: string;
  readonly owner: string;
  readonly table: string;
  readonly primary: string;
}

const TRACKS: LinkTable = {
  links: "track_artists",
  owner: "track_id",
  table: "tracks",
  primary: "artist_id",
};
const ALBUMS: LinkTable = {
  links: "album_artists",
  owner: "album_id",
  table: "albums",
  primary: "album_artist_id",
};

/** The current links of [ids] (every one when undefined), in credit order. */
const currentLinks = (
  db: LibraryDatabase,
  table: LinkTable,
  ids: readonly number[] | undefined,
): Map<number, number[]> => {
  const links = sql.raw(table.links);
  const owner = sql.raw(table.owner);
  const read = (where: ReturnType<typeof sql>) =>
    db.all<{ owner: number; artist: number }>(
      sql`SELECT ${owner} AS "owner", artist_id AS "artist" FROM ${links} ${where}
        ORDER BY ${owner}, position`,
    );
  const rows =
    ids === undefined
      ? read(sql``)
      : chunks(ids).flatMap((chunk) =>
          read(
            sql`WHERE ${owner} IN (${sql.join(
              chunk.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          ),
        );
  const current = new Map<number, number[]>();
  for (const row of rows) {
    const artists = current.get(row.owner) ?? [];
    artists.push(row.artist);
    current.set(row.owner, artists);
  }
  return current;
};

const sameArtists = (a: readonly number[] | undefined, b: readonly number[]): boolean =>
  a !== undefined && a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Rewrites the links (and primary artist) of each of [links] that changed, a
 * few statements for them all rather than three each: a scan's save slice
 * files a hundred new tracks, and each statement costs the JS thread its own
 * round trip (#1436).
 */
const writeLinks = (
  db: LibraryDatabase,
  table: LinkTable,
  links: readonly CreditLink[],
  current: ReadonlyMap<number, readonly number[]>,
): void => {
  // The last link given for an id is the one it keeps.
  const changed = new Map<number, readonly number[]>();
  for (const link of links) {
    if (link.artistIds.length === 0 || sameArtists(current.get(link.id), link.artistIds)) continue;
    changed.delete(link.id);
    changed.set(link.id, link.artistIds);
  }
  if (changed.size === 0) return;
  const linkTable = sql.raw(table.links);
  const owner = sql.raw(table.owner);
  for (const ids of chunks([...changed.keys()]))
    db.run(
      sql`DELETE FROM ${linkTable} WHERE ${owner} IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  const rows = [...changed].flatMap(([id, artists]) =>
    artists.map((artist, position) => sql`(${id}, ${artist}, ${position})`),
  );
  for (const chunk of chunks(rows, ROWS_PER_STATEMENT))
    db.run(
      sql`INSERT INTO ${linkTable} (${owner}, artist_id, position) VALUES ${sql.join(chunk, sql`, `)}`,
    );
  for (const chunk of chunks([...changed], ROWS_PER_STATEMENT))
    db.run(
      sql`UPDATE ${sql.raw(table.table)} SET ${sql.raw(table.primary)} = CASE id ${sql.join(
        chunk.map(([id, artists]) => sql`WHEN ${id} THEN ${artists[0]}`),
        sql` `,
      )} END WHERE id IN (${sql.join(
        chunk.map(([id]) => sql`${id}`),
        sql`, `,
      )})`,
    );
};

/** Files tracks under their credited artists ([links]); the first is the primary artist. */
export const linkTracks = (db: LibraryDatabase, links: readonly CreditLink[]): void =>
  writeLinks(
    db,
    TRACKS,
    links,
    currentLinks(
      db,
      TRACKS,
      links.map((link) => link.id),
    ),
  );

/** Files albums under their credited album artists ([links]); the first is the one it's filed under. */
export const linkAlbums = (db: LibraryDatabase, links: readonly CreditLink[]): void =>
  writeLinks(
    db,
    ALBUMS,
    links,
    currentLinks(
      db,
      ALBUMS,
      links.map((link) => link.id),
    ),
  );

/** Whether an artist is credited anywhere (or still primary somewhere). */
const LINKED = sql`(id IN (SELECT artist_id FROM track_artists)
  OR id IN (SELECT artist_id FROM album_artists)
  OR id IN (SELECT artist_id FROM tracks)
  OR id IN (SELECT album_artist_id FROM albums))`;

/** An artist something is still credited to, by index, for [candidates]' few rows. */
const LINKED_ROW = sql`(EXISTS (SELECT 1 FROM track_artists WHERE artist_id = artists.id)
  OR EXISTS (SELECT 1 FROM album_artists WHERE artist_id = artists.id)
  OR EXISTS (SELECT 1 FROM tracks WHERE artist_id = artists.id)
  OR EXISTS (SELECT 1 FROM albums WHERE album_artist_id = artists.id))`;

/**
 * Deletes the artists nothing is credited to any more; with [candidates], only
 * those of them (the artists a tag edit's songs were credited to). Plays of
 * deleted songs that counted for such an artist count for the artists Core's
 * `respreadDeletedSongs` hands them to instead.
 */
const pruneArtists = (
  db: LibraryDatabase,
  split: Splitter,
  candidates?: readonly number[],
): void => {
  if (candidates?.length === 0) return;
  const pruned = db.all<{ id: number; name: string }>(
    candidates === undefined
      ? sql`SELECT id AS "id", name AS "name" FROM artists WHERE NOT ${LINKED}`
      : sql`SELECT id AS "id", name AS "name" FROM artists
          WHERE id IN (${sql.join(
            candidates.map((id) => sql`${id}`),
            sql`, `,
          )}) AND NOT ${LINKED_ROW}`,
  );
  if (pruned.length === 0) return;
  const staying = new Map(
    db
      .all<{ id: number; key: string }>(
        sql`SELECT id AS "id", key AS "key" FROM artists WHERE ${LINKED}`,
      )
      .map((row) => [row.key, row.id] as const),
  );
  // The songs crediting a pruned artist, with every artist each credits (by key: an artist
  // out of the Library keeps its place under a stand-in id, for when it comes back).
  const deletedSongs = new Map<number, number[]>();
  const byId = new Map<number, { key: string; name: string }>();
  const rows = db.all<{ song: number; key: string; name: string; artist: number | null }>(
    sql`SELECT c.song_id AS "song", c.artist_key AS "key", coalesce(a.name, c.name) AS "name",
        a.id AS "artist"
      FROM song_artists AS c LEFT JOIN artists AS a ON a.key = c.artist_key
      WHERE c.song_id IN (SELECT p.song_id FROM song_artists AS p
        WHERE p.artist_key IN (SELECT key FROM artists WHERE NOT ${LINKED}))
      ORDER BY c.song_id, c.position`,
  );
  let standIn = 0;
  for (const row of rows) {
    const id = row.artist ?? --standIn;
    byId.set(id, { key: row.key, name: row.name });
    const artists = deletedSongs.get(row.song) ?? [];
    artists.push(id);
    deletedSongs.set(row.song, artists);
  }
  const changed = respreadDeletedSongs({
    pruned,
    staying,
    deletedSongs,
    split,
  });
  if (changed.size > 0) {
    const keys = new Map(
      db
        .all<{ id: number; key: string; name: string }>(
          sql`SELECT id AS "id", key AS "key", name AS "name" FROM artists WHERE ${LINKED}`,
        )
        .map((row) => [row.id, { key: row.key, name: row.name }] as const),
    );
    for (const [song, artists] of changed)
      writeSongArtists(
        db,
        song,
        artists.flatMap((artist) => keys.get(artist) ?? byId.get(artist) ?? []),
      );
  }
  // Their deleted songs' links go with them.
  if (candidates === undefined) db.run(sql`DELETE FROM artists WHERE NOT ${LINKED}`);
  else
    db.run(
      sql`DELETE FROM artists WHERE id IN (${sql.join(
        pruned.map((artist) => sql`${artist.id}`),
        sql`, `,
      )})`,
    );
};

/**
 * Deletes those of [candidates] (the artists a tag edit's songs were credited
 * to before it) nothing is credited to any more, when the edit left the
 * Library's whole credits as they were; false, deleting nothing, when it
 * didn't (a credit came or went: `relinkCredits` splits them all again).
 */
export const pruneCandidateArtists = (
  db: LibraryDatabase,
  splits: CreditSplits,
  candidates: readonly number[],
): boolean => {
  if (splits.known === null || splits.stale) return false;
  pruneArtists(db, splits.split, candidates);
  return true;
};

/**
 * Splits every credit in the Library again and re-files what changed, when
 * the Library's whole credits changed since it last did (a new or gone whole
 * credit can change how others split) or a save left links behind; then
 * deletes the artists left with no songs. Run it in the transaction that
 * changed the Library's credits (a scan's end, deleting songs).
 */
export const relinkCredits = (db: LibraryDatabase, splits: CreditSplits): void => {
  const current = libraryCredits(db);
  if (splits.known === null || !sameCredits(splits.known, current)) {
    splits.known = current;
    splits.split = splits.build(current);
    splits.stale = true;
  }
  const refiling = splits.stale;
  if (refiling) {
    relinkAll(db, splits);
    splitDeletedLists(db);
  }
  pruneArtists(db, splits.split);
  if (refiling) db.run(sql`UPDATE credit_revision SET verified = revision`);
  else if (splits.checkedRevision !== undefined)
    db.run(
      sql`UPDATE credit_revision SET verified = revision WHERE revision = ${splits.checkedRevision}`,
    );
  delete splits.checkedRevision;
};

/**
 * Files deleted songs that credit a list of artists as one artist, from before lists always split
 * (0112), under each of them: no artist will come back by the list's name to take their plays.
 */
const splitDeletedLists = (db: LibraryDatabase): void => {
  const left = db.all<{ key: string; name: string }>(
    sql`SELECT DISTINCT artist_key AS "key", name AS "name" FROM song_artists
      WHERE artist_key NOT IN (SELECT key FROM artists)`,
  );
  const named = new Map(
    left.flatMap(({ key, name }) => {
      const names = splitCredit(name, [name]);
      return names.length > 1 ? [[key, names] as const] : [];
    }),
  );
  for (const [list] of named) {
    const songs = db.all<{ song: number }>(
      sql`SELECT song_id AS "song" FROM song_artists WHERE artist_key = ${list}`,
    );
    for (const { song } of songs) {
      const artists = db.all<{ key: string; name: string }>(
        sql`SELECT artist_key AS "key", name AS "name" FROM song_artists
          WHERE song_id = ${song} ORDER BY position`,
      );
      const split = artists.flatMap(({ key, name }) => named.get(key) ?? [name]);
      writeSongArtists(
        db,
        song,
        [...new Map(split.map((name) => [identityKey(name), name]))].map(([key, name]) => ({
          key,
          name,
        })),
      );
    }
  }
};

/** Splits every credit in the Library and re-files what changed. */
const relinkAll = (db: LibraryDatabase, splits: CreditSplits): void => {
  const rows = creditRows(db);
  const credited = creditArtists(
    db,
    splits,
    rows.map((row) => row.credits),
  );
  const links = (kind: CreditRow["kind"]): CreditLink[] =>
    rows
      .filter((row) => row.kind === kind)
      .map((row) => ({ id: row.id, artistIds: credited(row.credits) }));
  writeLinks(db, TRACKS, links("track"), currentLinks(db, TRACKS, undefined));
  writeLinks(db, ALBUMS, links("album"), currentLinks(db, ALBUMS, undefined));
  splits.stale = false;
};

/**
 * Splits the Library's credits when some track or album isn't linked to its
 * artists yet: once, after the upgrade that brought credits in (migration
 * 0012), so the Library is re-filed without a rescan. The artists it brings
 * in get their image at once.
 */
export const relinkCreditsIfUnlinked = (db: LibraryDatabase, splits: CreditSplits): void => {
  const unlinked = db.get<{ unlinked: number }>(sql`SELECT
    EXISTS (SELECT 1 FROM tracks WHERE id NOT IN (SELECT track_id FROM track_artists))
    OR EXISTS (SELECT 1 FROM albums WHERE id NOT IN (SELECT album_id FROM album_artists))
    AS "unlinked"`)!;
  if (!unlinked.unlinked) return;
  db.transaction((tx) => {
    splits.stale = true;
    relinkCredits(tx, splits);
    refreshArtistImages(tx);
  });
};
