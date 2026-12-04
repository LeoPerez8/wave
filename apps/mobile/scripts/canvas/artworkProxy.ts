import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { findSongCover } from "@wave/client/artworkLookup";
import { UNKNOWN_ALBUM, type SongLookup } from "@wave/core";

const PREFIX = "/canvas/artwork/album/";
const MAX_BYTES = 8 * 1024 * 1024;

/** Only Library identities cross this endpoint; the shared lookup chooses the provider URL. */
export const createArtworkProxy = (options: {
  snapshot: string;
  directory: string;
  fetch?: typeof globalThis.fetch;
}) => {
  const fetch = options.fetch ?? globalThis.fetch;
  const pending = new Map<string, Promise<Buffer | null>>();
  const missed = new Map<string, number>();
  // A shelf can mount many covers at once. Keep provider traffic small.
  let active = 0;
  const waiting: (() => void)[] = [];
  const lookup = async (songs: SongLookup[], file: string): Promise<Buffer | null> => {
    if (active >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      const signal = AbortSignal.timeout(30_000);
      for (const song of songs) {
        const cover = await findSongCover(song, signal, fetch);
        if (cover === null) continue;
        const response = await fetch(cover.largeUrl, { signal, redirect: "error" });
        if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES)
          throw new Error("Cover download failed");
        const chunks: Uint8Array[] = [];
        let length = 0;
        if (!response.body) throw new Error("Empty cover");
        for await (const chunk of response.body) {
          length += chunk.length;
          if (length > MAX_BYTES) throw new Error("Cover is too large");
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        if (imageType(bytes) === null) throw new Error("Invalid cover image");
        await mkdir(options.directory, { recursive: true });
        await writeFile(`${file}.tmp`, bytes);
        await rename(`${file}.tmp`, file);
        return bytes;
      }
      return null;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };

  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/canvas/artwork/")) return next();
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const id = url.pathname.slice(PREFIX.length);
    if (!url.pathname.startsWith(PREFIX) || !/^[1-9]\d*$/.test(id) || url.search !== "") {
      res.writeHead(400).end();
      return;
    }
    try {
      // Open per request so refreshing canvas:snapshot never leaves a stale SQLite connection.
      const db = new DatabaseSync(options.snapshot, { readOnly: true });
      let songs: SongLookup[];
      try {
        songs = db
          .prepare(
            `SELECT t.title, t.artist_credit AS artist, a.title AS album,
          t.duration_ms AS durationMs FROM tracks t JOIN albums a ON a.id = t.album_id
          WHERE a.id = ? ORDER BY t.id LIMIT 3`,
          )
          .all(id) as unknown as SongLookup[];
      } finally {
        db.close();
      }
      songs = songs.map((song) => ({
        ...song,
        album: song.album === UNKNOWN_ALBUM ? null : song.album,
      }));
      if (songs.length === 0) {
        res.writeHead(404).end();
        return;
      }
      // Metadata, rather than snapshot row ids, keeps the cache valid after a fresh snapshot.
      const key = createHash("sha256").update(JSON.stringify(songs)).digest("hex");
      const file = join(options.directory, `${key}.image`);
      let bytes: Buffer | null = await readFile(file).catch(() => null);
      if (bytes === null && (missed.get(key) ?? 0) < Date.now()) {
        let job = pending.get(key);
        if (!job) {
          job = lookup(songs, file)
            .catch(() => {
              missed.set(key, Date.now() + 60_000);
              return null;
            })
            .finally(() => pending.delete(key));
          pending.set(key, job);
        }
        bytes = await job;
        if (bytes === null) missed.set(key, Date.now() + 60_000);
      }
      const type = bytes === null ? null : imageType(bytes);
      if (bytes === null || type === null) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": type,
        "Content-Length": bytes.length,
        "X-Content-Type-Options": "nosniff",
      });
      res.end(req.method === "HEAD" ? undefined : bytes);
    } catch {
      // A failed lookup leaves the app's placeholder, never a developer overlay.
      res.writeHead(502).end();
    }
  };
};

const imageType = (bytes: Buffer): string | null => {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP")
    return "image/webp";
  return null;
};
