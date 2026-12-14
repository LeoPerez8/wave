// Aggregate a fixed prefix of completed private lookup rows, including missed searches.
import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pilotDir, readFrozenSample } from "./io.ts";
import { readWaveLibrary, downloadJournalPaths } from "./wave-library.ts";
import { provisionalReach, type Lookup } from "./profile-coverage.ts";

import { pageProfiles } from "./direct-reach.ts";
import { radioStudy, studyProfiles } from "./radio-study.ts";
import { candidateGroups, candidateReach } from "./candidate-reach.ts";
import { measureCodes } from "./measure-code-audit.ts";
const dir = pilotDir();
const read = (name: string) => readFileSync(join(dir, name), "utf8");
function prefix(name: string, size: number) {
  const lines = read(name).split("\n").slice(0, -1);
  if (lines.length < size) throw Error("Incomplete research log");
  return lines.slice(0, size).map((line) => JSON.parse(line) as Lookup);
}
const rows = [
  ...prefix("2155/references.jsonl", 679),
  ...prefix("pc-fix-2151/profiles.jsonl", process.argv.includes("--interim") ? 1502 : 1895),
];
interface FileRow {
  id: string;
  path: string;
  title: string;
  artist: string;
  duration_seconds: number;
}
const manifest: FileRow[] = JSON.parse(read("2155/manifest.json")).tracks;
const canonical = (path: string) => normalize(path).toLowerCase();
const files = new Map(manifest.map((row) => [canonical(row.path), row]));
const root = join(process.env.APPDATA!, "Wave");
const journal = downloadJournalPaths(readFileSync(join(root, "kotlin", "download-jobs-v1")));
const db = new DatabaseSync(join(root, "wave.db"), { readOnly: true });
db.exec("BEGIN");
const { copies, featureCache } = readWaveLibrary(db, journal);
const tracks = db.prepare("SELECT id, path FROM tracks ORDER BY id").all();
db.close();
const ids = copies.map((copy, i) => {
  const row = tracks[i]!;
  const file = row.path ? files.get(canonical(String(row.path))) : undefined;
  if (file && file.title === copy.title && file.artist === copy.credit)
    return Math.round(file.duration_seconds * 1000) === copy.durationMs ? file.id : undefined;
  return "desktop-" + String(row.id);
});
const comparison = process.argv.includes("--compare-radio");
const radio = comparison || process.argv.includes("--radio");
if (radio || process.argv.includes("--candidates")) {
  const lines = (file: string) =>
    read(
      "2159-direct/" +
        (comparison && file !== "gap-check" ? "all-candidates/" : "") +
        file +
        ".jsonl",
    )
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const retries = radio || process.argv.includes("--retries") ? lines("gap-check") : [];
  const pages = ["feature-pages", "expanded-features"];
  if (radio) pages.push("stream-features");
  const profiles =
    radio || process.argv.includes("--signals") ? pageProfiles(pages.flatMap(lines)) : undefined;
  if (radio && profiles) {
    const local = new Map<string, string>();
    const evidence = lines("stream-check");
    for (const { indices, codes } of candidateGroups(copies, ids, rows, retries).candidates) {
      const videos = new Set(indices.flatMap((i) => copies[i]!.videoId ?? []));
      if (videos.size !== 1) continue;
      const id = [...videos][0]!;
      evidence.push({ id, codes: [...codes] });
      for (const i of indices) local.set(String(tracks[i]!.id), id);
    }
    const direct = new Map<string, string>(
      Object.entries(JSON.parse(read("2159-direct/direct-private.json"))),
    );
    const resolve = studyProfiles(profiles, direct, evidence);
    const data = readFileSync(join(root, "queue-captures", "development.jsonl"), "utf8");
    if (comparison) {
      const { compareRadio } = await import("./compare-radio.ts");
      compareRadio(
        join(dir, "2159-direct"),
        process.argv.includes("--with-history"),
        data,
        local,
        resolve,
      );
      process.exit(0);
    }
    const all = radioStudy(data, local, resolve);
    const starts = data.trim().split("\n").filter(Boolean);
    const groups = [];
    for (let at = 0; at < starts.length; at += 25) {
      groups.push(radioStudy(starts.slice(at, at + 25).join("\n"), local, resolve));
    }
    console.log(JSON.stringify({ all, groups }));
    process.exit(0);
  }
  console.log(JSON.stringify(candidateReach(copies, ids, rows, retries, profiles)));
  process.exit(0);
}
const before = new DatabaseSync(join(dir, "pc-fix-2151/before.db"), { readOnly: true });
const original = readWaveLibrary(before, journal).copies;
const originalTracks = before.prepare("SELECT id FROM tracks ORDER BY id").all();
before.close();
const currentIndex = new Map(tracks.map((row, index) => [row.id, index]));
const originalIds = original.map((copy, i) => {
  const index = currentIndex.get(originalTracks[i]!.id);
  if (index === undefined) return undefined;
  const current = copies[index]!;
  return current.videoId === copy.videoId &&
    current.title === copy.title &&
    current.credit === copy.credit &&
    current.album === copy.album &&
    current.durationMs === copy.durationMs
    ? ids[index]
    : undefined;
});
const frozen = readFrozenSample(dir).copies.map((copy) => ({
  ...copy,
  source: "unknown" as const,
}));
// A crosswalk for measuring potential reach only. Avoid ambiguous and changed uploads.
const key = (copy: (typeof copies)[number]) =>
  JSON.stringify([copy.videoId, copy.title, copy.credit, copy.durationMs, copy.album]);
const links = new Map<string, string | undefined>();
copies.forEach((copy, i) => {
  if (copy.videoId) links.set(key(copy), links.has(key(copy)) ? undefined : ids[i]);
});
const orders: { batches: { recordings: string[] }[] }[] = JSON.parse(
  read("radio-baseline-orders.json"),
);
const sessions = orders.map((session) => session.batches.map((batch) => batch.recordings));
console.log(
  JSON.stringify({
    codeAudit: process.argv.includes("--codes") ? measureCodes(copies, ids, rows) : undefined,
    rows: rows.length,
    repeated: rows.length - new Set(rows.map((row) => row.id)).size,
    featureLookups: rows.filter((row) => row.matchedRows > 0).length,
    multiple: rows.filter((row) => row.matchedRows > 1).length,
    featureCache,
    beforeFix: provisionalReach(original, originalIds, rows, []),
    desktop: provisionalReach(copies, ids, rows, []),
    frozen: provisionalReach(
      frozen,
      frozen.map((copy) => links.get(key(copy))),
      rows,
      sessions,
    ),
  }),
);
