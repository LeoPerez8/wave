// Local only. Never print provider rows, identities, paths or session keys.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pilotDir } from "./io.ts";
import { auditAlternatives, independentPages } from "./profile-coverage.ts";

const dir = pilotDir();
const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
interface Release {
  id: number;
  title: string;
  artist: { name: string };
  album: { title: string };
  duration: number;
  isrc?: string;
}
const load = (cache: string) =>
  readdirSync(join(dir, cache))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => {
      const rows: Release[] = read(join(cache, file)).body.data ?? [];
      if (rows.length && !rows[0]?.artist) return [];
      return rows.map((row) => ({
        id: String(row.id),
        title: row.title,
        credit: row.artist.name,
        album: row.album.title,
        durationMs: row.duration * 1000,
        source: "deezer",
        isrc: row.isrc ?? null,
        videoId: null,
        musicBrainzRecordingId: null,
      }));
    });
const development = load("deezer-check/cache/search");
const verification = independentPages(
  development,
  load("more-sources/cache/api.deezer.com").filter((page) => page.length),
);
for (const pages of [development, verification])
  console.log(
    JSON.stringify({
      pages: pages.length,
      core: auditAlternatives(pages),
      strict: auditAlternatives(pages, true),
    }),
  );
