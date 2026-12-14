import { createHash } from "node:crypto";
import {
  parseMagicSession,
  magicTransitionDistance,
  magicTransitionScoresClose,
  sharedSoundDimensions,
  type RankedRadioSong,
} from "../../packages/core/src/index.ts";
import {
  queueCaptureReport,
  queueCaptureTransitionOrder,
  type QueueCapture,
  type QueueCaptureFeatures,
} from "../../packages/client/src/queueCapture.ts";

const comparison = () => ({ pairs: 0, before: 0, after: 0 });
const tally = () => ({
  edges: { total: 0, complete: 0, partial: 0, missing: 0, eligible: 0, changed: 0 },
  moved: 0,
  maxDisplacement: 0,
  rejected: 0,
  jump: comparison(),
  seedDrift: comparison(),
  artistRepeats: comparison(),
  replayMs: 0,
  batches: 0,
});
const coverage = () => ({ total: 0, usable: 0 });
const observations = () => ({
  library: coverage(),
  stream: coverage(),
  requests: { observations: 0, count: 0 },
  elapsedMs: { observations: 0, total: 0 },
});
const temperatures = () => ({ start: observations(), append: observations() });
const client = () => ({ cold: temperatures(), warm: temperatures(), unknown: temperatures() });
const phases = () => ({ start: tally(), append: tally() });
const key = (r: QueueCapture) => [r.platform, r.sessionId].join(":");

type Profile = QueueCaptureFeatures | undefined;
function compare(
  metric: ReturnType<typeof comparison>,
  a: Profile,
  b: Profile,
  c: Profile,
  d: Profile,
  weight = 1,
) {
  const keys = sharedSoundDimensions([a, b, c, d]);
  if (keys.length < 2) return;
  const restrict = (p: QueueCaptureFeatures) => Object.fromEntries(keys.map((k) => [k, p[k]!]));
  const distance = (left: QueueCaptureFeatures, right: QueueCaptureFeatures) =>
    magicTransitionDistance("a", "b", {
      features: new Map([
        ["a", restrict(left)],
        ["b", restrict(right)],
      ]),
    })!;
  metric.pairs++;
  metric.before += weight * distance(a!, b!);
  metric.after += weight * distance(c!, d!);
}

interface Window {
  session: string;
  source: "ordinary" | "development" | "evaluation";
  batch: number;
  index: number;
  partial: boolean;
  seam: boolean;
  trial: { session: string; seed: string; baseline: string[]; proposed: string[] };
}
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const excerpt = (w: Window) => digest([w.trial.baseline, w.trial.proposed].sort());

function sample(windows: Window[]) {
  const shortlist: Window[] = [];
  const seen = new Set(windows.filter((w) => w.source === "development").map(excerpt));
  const sessions = new Set<string>();
  const pending = windows
    .filter((w) => w.source !== "development")
    .map((w) => ({ w, rank: digest(w) }))
    .sort((a, b) => a.rank.localeCompare(b.rank))
    .map((x) => x.w);
  const pick = (matches: (w: Window) => boolean) => {
    const w = pending.find(
      (w) => matches(w) && !sessions.has(w.trial.session) && !seen.has(excerpt(w)),
    );
    if (!w) return false;
    shortlist.push(w);
    sessions.add(w.trial.session);
    seen.add(excerpt(w));
    return true;
  };
  pick((w) => w.seam);
  pick((w) => w.partial);
  pick((w) => w.source === "ordinary");
  pick((w) => w.source === "evaluation");
  while (shortlist.length < 100) {
    if (!pick(() => true)) break;
  }
  return shortlist;
}

/** Replay the exact selected batch. The seed-aware variant can consume the frozen
 * start profile independently of the live tail. No study is emitted during calibration. */
export function calibrate(
  rows: readonly QueueCapture[],
  order: (r: QueueCapture, seed: Profile) => readonly string[] = (r, seed) =>
    queueCaptureTransitionOrder(r, seed ?? null),
  clips: ReadonlyMap<string, string> = new Map(),
) {
  const variant = evaluate(rows, order, clips, true);
  const control = evaluate(rows, (r) => queueCaptureTransitionOrder(r), clips, false);
  return { ...variant, tailOnly: control.metrics };
}

