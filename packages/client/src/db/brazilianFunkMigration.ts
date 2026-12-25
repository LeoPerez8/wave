/**
 * Where Library › Genres files Brazilian funk (#2855, migration 0110). Stores give "Soul & Funk" and
 * "Funk" to Brazilian funk and to American soul alike, so a song under such a name is listed as
 * Brazilian funk when its other genres say so, or when another song of one of its artists does:
 *
 * - `funk_genre_names` holds what Core says of each genre's name (`funkGenres.ts`), as triggers can't
 *   ask it.
 * - `brazilian_funk_songs` holds the songs whose own genres say Brazilian funk: their tag, or the
 *   genre beside it. A song that is Brazilian funk only through its artist is never one of them, so
 *   it proves nothing about other songs and the listing can't feed itself.
 * - `brazilian_funk_artists` counts those songs per credited artist. Its rows coming and going are
 *   what moves the artist's ambiguous songs, so one more song of an artist already known moves none.
 *
 * Such a song leaves the ambiguous name, its own or the one beside it, for the outright name it also
 * has ("Funk Carioca" beside its tag), otherwise for "Brazilian Funk", the family's own name. An artist says the family and not which kind of it, so the
 * name is the same in every Library, whatever other names ("Funk Carioca", "Baile Funk") it has.
 *
 * `genre_filings` stays the one place that says where a song is listed, and `genre_order` its copy.
 */
import { readStoredGenres } from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { noteFunkGenres } from "./funkGenres.ts";

const BREAK = "\n--> statement-breakpoint\n";

/** The decision [d] is about the genres the song [t], filed under [g], has now. */
const CURRENT = "d.own IS coalesce(t.genres, g.name)";

/** Kinds of name, of [n], a row of `funk_genre_names`. */
const AMBIGUOUS = "n.ambiguous";
const OUTRIGHT = "n.brazilian AND NOT n.ambiguous";

const isNamed = (name: string, kind: string) =>
  `EXISTS (SELECT 1 FROM funk_genre_names n WHERE n.name = ${name} AND ${kind})`;
/** Whether the song [t] has a genre of [kind]: its own [g], or the one beside it. */
const hasGenre = (kind: string) => `(${isNamed("g.name", kind)}
    OR EXISTS (SELECT 1 FROM track_genre_decisions d JOIN genres k ON k.key = d.genre_key
      JOIN funk_genre_names n ON n.name = k.name AND ${kind}
      WHERE d.track_id = t.id AND ${CURRENT}))`;

/** Whether anything says that the song [t] is Brazilian funk. */
const IS_BRAZILIAN = `(EXISTS (SELECT 1 FROM brazilian_funk_songs s WHERE s.track_id = t.id)
    OR EXISTS (SELECT 1 FROM track_artists c
      JOIN brazilian_funk_artists f ON f.artist_id = c.artist_id WHERE c.track_id = t.id))`;

const ORDER_COLUMNS = `t.title_sort AS title_sort, a.sort AS artist_sort, b.title_sort AS album_sort,
    t.album_id AS album_id, coalesce(t.disc_number, 1) AS disc_number,
    coalesce(t.track_number, 9007199254740991) AS track_number, t.added_at AS added_at,
    coalesce(t.path, '') AS path`;
const ORDER_JOINS = "JOIN artists a ON a.id = t.artist_id JOIN albums b ON b.id = t.album_id";

