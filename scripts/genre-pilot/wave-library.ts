/**
 * Reads a Wave device's Library for the profile baseline (#2152): the Desktop database, or a copy
 * of a phone's (both share the Library schema). Read only; nothing it returns leaves the machine
 * except through the aggregate in `library-baseline.ts`.
 */
import type { DatabaseSync } from "node:sqlite";
import { GENRE_FAMILIES, songStyles } from "../../packages/core/src/index.ts";
import {
  PROFILE_FIELDS,
  type FieldState,
  type LibraryCopy,
  type ProfileField,
} from "./library-baseline.ts";

/** A path as both a journal and a Library store it, so Windows separators and case agree. */
const comparablePath = (path: string): string =>
  /^[A-Za-z]:[\\/]/.test(path) ? path.replaceAll("\\", "/").toLowerCase() : path;

/**
 * The file paths a download journal (Kotlin's `DurableDownloads`, a Java-serialized map) names:
 * its target and saved paths. Read from the stream's string records (TC_STRING, 0x74, and
 * TC_LONGSTRING, 0x7C) without parsing the object graph; a string that isn't an absolute path is
 * skipped. A file the journal names is one Wave downloaded.
 */
export const downloadJournalPaths = (bytes: Uint8Array): Set<string> => {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const paths = new Set<string>();
  for (let at = 0; at < buffer.length - 3; at++) {
    const tag = buffer[at];
    if (tag !== 0x74 && tag !== 0x7c) continue;
    const header = tag === 0x74 ? 3 : 9;
    if (at + header > buffer.length) continue;
    const length =
      tag === 0x74 ? buffer.readUInt16BE(at + 1) : Number(buffer.readBigUInt64BE(at + 1));
    const end = at + header + length;
    if (length === 0 || end > buffer.length) continue;
    const text = buffer.toString("utf8", at + header, end);
    if (/^([A-Za-z]:[\\/]|\/)[^\p{Cc}]+$/u.test(text) && !text.includes("�")) {
      paths.add(comparablePath(text));
      at = end - 1;
    }
  }
  return paths;
};

const FAMILY_KEYS = new Set(GENRE_FAMILIES.map((family) => family.key));
const FEATURE_COLUMNS = ["energy", "valence", "acousticness", "mode"] as const;

const hasTable = (db: DatabaseSync, name: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
  undefined;

const parseGenres = (json: string | null): string[] | null => {
  if (json === null || json === "") return null;
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
  } catch {
    return null;
  }
};

interface TrackRow {
  readonly id: number;
  readonly path: string | null;
  readonly video_id: string | null;
  readonly title: string;
  readonly artist_credit: string | null;
  readonly album: string | null;
  readonly duration_ms: number | null;
  readonly genre: string | null;
  readonly genres: string | null;
}

/**
 * [db]'s Library as baseline copies, one per Track. A Track with a file is a download when
 * [journalPaths] names its path and an import when it doesn't; with no journal its source can't be
 * told ("file"). A Track without a file on this device (a missing song) is a saved stream. Its tag's
 * specific styles (Core's `songStyles`, families aside) are its `library-tag` claim. Sound fields
 * come from the phone's ReccoBeats caches (current file ISRC or video id): a cached row's empty field
 * is a miss, a Track without a row stays unknown, and without either table there is no cache.
 */
export const readWaveLibrary = (
  db: DatabaseSync,
  journalPaths: ReadonlySet<string> | null,
): { copies: LibraryCopy[]; featureCache: boolean } => {
  const fileCache = hasTable(db, "dj_library_mood_features");
  const videoCache = hasTable(db, "dj_mood_features");
  const features = new Map<number, Record<string, number | null>>();
  const profiles = hasTable(db, "sound_profiles");
  if (profiles) {
    for (const row of db
      .prepare(
        `SELECT id, failures, ${PROFILE_FIELDS.map(
          (field) => `json_extract(evidence,'$.${field}.value') AS "${field}"`,
        ).join(",")}
      FROM library_sound_identity JOIN sound_profiles USING(recording)`,
      )
      .all() as Record<string, number | null>[])
      features.set(row.id!, row);
    for (const row of db.prepare("SELECT * FROM library_video_sound").all() as Record<
      string,
      number | null
    >[])
      features.set(row.id!, { ...features.get(row.id!), ...row });
  } else if (fileCache)
    for (const row of db
      .prepare(
        `SELECT track_id, ${FEATURE_COLUMNS.join(", ")} FROM dj_library_mood_features f
        JOIN tracks t ON t.id = f.track_id AND t.isrc = f.isrc`,
      )
      .all() as Record<string, number | null>[])
      features.set(row.track_id!, row);

  if (!profiles && videoCache)
    for (const row of db
      .prepare(
        `SELECT t.id AS track_id, ${FEATURE_COLUMNS.join(", ")} FROM dj_mood_features f
        JOIN tracks t ON t.video_id = f.video_id WHERE t.video_id <> ''`,
      )
      .all() as Record<string, number | null>[]) {
      // DJ prefers a video hit. A video miss cannot displace a file hit.
      if (row.energy != null || !features.has(row.track_id!)) features.set(row.track_id!, row);
    }

  const rows = db
    .prepare(
      `SELECT t.id, t.path, t.video_id, t.title, t.artist_credit, a.title AS album, t.duration_ms,
              g.name AS genre, t.genres
         FROM tracks t
         LEFT JOIN albums a ON a.id = t.album_id
         LEFT JOIN genres g ON g.id = t.genre_id
        ORDER BY t.id`,
    )
    .all() as unknown as TrackRow[];

  const copies = rows.map((row): LibraryCopy => {
    const source =
      row.path === null || row.path === ""
        ? "saved-stream"
        : journalPaths === null
          ? "file"
          : journalPaths.has(comparablePath(row.path))
            ? "download"
            : "import";
    const styles = songStyles({ genre: row.genre, genres: parseGenres(row.genres) }).filter(
      (style) => !FAMILY_KEYS.has(style),
    );
    const cached = features.get(row.id);
    const fields: Partial<Record<ProfileField, number>> = {};
    const states: Partial<Record<ProfileField, FieldState>> = {};
    if (cached !== undefined)
      for (const column of profiles && cached.failures != null ? PROFILE_FIELDS : FEATURE_COLUMNS) {
        const value = cached[column];
        if (typeof value === "number") fields[column] = value;
        else states[column] = cached.failures ? "pending" : "miss";
      }
    return {
      videoId: row.video_id === "" ? null : row.video_id,
      title: row.title,
      credit: row.artist_credit ?? "",
      album: row.album === "" ? null : row.album,
      durationMs: row.duration_ms !== null && row.duration_ms > 0 ? row.duration_ms : null,
      genre: row.genre === "" ? null : row.genre,
      source,
      styleClaims: styles.length > 0 ? [{ origin: "library-tag", styles }] : [],
      ...(Object.keys(fields).length > 0 ? { fields } : {}),
      ...(Object.keys(states).length > 0 ? { states } : {}),
    };
  });
  return { copies, featureCache: profiles || fileCache || videoCache };
};
