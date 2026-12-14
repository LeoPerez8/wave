import {
  genrePilotBaseline,
  strictRecordingIdentity,
  soundProfilesByIsrc,
} from "../../packages/core/src/index.ts";
import type { LibraryCopy } from "./library-baseline.ts";
import { PROFILE_FIELDS } from "./library-baseline.ts";

type Page = { asked: string[]; rows: { isrc: string; [key: string]: unknown }[] };
export function pageProfiles(pages: Page[]) {
  return soundProfilesByIsrc(
    pages.flatMap((page) =>
      page.rows.filter(
        (row) => typeof row.isrc === "string" && page.asked.includes(row.isrc.toUpperCase()),
      ),
    ),
  );
}
const counts = () => ({ total: 0, linked: 0, complete: 0, allTen: 0 });
/** Retrospective potential only. No updates to captured evidence or current device profiles. */
export function directReach(
  copies: LibraryCopy[],
  orders: (string | null)[][],
  links: Map<string, string>,
  pages: Page[],
) {
  const profiles = pageProfiles(pages);
  const profile = (video: string | null) =>
    video ? profiles.get(links.get(video) ?? "") : undefined;
  const complete = (video: string | null) => {
    const p = profile(video);
    return p?.energy !== undefined && p.valence !== undefined && p.acousticness !== undefined;
  };
  const library = counts();
  const sources: Record<string, ReturnType<typeof counts>> = {};
  let unresolvedCopies = 0;
  for (const group of genrePilotBaseline(copies, strictRecordingIdentity).recordings) {
    if (group.status !== "identified") {
      unresolvedCopies += group.copies.length;
      continue;
    }
    const rows = group.copies.map((i) => copies[i]!);
    const origin = [...new Set(rows.map((x) => x.source))].sort().join("+");
    const videos = new Set(rows.flatMap((x) => (x.videoId ? [x.videoId] : [])));
    const video = videos.size === 1 ? [...videos][0]! : null;
    const p = profile(video);
    for (const tally of [library, (sources[origin] ??= counts())]) {
      tally.total++;
      if (video && links.has(video)) tally.linked++;
      if (complete(video)) tally.complete++;
      if (p && PROFILE_FIELDS.every((k) => p[k] !== undefined)) tally.allTen++;
    }
  }
  const transitions = { total: 0, complete: 0, firstComplete: 0, oneSide: 0 };
  for (const order of orders) {
    const states = order.map(complete);
    for (let i = 1; i < states.length; i++) {
      transitions.total++;
      if (states[i - 1] && states[i]) {
        transitions.complete++;
        if (i === 1) transitions.firstComplete++;
      } else if (states[i - 1] || states[i]) transitions.oneSide++;
    }
  }
  return { library, sources, unresolvedCopies, transitions };
}