const VIEWS = [
  // The songs whose own genres say Brazilian funk.
  `CREATE VIEW brazilian_funk_evidence AS
  SELECT t.id AS id FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id
  WHERE ${hasGenre("n.brazilian")}
    OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(t.genres) THEN t.genres END) v
      JOIN funk_genre_names n ON n.name = v.value AND n.brazilian)`,
  // The Brazilian funk songs an ambiguous name leaves unlisted, for want of an outright one.
  `CREATE VIEW brazilian_funk_unnamed AS
  SELECT t.id AS id FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id
  WHERE ${hasGenre(AMBIGUOUS)} AND ${IS_BRAZILIAN} AND NOT ${hasGenre(OUTRIGHT)}`,
  `CREATE VIEW genre_filings AS
  SELECT t.id AS id, t.genre_id AS genre_id, ${ORDER_COLUMNS}
  FROM tracks t JOIN genres g ON g.id = t.genre_id ${ORDER_JOINS}
  WHERE NOT (${isNamed("g.name", AMBIGUOUS)} AND ${IS_BRAZILIAN})
  UNION ALL
  SELECT t.id, beside.id, ${ORDER_COLUMNS}
  FROM track_genre_decisions d JOIN genres beside ON beside.key = d.genre_key
    JOIN tracks t ON t.id = d.track_id ${ORDER_JOINS} LEFT JOIN genres g ON g.id = t.genre_id
  WHERE ${CURRENT} AND beside.id IS NOT t.genre_id
    AND NOT (${isNamed("beside.name", AMBIGUOUS)} AND ${IS_BRAZILIAN})
  UNION ALL
  SELECT t.id, family.id, ${ORDER_COLUMNS}
  FROM brazilian_funk_unnamed u JOIN tracks t ON t.id = u.id ${ORDER_JOINS}
    JOIN genres family ON family.key = 'brazilian funk'`,
];

/** Whether [song] (an SQL value) has an ambiguous genre. */
const isAmbiguous = (song: string) => `EXISTS (SELECT 1 FROM tracks t
    LEFT JOIN genres g ON g.id = t.genre_id WHERE t.id = ${song} AND ${hasGenre(AMBIGUOUS)})`;

/** The songs of [artist] with an ambiguous genre. */
const ambiguousOf = (artist: string) => `SELECT t.id FROM track_artists c
    JOIN tracks t ON t.id = c.track_id LEFT JOIN genres g ON g.id = t.genre_id
    WHERE c.artist_id = ${artist} AND ${hasGenre(AMBIGUOUS)}`;

/** Makes sure the family's genre is there for those of [songs] (a query or values) listed under it. */
const nameFamily = (songs: string) => `INSERT INTO genres (key, name, sort)
    SELECT 'brazilian funk', 'Brazilian Funk', 'brazilian funk'
    WHERE EXISTS (SELECT 1 FROM brazilian_funk_unnamed u WHERE u.id IN (${songs}))
      AND NOT EXISTS (SELECT 1 FROM genres WHERE key = 'brazilian funk')`;

/** Brings the order of [songs] to their filings, touching only the genres they leave or join. */
const refiling = (songs: string): readonly string[] => [
  nameFamily(songs),
  `DELETE FROM genre_order WHERE id IN (${songs}) AND NOT EXISTS (SELECT 1 FROM genre_filings f
    WHERE f.id = genre_order.id AND f.genre_id = genre_order.genre_id)`,
  `INSERT INTO genre_order SELECT * FROM genre_filings f WHERE f.id IN (${songs})
    AND NOT EXISTS (SELECT 1 FROM genre_order o WHERE o.id = f.id AND o.genre_id = f.genre_id)`,
];
const refile = (songs: string) => `${refiling(songs).join(";\n  ")};`;

/** Brings what [songs] say of Brazilian funk up to date; their artists' songs follow. */
const readEvidence = (songs: string) => `DELETE FROM brazilian_funk_songs
    WHERE track_id IN (${songs})
      AND NOT EXISTS (SELECT 1 FROM brazilian_funk_evidence e WHERE e.id = track_id);
  INSERT INTO brazilian_funk_songs SELECT e.id FROM brazilian_funk_evidence e
    WHERE e.id IN (${songs})
      AND NOT EXISTS (SELECT 1 FROM brazilian_funk_songs s WHERE s.track_id = e.id);`;

