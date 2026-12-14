import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pilotDir } from "./io.ts";
import { loadDeezer } from "./deezer-cache.ts";
import { auditCodes, desktopSupport, uniqueReferences, type Reference } from "./code-audit.ts";
import type { Lookup } from "./profile-coverage.ts";
import type { LibraryCopy } from "./library-baseline.ts";

function extract<T>(file: string): T[] {
  return readFileSync(join(pilotDir(), "open-check", file + ".jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
interface Recording {
  rid: number;
  mbid: string;
  title: string;
  credit: string;
  duration: number | null;
}
function references() {
  const benchmark = extract<Recording & { album: string; codes: string[] | null }>("benchmark");
  const candidates = extract<Recording & { id: number }>("candidates");
  const keys = new Set(extract<{ id: number }>("keys").map((x) => x.id));
  const editions = extract<{ rid: number; rel: number; album: string }>("editions");
  const albums = new Map(editions.sort((a, b) => b.rel - a.rel).map((x) => [x.rid, x.album]));
  const codes = Map.groupBy(extract<{ rid: number; code: string }>("codes"), (x) => x.rid);
  const ids = new Map(benchmark.map((x) => [x.rid, x.mbid]));
  const rows: Reference[] = [];
  function add(row: Recording, source: string, album: string | null, code: string) {
    rows.push({
      source,
      rid: row.rid,
      title: row.title,
      credit: row.credit,
      durationMs: row.duration,
      album,
      code,
    });
  }
  for (const row of benchmark)
    for (const code of row.codes ?? []) add(row, "benchmark", row.album, code);
  for (const row of candidates) {
    if (!keys.has(row.id) || (ids.has(row.rid) && ids.get(row.rid) !== row.mbid))
      throw Error("Inconsistent recording extracts");
    for (const { code } of codes.get(row.rid) ?? [])
      add(row, "candidate", albums.get(row.rid) ?? null, code);
    codes.delete(row.rid);
  }
  if (codes.size) throw Error("Unlinked codes");
  return uniqueReferences(rows);
}

export function measureCodes(copies: LibraryCopy[], ids: (string | undefined)[], rows: Lookup[]) {
  const refs = references();
  const tracks = [
    ...loadDeezer("deezer-check/cache/search"),
    ...loadDeezer("more-sources/cache/api.deezer.com"),
  ].flat();
  const catalog = Array.from(Map.groupBy(tracks, (x) => x.id).values(), (group) => ({
    ...group[0]!,
    code: group[0]!.isrc,
  }));
  return {
    tracks: catalog.length,
    benchmark: auditCodes(
      refs.filter((x) => x.source === "benchmark"),
      catalog,
    ),
    candidate: auditCodes(
      refs.filter((x) => x.source === "candidate"),
      catalog,
    ),
    desktop: desktopSupport(copies, ids, rows, refs),
  };
}
