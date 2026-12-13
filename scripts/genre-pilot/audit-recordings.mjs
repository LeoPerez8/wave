// Offline repeated-upload audit. Only emit aggregate counts, never the private rows.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  recordingVersionMarkers,
  resolveRecordingCandidate,
} from "../../packages/core/src/index.ts";

const frozen = JSON.parse(
  readFileSync(join(homedir(), ".wave", "genre-pilot", "frozen-sample.json"), "utf8"),
);
if (frozen.columns.join(",") !== "videoId,title,credit,album,durationMs,genre")
  throw new Error("Unexpected pilot schema");
const representatives = new Map();
const heldOut = [];
for (const [i, [videoId, title, credit, album, durationMs]] of frozen.rows.entries()) {
  if (!videoId) throw new Error("Missing reference label");
  const item = {
    id: String(i),
    title,
    credit,
    album,
    durationMs,
    source: "frozen",
    videoId: null,
    isrc: null,
    musicBrainzRecordingId: null,
  };
  if (representatives.has(videoId)) heldOut.push([item, representatives.get(videoId).id]);
  else representatives.set(videoId, item);
}
const catalog = [...representatives.values()];
const groups = new Map();
for (const [query, expected] of heldOut) {
  const markers = recordingVersionMarkers(query.title, query.album);
  if (/\bedit\b/iu.test(query.title)) markers.push("edit");
  const result = resolveRecordingCandidate(query, catalog);
  for (const group of [
    "all",
    ...["live", "remix", "edit"].filter((marker) => markers.includes(marker)),
  ]) {
    const counts = groups.get(group) ?? { correct: 0, wrong: 0, abstained: 0 };
    if (result.verdict === "abstained") counts.abstained++;
    else if (result.candidateId === expected) counts.correct++;
    else counts.wrong++;
    groups.set(group, counts);
  }
}
console.log({
  catalog: catalog.length,
  heldOut: heldOut.length,
  groups: Object.fromEntries(groups),
});