/** Counts one more song for the artists [credits] picks: not the stand-ins, whose songs share nobody. */
const countSong = (credits: string) => `INSERT INTO brazilian_funk_artists
    SELECT c.artist_id, 1 FROM track_artists c JOIN artists a ON a.id = c.artist_id
    WHERE ${credits} AND a.key NOT IN ('unknown artist', 'various artists')
    ON CONFLICT (artist_id) DO UPDATE SET songs = songs + 1;`;

const uncountSong = (artists: string) => `UPDATE brazilian_funk_artists SET songs = songs - 1
    WHERE artist_id IN (${artists});
  DELETE FROM brazilian_funk_artists WHERE artist_id IN (${artists}) AND songs <= 0;`;

const isEvidence = (song: string) =>
  `EXISTS (SELECT 1 FROM brazilian_funk_songs WHERE track_id = ${song})`;

const creditGone = `${uncountSong(`SELECT OLD.artist_id WHERE ${isEvidence("OLD.track_id")}`)}
  ${refile("OLD.track_id")}`;
const creditCame = `${countSong(`c.track_id = NEW.track_id AND c.position = NEW.position
      AND ${isEvidence("NEW.track_id")}`)}
  ${refile("NEW.track_id")}`;

const trigger = (name: string, on: string, body: string) =>
  `CREATE TRIGGER ${name} ${on}\nBEGIN\n  ${body}\nEND`;

/** The songs of the renamed genre whose listing its name decides: a scan can rename one often. */
const RENAMED = `SELECT t.id FROM tracks t WHERE t.genre_id = NEW.id AND (
    EXISTS (SELECT 1 FROM funk_genre_names WHERE name IN (OLD.name, NEW.name))
    OR EXISTS (SELECT 1 FROM track_genre_decisions d
      WHERE d.track_id = t.id AND d.genre_key IS NOT NULL))`;

const TRIGGERS = [
  trigger(
    "brazilian_funk_song_insert",
    "AFTER INSERT ON brazilian_funk_songs",
    countSong("c.track_id = NEW.track_id"),
  ),
  trigger(
    "brazilian_funk_song_delete",
    "AFTER DELETE ON brazilian_funk_songs",
    uncountSong("SELECT artist_id FROM track_artists WHERE track_id = OLD.track_id"),
  ),
  trigger(
    "brazilian_funk_artist_insert",
    "AFTER INSERT ON brazilian_funk_artists",
    refile(ambiguousOf("NEW.artist_id")),
  ),
  trigger(
    "brazilian_funk_artist_delete",
    "AFTER DELETE ON brazilian_funk_artists",
    refile(ambiguousOf("OLD.artist_id")),
  ),
  trigger(
    "brazilian_funk_credit_insert",
    `AFTER INSERT ON track_artists
WHEN ${isEvidence("NEW.track_id")} OR ${isAmbiguous("NEW.track_id")}`,
    creditCame,
  ),
  trigger(
    "brazilian_funk_credit_delete",
    `AFTER DELETE ON track_artists
WHEN ${isEvidence("OLD.track_id")} OR ${isAmbiguous("OLD.track_id")}`,
    creditGone,
  ),
  trigger(
    "brazilian_funk_credit_update",
    `AFTER UPDATE OF track_id, artist_id ON track_artists
WHEN OLD.track_id IS NOT NEW.track_id OR OLD.artist_id IS NOT NEW.artist_id`,
    `${creditGone}\n  ${creditCame}`,
  ),
  trigger(
    "genre_order_track_insert",
    "AFTER INSERT ON tracks WHEN NEW.genre_id IS NOT NULL",
    `${readEvidence("NEW.id")}
  ${nameFamily("NEW.id")};
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE id = NEW.id;`,
  ),
  trigger(
    "genre_order_track_update",
    `AFTER UPDATE OF genre_id, genres, title_sort, artist_id, album_id, disc_number, track_number,
  added_at, path
ON tracks
WHEN OLD.genre_id IS NOT NEW.genre_id OR OLD.genres IS NOT NEW.genres
  OR OLD.title_sort IS NOT NEW.title_sort
  OR OLD.artist_id IS NOT NEW.artist_id OR OLD.album_id IS NOT NEW.album_id
  OR OLD.disc_number IS NOT NEW.disc_number OR OLD.track_number IS NOT NEW.track_number
  OR OLD.added_at IS NOT NEW.added_at OR OLD.path IS NOT NEW.path`,
    `${readEvidence("NEW.id")}
  ${nameFamily("NEW.id")};
  DELETE FROM genre_order WHERE id = OLD.id;
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE id = NEW.id;`,
  ),
  trigger(
    "genre_order_track_delete",
    "AFTER DELETE ON tracks",
    `DELETE FROM brazilian_funk_songs WHERE track_id = OLD.id;
  DELETE FROM genre_order WHERE id = OLD.id;`,
  ),
  trigger(
    "genre_order_decision_insert",
    "AFTER INSERT ON track_genre_decisions WHEN NEW.genre_key IS NOT NULL",
    `${readEvidence("NEW.track_id")}\n  ${refile("NEW.track_id")}`,
  ),
  trigger(
    "genre_order_decision_update",
    `AFTER UPDATE OF own, genre_key, genre ON track_genre_decisions
WHEN OLD.own IS NOT NEW.own OR OLD.genre_key IS NOT NEW.genre_key OR OLD.genre IS NOT NEW.genre`,
    `${readEvidence("NEW.track_id")}\n  ${refile("NEW.track_id")}`,
  ),
  trigger(
    "genre_order_decision_delete",
    "AFTER DELETE ON track_genre_decisions WHEN OLD.genre_key IS NOT NULL",
    `${readEvidence("OLD.track_id")}\n  ${refile("OLD.track_id")}`,
  ),
  trigger(
    "genre_order_own_name",
    "AFTER UPDATE OF name ON genres WHEN OLD.name IS NOT NEW.name",
    `${readEvidence(RENAMED)}\n  ${refile(RENAMED)}`,
  ),
];

