/** Private, offline research. Emit aggregate potential only, never update captures. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pilotDir } from "./io.ts";
import { readWaveLibrary, downloadJournalPaths } from "./wave-library.ts";
import { directReach } from "./direct-reach.ts";
import { genrePilotBaseline, strictRecordingIdentity } from "../../packages/core/src/index.ts";

const root = join(process.env.APPDATA!, "Wave");
const dir = join(pilotDir(), "2159-direct");
const db = new DatabaseSync(join(root, "wave.db"), { readOnly: true });
db.exec("BEGIN");
const { copies } = readWaveLibrary(
  db,
  downloadJournalPaths(readFileSync(join(root, "kotlin", "download-jobs-v1"))),
);
const ids = db.prepare("select id from tracks order by id").all();
db.close();
const targets = new Set<string>();
const local = new Map<string, string>();
for (const g of genrePilotBaseline(copies, strictRecordingIdentity).recordings) {
  if (g.status !== "identified") continue;
  const videos = new Set(g.copies.flatMap((i) => copies[i]?.videoId ?? []));
  if (videos.size !== 1) continue;
  const video = [...videos][0]!;
  targets.add(video);
  for (const i of g.copies) local.set(String(ids[i]!.id), video);
}
const lines = (file: string) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const video = (id: string) => (id.startsWith("yt:") ? id.slice(3) : (local.get(id) ?? null));
const seen = new Set<string>();
const orders: (string | null)[][] = [];
for (const row of lines(join(root, "queue-captures", "development.jsonl"))) {
  if (
    row.version !== 1 ||
    row.phase !== "start" ||
    row.cohort !== "development" ||
    row.settings.silent !== true ||
    seen.has(row.sessionId)
  )
    throw Error("Expected distinct silent development starts");
  seen.add(row.sessionId);
  const seed = row.session.seedVideoIds[0];
  if (!seed || seed !== video(row.seed.id)) throw Error("Library seed changed");
  for (const c of row.candidates) {
    const id = video(c.trackId);
    if (id) targets.add(id);
  }
  orders.push([seed, ...row.accepted.map(video)]);
}
if (process.argv.includes("--targets")) {
  writeFileSync(join(dir, "targets.json"), JSON.stringify([...targets]), { mode: 0o600 });
} else {
  const links = new Map<string, string>(
    Object.entries(JSON.parse(readFileSync(join(dir, "direct-private.json"), "utf8"))),
  );
  const pages = lines(join(dir, "feature-pages.jsonl"));
  console.log(
    JSON.stringify({
      sessions: seen.size,
      requests: pages.length,
      ...directReach(copies, orders, links, pages),
    }),
  );
}