function evaluate(
  rows: readonly QueueCapture[],
  order: (r: QueueCapture, seed: Profile) => readonly string[],
  clips: ReadonlyMap<string, string>,
  seedAware: boolean,
) {
  const clients = { mobile: client(), desktop: client() };
  const windows: Window[] = [];
  const rejectedSessions = new Set<string>();
  const tuning = rows.filter((r) => r.kind === "sampled-library-seed" && r.cohort !== "evaluation");
  const developmentIds = new Set(tuning.map((r) => r.seed.id));
  const usedSeeds = new Set(tuning.map((r) => clips.get(r.seed.id) ?? r.seed.id));
  const usedSessions = new Set(tuning.map((r) => r.sessionId));
  const metrics = { ordinary: phases(), development: phases(), evaluation: phases() };
  const seeds = new Map<string, QueueCaptureFeatures>();
  const report = queueCaptureReport(rows, {
    reorder: (r) => {
      const source =
        r.kind === "ordinary"
          ? "ordinary"
          : r.cohort === "evaluation"
            ? "evaluation"
            : "development";
      const totals = metrics[source][r.phase === "append" ? "append" : "start"];
      if (source === "evaluation" && developmentIds.has(r.seed.id)) return r.accepted;
      if (r.phase === "start" && r.tailComplete && r.playableTail === r.seed.id && r.tailFeatures)
        seeds.set(key(r), r.tailFeatures);
      const seed = r.seedFeatures ?? seeds.get(key(r));
      if (seedAware && (r.platform === "mobile" || r.platform === "desktop")) {
        const state = !seed
          ? "unknown"
          : sharedSoundDimensions([seed]).length >= 2
            ? "warm"
            : "cold";
        const observed = clients[r.platform][state][r.phase === "append" ? "append" : "start"];
        if (
          typeof r.soundRequests === "number" &&
          Number.isSafeInteger(r.soundRequests) &&
          r.soundRequests >= 0
        ) {
          observed.requests.observations++;
          observed.requests.count += r.soundRequests;
        }
        if (r.elapsedMs !== null) {
          observed.elapsedMs.observations++;
          observed.elapsedMs.total += r.elapsedMs;
        }
        for (const candidate of r.candidates) {
          const origin = (candidate.snapshot as RankedRadioSong).source;
          if (origin !== "library" && origin !== "stream") continue;
          observed[origin].total++;
          if (sharedSoundDimensions([candidate.features]).length >= 2) observed[origin].usable++;
        }
      }
      const begin = performance.now();
      let proposal = order(r, seed);
      totals.replayMs += performance.now() - begin;
      totals.batches++;
      const candidates = new Map(r.candidates.map((c) => [c.trackId, c]));
      const features = new Map(r.candidates.map((c) => [c.trackId, c.features]));
      const tail = r.tailComplete ? r.playableTail : null;
      if (tail) features.set(tail, r.tailFeatures ?? {});

      const artists = (id: string | null) =>
        id === tail
          ? r.tailArtists
          : (candidates.get(id ?? "")?.snapshot as RankedRadioSong | undefined)?.artists;
      const profile = (id: string | null) => (id ? features.get(id) : undefined);
      const baseline = [tail, ...r.accepted];
      // Independently audit every changed slot before admitting the batch to the metrics.
      const safe = () => {
        if (JSON.stringify(proposal) === JSON.stringify(r.accepted))
          return parseMagicSession(r.session)?.seed.id === r.seed.id;
        const session = parseMagicSession(r.session);
        if (
          !session ||
          session.id !== r.sessionId ||
          session.seed.id !== r.seed.id ||
          session.faithful ||
          session.plainPlay ||
          session.dj ||
          session.seed.kind === "dj" ||
          session.tasteMembers !== undefined ||
          r.settings["faithfulness"] === 5 ||
          typeof r.settings["faithfulness"] !== "number"
        )
          return false;
        if (
          !tail ||
          !r.tailArtists?.length ||
          proposal.length !== r.accepted.length ||
          new Set(proposal).size !== proposal.length ||
          r.settings["shuffle"] !== false
        )
          return false;
        const jump = comparison(),
          drift = comparison();
        const recordings = new Set<string>();
        for (const [i, id] of proposal.entries()) {
          const old = r.accepted[i]!;
          const a = candidates.get(old),
            b = candidates.get(id);
          if (
            !a ||
            !b ||
            Math.abs(r.accepted.indexOf(id) - i) > 1 ||
            !r.accepted.includes(id) ||
            a.priority !== b.priority ||
            a.pool !== b.pool ||
            !magicTransitionScoresClose(a.score, b.score) ||
            (a.snapshot as RankedRadioSong).source !== (b.snapshot as RankedRadioSong).source
          )
            return false;
          const recording = b.recordingId ?? id;
          if (recordings.has(recording) || !Number.isFinite(b.score)) return false;
          recordings.add(recording);
          const prev = proposal[i - 1] ?? tail,
            prior = baseline[i]!;
          if (id !== old || prev !== prior) {
            if (
              !artists(prev)?.length ||
              !artists(id)?.length ||
              artists(prev)?.some((x) => artists(id)?.includes(x))
            )
              return false;
            const pairs = jump.pairs;
            compare(jump, profile(prior), profile(old), profile(prev), profile(id));
            if (jump.pairs === pairs) return false;
            if (id !== old && seedAware) {
              const count = drift.pairs;
              compare(drift, seed, profile(old), seed, profile(id), 1 / (i + 1));
              if (drift.pairs === count) return false;
            }
          }
        }
        return jump.after < jump.before && drift.after <= drift.before;
      };
      if (!safe()) {
        rejectedSessions.add(key(r));
        totals.rejected++;
        proposal = r.accepted;
      }
      const proposed = [tail, ...proposal];
      for (let i = 1; i < baseline.length; i++) {
        const from = baseline[i - 1]!,
          to = baseline[i]!,
          nextFrom = proposed[i - 1]!,
          nextTo = proposed[i]!;
        const dimensions = sharedSoundDimensions([profile(from), profile(to)]).length;
        totals.edges.total++;
        if (dimensions === 3) totals.edges.complete++;
        else if (dimensions) totals.edges.partial++;
        else totals.edges.missing++;
        if (dimensions >= 2) totals.edges.eligible++;
        if (!proposed.some((id, j) => j > 0 && id === to && proposed[j - 1] === from))
          totals.edges.changed++;
        const displacement = Math.abs(proposal.indexOf(to!) - (i - 1));
        totals.maxDisplacement = Math.max(totals.maxDisplacement, displacement);
        if (displacement) totals.moved++;
        compare(totals.jump, profile(from), profile(to), profile(nextFrom), profile(nextTo));
        compare(totals.seedDrift, seed, profile(to), seed, profile(nextTo), 1 / i);
        const repeats = (a: string | null, b: string | null) =>
          Number(artists(a)?.some((x) => artists(b)?.includes(x)));
        if ([from, to, nextFrom, nextTo].every((id) => artists(id)?.length)) {
          totals.artistRepeats.pairs++;
          totals.artistRepeats.before += repeats(from, to);
          totals.artistRepeats.after += repeats(nextFrom, nextTo);
        }
      }
      if (!seedAware) return proposal;
      for (let i = 1; i < baseline.length - 1; i++) {
        if (
          proposed[i] !== baseline[i + 1] ||
          proposed[i + 1] !== baseline[i] ||
          baseline[i] === proposed[i]
        )
          continue;
        // Both windows must have identical context even when several swaps touch.
        if (proposed[i - 1] !== baseline[i - 1] || proposed[i + 2] !== baseline[i + 2]) continue;
        const ids = baseline.slice(i - 1, i + 3) as string[];
        const common = sharedSoundDimensions([seed, ...ids.map(profile)]).length;
        const token = (id: string) =>
          clips.get(candidates.get(id)?.recordingId ?? id) ?? clips.get(id) ?? "";
        const before = ids.map(token);
        const seedToken = token(r.seed.id);
        if (
          common < 2 ||
          !r.platform ||
          !r.sessionId ||
          !r.seed.id ||
          new Set(before).size !== before.length ||
          ![seedToken, ...before].every((x) => /^[a-zA-Z0-9_-]+$/.test(x))
        )
          continue;
        if (source !== "development" && (usedSeeds.has(seedToken) || usedSessions.has(r.sessionId)))
          continue;
        windows.push({
          session: key(r),
          source,
          batch: (r.session as { batches: number }).batches,
          index: i - 1,
          partial: common === 2,
          seam: r.phase === "append" && i === 1,
          trial: {
            session: digest(r.sessionId),
            seed: seedToken,
            baseline: before,
            proposed: (proposed.slice(i - 1, i + 3) as string[]).map(token),
          },
        });
      }
      return proposal;
    },
  });
  const valid = new Set(
    report.sessions
      .filter((s) => s.batches === s.reproduced && s.cohort !== "excluded")
      .map((s) => s.id),
  );
  const shortlist = sample(
    windows.filter((w) => valid.has(w.session) && !rejectedSessions.has(w.session)),
  );
  return { clients, metrics, cohorts: report.cohorts, shortlist, study: null };
}