/** The triggers of 0109 that ask `genre_filings`, or say what it now depends on. */
const REPLACED = [
  "genre_order_track_insert",
  "genre_order_track_update",
  "genre_order_track_delete",
  "genre_order_decision_insert",
  "genre_order_decision_update",
  "genre_order_decision_delete",
  "genre_order_own_name",
];

export const brazilianFunkSql = [
  ...REPLACED.map((name) => `DROP TRIGGER ${name}`),
  "DROP VIEW genre_filings",
  `CREATE TABLE funk_genre_names (
  name text PRIMARY KEY NOT NULL,
  brazilian integer NOT NULL,
  ambiguous integer NOT NULL
) WITHOUT ROWID`,
  "CREATE TABLE brazilian_funk_songs (track_id integer PRIMARY KEY NOT NULL)",
  `CREATE TABLE brazilian_funk_artists (
  artist_id integer PRIMARY KEY NOT NULL,
  songs integer NOT NULL
)`,
  ...VIEWS,
  ...TRIGGERS,
]
  .map((statement) => `${statement};`)
  .join(BREAK);

/** Files what the Library already holds: only its funk songs move, whatever its size. */
export const fileBrazilianFunk = (db: LibraryDatabase): void => {
  const names = db.all<{ name: string }>(sql`SELECT name FROM genres
    UNION SELECT genre FROM track_genre_decisions WHERE genre IS NOT NULL`);
  const tags = db.all<{ genres: string }>(
    sql`SELECT DISTINCT genres FROM tracks WHERE genres IS NOT NULL`,
  );
  noteFunkGenres(db, [
    "Brazilian Funk",
    ...names.map(({ name }) => name),
    ...tags.flatMap(({ genres }) => readStoredGenres(genres)),
  ]);
  db.run(sql`INSERT INTO brazilian_funk_songs SELECT id FROM brazilian_funk_evidence`);
  // Those with no known artist to have moved them.
  for (const statement of refiling("SELECT track_id FROM brazilian_funk_songs"))
    db.run(sql.raw(statement));
};
