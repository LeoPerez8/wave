/** Event model and report builder for approved change delivery (#2269). */
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { deliveryStorePath, recordDeliveryEvent } from "./delivery-store.ts";

export type DeliveryKind =
  | "authorization"
  | "reviewed"
  | "queued"
  | "started"
  | "completed"
  | "merged"
  | "release-public"
  | "apk-uploaded"
  | "workflow-ended"
  | "reused";

type Sample = "field" | "controlled";
export interface DeliveryEvent {
  sample?: Sample;
  scope: string;
  kind: DeliveryKind;
  at: string;
  source: string;
  identity?: string;
  attempt?: number;
  outcome?: "success" | "failure" | "cancelled" | "unknown";
  build?: "full" | "repack";
  signed?: boolean;
  /** Public signed APK evidence emitted by the release verifier. */
  apkSha256?: string;
  apkSize?: number;
  signerSha256?: string;
  publicUrl?: string;
  approvedTickets?: string[];
  commit?: string;
  candidate?: string;
  base?: string;
  workflow?: string;
  mergeCommit?: string;
  cache?: "warm" | "cold";
  runner?: string;
  load?: number;
}

export interface DeliveryReport {
  sample: Sample;
  scope: string;
  authorizedAt: string | null;
  deliveredAt: string | null;
  elapsedMs: number | null;
  delivery: DeliveryEvent | null;
  events: DeliveryEvent[];
  attempts: DeliveryAttempt[];
  executionComputeMs: number | null;
  unknowns: string[];
}

export interface DeliveryAttempt {
  identity: string;
  attempt: number | null;
  queuedMs: number | null;
  executionMs: number | null;
  outcome: DeliveryEvent["outcome"];
}

export type DeliveryScopeCategory =
  | "phone-release"
  | "documentation-only"
  | "infrastructure-only"
  | "desktop-only"
  | "promotion"
  | "controlled-experiment";

export interface DeliveryScopeIntake {
  scope: string;
  authorizedAt: string;
  category: DeliveryScopeCategory;
  exclusionReason?: string;
  /** Required-at-intake ticket set retained for the delivery closure report (#2292). */
  requiredTickets?: string[];
}

export interface DeliveryCohortScope {
  scope: string;
  authorizedAt: string;
  deliveredAt: string | null;
  snapshotElapsedMs: number | null;
  snapshotStatus: "delivered" | "missed" | "pending";
  snapshotOutcome: "success" | "failure" | "cancelled" | "unknown";
  laterDeliveredAt: string | null;
  firstPassOutcome: DeliveryEvent["outcome"] | null;
  attemptCount: number;
  executionComputeMs: number | null;
  build: "full" | "repack" | null;
}

export interface DeliveryCohortReport {
  scopes: DeliveryCohortScope[];
  excluded: Array<{ scope: string; authorizedAt: string; reason: string }>;
  frozenAt: string | null;
  snapshotAt: string | null;
  evaluatedAt: string;
  percentiles: { p50Ms: number | null; p75Ms: number | null; p90Ms: number | null };
  targetMet: boolean | null;
  misses: DeliveryCohortScope[];
  updates: DeliveryCohortScope[];
  markdown: string;
}

const COHORT_SIZE = 20;
const SNAPSHOT_DELAY_MS = 24 * 60 * 60 * 1000;
const TARGET_MS = 20 * 60 * 1000;
const P90_LIMIT_MS = 40 * 60 * 1000;
const EXCLUDED_CATEGORIES = new Set<DeliveryScopeCategory>([
  "documentation-only",
  "infrastructure-only",
  "desktop-only",
  "promotion",
  "controlled-experiment",
]);

/** Freeze the first 20 eligible authorization records and report their shared 24-hour snapshot. */
export function buildDeliveryCohortReport(
  intakes: readonly DeliveryScopeIntake[],
  events: readonly DeliveryEvent[],
  evaluatedAt: string,
): DeliveryCohortReport {
  if (!Number.isFinite(Date.parse(evaluatedAt)))
    throw new Error("evaluatedAt must be a valid timestamp");
  const ordered = [...intakes].toSorted(
    (a, b) => Date.parse(a.authorizedAt) - Date.parse(b.authorizedAt),
  );
  const eligible: DeliveryScopeIntake[] = [];
  const excluded: DeliveryCohortReport["excluded"] = [];
  const seenScopes = new Set<string>();
  for (const intake of ordered) {
    if (!intake.scope || seenScopes.has(intake.scope))
      throw new Error(`Scope must be non-empty and unique: ${intake.scope}`);
    seenScopes.add(intake.scope);
    if (!Number.isFinite(Date.parse(intake.authorizedAt)))
      throw new Error(`Invalid authorization timestamp for ${intake.scope}`);
    if (Date.parse(intake.authorizedAt) > Date.parse(evaluatedAt)) continue;
    if (intake.category === "phone-release") {
      if (!intake.requiredTickets?.length)
        throw new Error(`Phone release ${intake.scope} is missing its approved intake ticket set`);
      eligible.push(intake);
    } else {
      if (!EXCLUDED_CATEGORIES.has(intake.category) || !intake.exclusionReason?.trim())
        throw new Error(
          `Excluded scope ${intake.scope} requires a valid category and intake reason`,
        );
      excluded.push({
        scope: intake.scope,
        authorizedAt: intake.authorizedAt,
        reason: intake.exclusionReason.trim(),
      });
    }
  }
  const scopes = eligible.slice(0, COHORT_SIZE);
  const frozenAt = scopes.length === COHORT_SIZE ? scopes[COHORT_SIZE - 1]!.authorizedAt : null;
  const snapshotAt = frozenAt
    ? new Date(Date.parse(frozenAt) + SNAPSHOT_DELAY_MS).toISOString()
    : null;
  const matured = snapshotAt !== null && Date.parse(evaluatedAt) >= Date.parse(snapshotAt);
  const measured: DeliveryCohortScope[] = scopes.map((intake) => {
    const ownEvents = events.filter(
      (event) =>
        event.scope === intake.scope &&
        (event.sample ?? "field") === "field" &&
        Date.parse(event.at) <= Date.parse(evaluatedAt),
    );
    const snapshotEvents = snapshotAt
      ? ownEvents.filter((event) => Date.parse(event.at) <= Date.parse(snapshotAt))
      : ownEvents;
    const authorization: DeliveryEvent = {
      scope: intake.scope,
      kind: "authorization",
      at: intake.authorizedAt,
      source: "cohort intake",
    };
    const report = buildDeliveryReport(intake.scope, [authorization, ...ownEvents]);
    const snapshotReport = buildDeliveryReport(intake.scope, [authorization, ...snapshotEvents]);
    const verifyApprovedSet = (delivery: DeliveryEvent | null) => {
      if (!intake.requiredTickets?.length || !delivery) return;
      const deliveredTickets = [...(delivery.approvedTickets ?? [])].toSorted();
      const requiredTickets = [...intake.requiredTickets]
        .map((ticket) => (ticket.startsWith("#") ? ticket : `#${ticket}`))
        .toSorted();
      if (JSON.stringify(deliveredTickets) !== JSON.stringify(requiredTickets))
        throw new Error(`Delivery for ${intake.scope} does not prove every approved intake ticket`);
    };
    verifyApprovedSet(snapshotReport.delivery);
    verifyApprovedSet(report.delivery);
    const deliveredAt =
      snapshotReport.deliveredAt &&
      snapshotAt &&
      Date.parse(snapshotReport.deliveredAt) <= Date.parse(snapshotAt)
        ? snapshotReport.deliveredAt
        : null;
    const lastOutcome = (matured ? snapshotEvents : ownEvents)
      .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .filter((event) => event.kind === "completed")
      .at(-1)?.outcome;
    const laterDeliveredAt =
      matured &&
      !deliveredAt &&
      report.deliveredAt &&
      Date.parse(report.deliveredAt) > Date.parse(snapshotAt!)
        ? report.deliveredAt
        : null;
    const elapsedAtEvaluation = Date.parse(evaluatedAt) - Date.parse(intake.authorizedAt);
    const assessedElapsed = deliveredAt
      ? Date.parse(deliveredAt) - Date.parse(intake.authorizedAt)
      : !matured && elapsedAtEvaluation > TARGET_MS
        ? Date.parse(evaluatedAt) - Date.parse(intake.authorizedAt)
        : null;
    const snapshotStatus = deliveredAt
      ? assessedElapsed !== null && assessedElapsed > TARGET_MS
        ? "missed"
        : "delivered"
      : matured || elapsedAtEvaluation > TARGET_MS
        ? "missed"
        : "pending";
    return {
      scope: intake.scope,
      authorizedAt: intake.authorizedAt,
      deliveredAt,
      snapshotElapsedMs: assessedElapsed,
      snapshotStatus,
      snapshotOutcome: deliveredAt
        ? "success"
        : lastOutcome === "cancelled"
          ? "cancelled"
          : lastOutcome === "failure"
            ? "failure"
            : "unknown",
      laterDeliveredAt,
      firstPassOutcome: snapshotReport.attempts[0]?.outcome ?? null,
      attemptCount: snapshotReport.attempts.length,
      executionComputeMs: snapshotReport.executionComputeMs,
      build: snapshotReport.delivery?.build ?? null,
    };
  });
  const nearestRank = (p: number): number | null => {
    if (!matured || measured.length < COHORT_SIZE) return null;
    const values = measured
      .map((item) =>
        item.deliveredAt !== null
          ? (item.snapshotElapsedMs ?? Number.POSITIVE_INFINITY)
          : Number.POSITIVE_INFINITY,
      )
      .toSorted((a, b) => a - b);
    const value = values[Math.ceil(values.length * p) - 1]!;
    return Number.isFinite(value) ? value : null;
  };
  const percentiles = {
    p50Ms: nearestRank(0.5),
    p75Ms: nearestRank(0.75),
    p90Ms: nearestRank(0.9),
  };
  const targetMet =
    !matured || measured.length < COHORT_SIZE
      ? null
      : percentiles.p75Ms !== null && percentiles.p75Ms <= TARGET_MS;
  const misses = measured.filter((item) => item.snapshotStatus === "missed");
  const updates = measured.filter((item) => item.laterDeliveredAt !== null);
  const markdown = formatDeliveryCohortReport({
    scopes: measured,
    excluded,
    frozenAt,
    snapshotAt,
    evaluatedAt,
    percentiles,
    targetMet,
    misses,
    updates,
  });
  return {
    scopes: measured,
    excluded,
    frozenAt,
    snapshotAt,
    evaluatedAt,
    percentiles,
    targetMet,
    misses,
    updates,
    markdown,
  };
}

export function formatDeliveryCohortReport(report: Omit<DeliveryCohortReport, "markdown">): string {
  const percentile = (value: number | null) =>
    value === null ? "unbounded / unavailable" : formatDuration(value);
  const withinTarget = report.scopes.filter(
    (item) =>
      item.deliveredAt !== null &&
      item.snapshotElapsedMs !== null &&
      item.snapshotElapsedMs <= TARGET_MS,
  ).length;
  const firstPassEligible = report.scopes.filter((item) => item.firstPassOutcome !== null);
  const firstPassSuccesses = firstPassEligible.filter(
    (item) => item.firstPassOutcome === "success",
  ).length;
  const attemptCount = report.scopes.reduce((sum, item) => sum + item.attemptCount, 0);
  const executionComputeMs = report.scopes.some((item) => item.executionComputeMs !== null)
    ? report.scopes.reduce((sum, item) => sum + (item.executionComputeMs ?? 0), 0)
    : null;
  const fullBuilds = report.scopes.filter((item) => item.build === "full").length;
  const repacks = report.scopes.filter((item) => item.build === "repack").length;
  const snapshotMatured =
    report.snapshotAt !== null && Date.parse(report.evaluatedAt) >= Date.parse(report.snapshotAt);
  const priorTarget = !snapshotMatured
    ? "not yet measurable"
    : report.percentiles.p75Ms !== null && report.percentiles.p75Ms <= 30 * 60 * 1000
      ? "met"
      : "missed";
  const p90Target = !snapshotMatured
    ? "not yet measurable"
    : report.percentiles.p90Ms !== null && report.percentiles.p90Ms <= P90_LIMIT_MS
      ? "met"
      : "missed";
  const lines = [
    "# Twenty-delivery field cohort",
    "",
    `Eligible scopes enrolled: **${report.scopes.length}/20**. Excluded at intake: **${report.excluded.length}**.`,
    `Cohort frozen: **${report.frozenAt ?? "not yet"}**. Primary snapshot: **${report.snapshotAt ?? "not scheduled"}**. Evaluated: **${report.evaluatedAt}**.`,
    `Nearest-rank results: p50 **${percentile(report.percentiles.p50Ms)}**, p75 **${percentile(report.percentiles.p75Ms)}** (target ≤20m), p90 **${percentile(report.percentiles.p90Ms)}** (limit ≤40m). At least **15 of 20** deliveries must be ≤20m; **${withinTarget} of ${report.scopes.length}** met that limit.`,
    `Prior 30-minute p75 target: **${priorTarget}**. p90 40-minute limit: **${p90Target}**. First-pass success **${firstPassSuccesses}/${report.scopes.length || "unknown"}**; attempts **${attemptCount}**; summed execution compute **${durationOrUnknown(executionComputeMs)}**; delivered build types **${fullBuilds} full / ${repacks} repack**.`,
    `p75 target: **${report.targetMet === null ? "not yet measurable" : report.targetMet ? "met" : "missed"}**.`,
    "",
    "| Scope | Authorized | Snapshot status | Snapshot elapsed | First pass | Attempts | Compute | Build | Later delivery |",
    "|---|---|---|---:|---|---:|---:|---|---|",
    ...report.scopes.map(
      (item) =>
        `| ${item.scope} | ${item.authorizedAt} | ${item.snapshotStatus} (${item.snapshotOutcome}) | ${item.snapshotElapsedMs === null ? "unbounded / unavailable" : formatDuration(item.snapshotElapsedMs)} | ${item.firstPassOutcome ?? "unknown"} | ${item.attemptCount} | ${durationOrUnknown(item.executionComputeMs)} | ${item.build ?? "unknown"} | ${item.laterDeliveredAt ?? "—"} |`,
    ),
    "",
    "## Misses",
    "",
    ...(report.misses.length
      ? report.misses.map(
          (item) =>
            `- ${item.scope}: ${item.deliveredAt ? "delivered after 20 minutes" : snapshotMatured ? "not delivered by the fixed snapshot; ranked unbounded" : "overdue"}`,
        )
      : ["- None observed at the snapshot."]),
    "",
    "## Excluded at intake",
    "",
    ...(report.excluded.length
      ? report.excluded.map((item) => `- ${item.scope} (${item.authorizedAt}): ${item.reason}`)
      : ["- None."]),
    "",
    "Later completions are shown as updates and never replace the fixed snapshot.",
    "",
  ];
  return lines.join("\n");
}

const time = (event: DeliveryEvent): number => Date.parse(event.at);

/** Missing events remain visible as unknowns; only public signed-asset events stop the clock. */
export function buildDeliveryReport(
  scope: string,
  input: readonly DeliveryEvent[],
  sample: Sample = "field",
): DeliveryReport {
  const events = input
    .filter((event) => event.scope === scope && (event.sample ?? "field") === sample)
    .toSorted((a, b) => time(a) - time(b));
  const authorization = events.find((event) => event.kind === "authorization");

  const merge = events.findLast((event) => event.kind === "merged");
  const earliest = Math.max(
    authorization ? time(authorization) : -Infinity,
    merge ? time(merge) : -Infinity,
  );
  const releases = new Map<string, DeliveryEvent>();
  const uploads = new Map<string, DeliveryEvent>();
  let delivery: DeliveryEvent | null = null;
  for (const event of events) {
    if (!event.identity || time(event) < earliest || event.outcome !== "success") continue;
    if (event.kind === "release-public") releases.set(event.identity, event);
    else if (event.kind === "apk-uploaded" && event.signed) uploads.set(event.identity, event);
    else continue;
    const release = releases.get(event.identity);
    const upload = uploads.get(event.identity);
    if (
      !release ||
      !upload ||
      !upload.apkSha256 ||
      !/^[a-f0-9]{64}$/i.test(upload.apkSha256) ||
      !Number.isSafeInteger(upload.apkSize) ||
      (upload.apkSize ?? 0) <= 0 ||
      upload.signerSha256?.toLowerCase() !==
        "80cee0c33afc558f4b130433c78035bba0f966f1c8f0fce422f587e245fcde65" ||
      !upload.publicUrl ||
      !upload.approvedTickets?.length ||
      (merge?.commit &&
        (release.mergeCommit !== merge.commit || upload.mergeCommit !== merge.commit)) ||
      !release.commit ||
      !upload.commit ||
      release.commit !== upload.commit ||
      !/^[a-f0-9]{40}$/i.test(release.commit ?? "") ||
      !/^[a-f0-9]{40}$/i.test(release.mergeCommit ?? "") ||
      release.mergeCommit !== upload.mergeCommit ||
      (merge?.commit && release.mergeCommit !== merge.commit)
    )
      continue;
    const build = upload.build ?? release.build;
    const availableAt = Math.max(time(release), time(upload));
    delivery = {
      ...upload,
      at: new Date(availableAt).toISOString(),
      source: time(release) >= time(upload) ? release.source : upload.source,
      ...(build ? { build } : {}),
    };
    break;
  }
  const authorizedAt = authorization?.at ?? null;
  const deliveredAt = delivery?.at ?? null;
  const elapsedMs = authorizedAt && deliveredAt ? time(delivery!) - Date.parse(authorizedAt) : null;
  const attemptKeys = new Set(
    events
      .filter((event) => ["queued", "started", "completed"].includes(event.kind))
      .map((event) => `${event.identity ?? "unknown"}\u0000${event.attempt ?? ""}`),
  );
  const attempts = [...attemptKeys].map((key): DeliveryAttempt => {
    const [identity, attemptText] = key.split("\u0000");
    const matching = events.filter(
      (event) =>
        ["queued", "started", "completed"].includes(event.kind) &&
        (event.identity ?? "unknown") === identity &&
        String(event.attempt ?? "") === attemptText,
    );
    const queued = matching.find((event) => event.kind === "queued");
    const started = matching.find((event) => event.kind === "started");
    const completed = matching.find((event) => event.kind === "completed");
    const end = completed ? time(completed) : null;
    const start = started ? time(started) : null;
    return {
      identity: identity!,
      attempt: attemptText ? Number(attemptText) : null,
      queuedMs:
        queued && started && time(started) >= time(queued) ? time(started) - time(queued) : null,
      executionMs: start !== null && end !== null && end >= start ? end - start : null,
      outcome: completed?.outcome,
    };
  });
  const executionComputeMs = attempts.some((a) => a.executionMs !== null)
    ? attempts.reduce((sum, item) => sum + (item.executionMs ?? 0), 0)
    : null;
  const unknowns: string[] = [];
  if (!authorization) unknowns.push("Authorization timestamp is missing.");
  if (!delivery)
    unknowns.push("No successful public release with a matching signed APK upload was recorded.");
  if (!events.some((event) => event.kind === "queued"))
    unknowns.push("Queue intervals are unknown.");
  if (!events.some((event) => event.kind === "started"))
    unknowns.push("Execution intervals are unknown.");
  if (!events.some((event) => event.kind === "workflow-ended"))
    unknowns.push("Workflow end is unknown.");
  return {
    scope,
    sample,
    authorizedAt,
    deliveredAt,
    elapsedMs,
    delivery,
    events,
    attempts,
    executionComputeMs,
    unknowns,
  };
}

export function parseDeliveryEvents(text: string): DeliveryEvent[] {
  return text.split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (
        parsed.sample !== undefined &&
        parsed.sample !== "field" &&
        parsed.sample !== "controlled"
      )
        throw new Error("unknown sample");
      if (
        typeof parsed.kind !== "string" ||
        ![
          "authorization",
          "reviewed",
          "queued",
          "started",
          "completed",
          "merged",
          "release-public",
          "apk-uploaded",
          "workflow-ended",
          "reused",
        ].includes(parsed.kind)
      )
        throw new Error("unknown event kind");
      if (
        parsed.outcome !== undefined &&
        !["success", "failure", "cancelled", "unknown"].includes(String(parsed.outcome))
      )
        throw new Error("unknown outcome");
      const value: DeliveryEvent = {
        ...(parsed.sample ? { sample: parsed.sample } : {}),
        scope: String(parsed.scope ?? ""),
        kind: parsed.kind as DeliveryKind,
        at: String(parsed.at ?? ""),
        source: String(parsed.source ?? ""),
        ...(parsed.cache === "warm" || parsed.cache === "cold" ? { cache: parsed.cache } : {}),
        ...(typeof parsed.runner === "string" ? { runner: parsed.runner } : {}),
        ...(typeof parsed.load === "number" ? { load: parsed.load } : {}),
        ...(typeof parsed.identity === "string" ? { identity: parsed.identity } : {}),
        ...(typeof parsed.attempt === "number" ? { attempt: parsed.attempt } : {}),
        ...(typeof parsed.outcome === "string"
          ? { outcome: parsed.outcome as NonNullable<DeliveryEvent["outcome"]> }
          : {}),
        ...(parsed.build === "full" || parsed.build === "repack" ? { build: parsed.build } : {}),
        ...(typeof parsed.signed === "boolean" ? { signed: parsed.signed } : {}),
        ...(typeof parsed.apkSha256 === "string" ? { apkSha256: parsed.apkSha256 } : {}),
        ...(typeof parsed.apkSize === "number" ? { apkSize: parsed.apkSize } : {}),
        ...(typeof parsed.signerSha256 === "string" ? { signerSha256: parsed.signerSha256 } : {}),
        ...(typeof parsed.publicUrl === "string" ? { publicUrl: parsed.publicUrl } : {}),
        ...(Array.isArray(parsed.approvedTickets) &&
        parsed.approvedTickets.every((ticket) => typeof ticket === "string")
          ? { approvedTickets: parsed.approvedTickets as string[] }
          : {}),
        ...(typeof parsed.candidate === "string" ? { candidate: parsed.candidate } : {}),
        ...(typeof parsed.base === "string" ? { base: parsed.base } : {}),
        ...(typeof parsed.workflow === "string" ? { workflow: parsed.workflow } : {}),
        ...(typeof parsed.mergeCommit === "string" ? { mergeCommit: parsed.mergeCommit } : {}),
        ...(typeof parsed.commit === "string" ? { commit: parsed.commit } : {}),
      };
      if (
        !value.scope ||
        !value.kind ||
        !value.at ||
        !value.source ||
        !Number.isFinite(Date.parse(value.at))
      )
        throw new Error("scope, kind, valid at, and source are required");
      return [value];
    } catch (error) {
      throw new Error(`Invalid delivery event on line ${index + 1}: ${String(error)}`, {
        cause: error,
      });
    }
  });
}

/** Serialize one local event as JSONL. Callers provide a timestamp to keep capture deterministic. */
export function encodeDeliveryEvent(event: DeliveryEvent): string {
  if (!event.scope || !event.kind || !Number.isFinite(Date.parse(event.at)) || !event.source)
    throw new Error("scope, kind, valid at, and source are required");
  const {
    scope,
    kind,
    at,
    source,
    identity,
    attempt,
    outcome,
    build,
    signed,
    apkSha256,
    apkSize,
    signerSha256,
    publicUrl,
    approvedTickets,
    commit,
    candidate,
    base,
    workflow,
    mergeCommit,
    cache,
    runner,
    load,
  } = event;
  return `${JSON.stringify({ sample: event.sample, scope, kind, at, source, identity, attempt, outcome, build, signed, apkSha256, apkSize, signerSha256, publicUrl, approvedTickets, commit, candidate, base, workflow, mergeCommit, cache, runner, load })}\n`;
}

export async function main(args: string[]): Promise<void> {
  const [command, first, second, third, fourth, fifth] = args;
  if (command === "capture" && first && second) {
    const event = JSON.parse(second) as DeliveryEvent;
    await appendFile(first, encodeDeliveryEvent(event), "utf8");
    return;
  }
  if (command === "record" && first) {
    const event = JSON.parse(first) as DeliveryEvent;
    await recordDeliveryEvent(deliveryStorePath(), event);
    return;
  }
  if (command === "intake" && first && second && third) {
    const [category, ticketList, exclusionReason] = [second, third, fourth];
    const event: DeliveryEvent = {
      scope: first,
      kind: "authorization",
      at: fifth ?? new Date().toISOString(),
      source: "authorized intake",
    };
    const intake: DeliveryScopeIntake = {
      scope: first,
      authorizedAt: event.at,
      category: category as DeliveryScopeCategory,
      requiredTickets: ticketList
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      ...(exclusionReason ? { exclusionReason } : {}),
    };
    if (!Number.isFinite(Date.parse(event.at))) throw new Error("intake timestamp must be valid");
    if (!intake.requiredTickets?.length)
      throw new Error("intake requires the approved ticket list");
    const base = deliveryStorePath();
    const intakePath = base.replace(/events\.jsonl$/, "intakes.jsonl");
    const scopePath = base.replace(/events\.jsonl$/, "active-scope.json");
    const { appendFile, mkdir } = await import("node:fs/promises");
    const { dirname } = await import("node:path");
    await mkdir(dirname(intakePath), { recursive: true });
    const previous = await readFile(intakePath, "utf8").catch(() => "");
    const prior = previous.split(/\r?\n/).flatMap((line) => {
      try {
        const value = JSON.parse(line) as DeliveryScopeIntake;
        return value.scope === intake.scope ? [value] : [];
      } catch {
        return [];
      }
    })[0];
    if (prior) {
      if (prior.category === "phone-release")
        await writeFile(
          scopePath,
          `${JSON.stringify({ scope: prior.scope, authorizedAt: prior.authorizedAt, requiredTickets: prior.requiredTickets })}\n`,
          { encoding: "utf8", mode: 0o600 },
        );
      else
        await (
          await import("node:fs/promises")
        )
          .unlink(scopePath)
          .catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
      return;
    }
    parseDeliveryScopeIntakes(JSON.stringify(intake));
    await recordDeliveryEvent(base, event);
    await appendFile(intakePath, `${JSON.stringify(intake)}\n`, { encoding: "utf8", mode: 0o600 });
    if (intake.category === "phone-release")
      await writeFile(
        scopePath,
        `${JSON.stringify({ scope: intake.scope, authorizedAt: event.at, requiredTickets: intake.requiredTickets })}\n`,
        { encoding: "utf8", mode: 0o600 },
      );
    else
      await (
        await import("node:fs/promises")
      )
        .unlink(scopePath)
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        });
    return;
  }
  if ((command === "report" || command === "report-controlled") && first && second) {
    const events = parseDeliveryEvents(await readFile(second, "utf8"));
    const markdown = formatDeliveryReport(
      buildDeliveryReport(first, events, command === "report" ? "field" : "controlled"),
    );
    if (third) await writeFile(third, markdown, "utf8");
    else process.stdout.write(markdown);
    return;
  }
  if (command === "cohort" && first && second && third) {
    const intakes = parseDeliveryScopeIntakes(await readFile(first, "utf8"));
    const events = parseDeliveryEvents(await readFile(second, "utf8"));
    const markdown = buildDeliveryCohortReport(intakes, events, third).markdown;
    if (fourth) await writeFile(fourth, markdown, "utf8");
    else process.stdout.write(markdown);
    return;
  }
  throw new Error(
    "Usage: node scripts/ci/delivery-report.ts intake <scope> <category> <required-ticket-list> [exclusion-reason] [authorized-at-utc] | record '<event-json>' | capture <events.jsonl> '<event-json>' | report|report-controlled <scope> <events.jsonl> [report.md] | cohort <intakes.jsonl> <events.jsonl> <evaluated-at-utc> [report.md]",
  );
}

export function parseDeliveryScopeIntakes(text: string): DeliveryScopeIntake[] {
  return text.split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      const category = parsed.category as DeliveryScopeCategory;
      const intake: DeliveryScopeIntake = {
        scope: String(parsed.scope ?? ""),
        authorizedAt: String(parsed.authorizedAt ?? ""),
        category,
        ...(typeof parsed.exclusionReason === "string"
          ? { exclusionReason: parsed.exclusionReason }
          : {}),
        ...(Array.isArray(parsed.requiredTickets) &&
        parsed.requiredTickets.every((item) => typeof item === "string")
          ? { requiredTickets: parsed.requiredTickets as string[] }
          : {}),
      };
      if (
        !intake.scope ||
        !Number.isFinite(Date.parse(intake.authorizedAt)) ||
        !(category === "phone-release" || EXCLUDED_CATEGORIES.has(category))
      )
        throw new Error("scope, valid authorizedAt, and known category are required");
      if (category !== "phone-release" && !intake.exclusionReason?.trim())
        throw new Error("an exclusion reason must be recorded at intake");
      if (category === "phone-release" && !intake.requiredTickets?.length)
        throw new Error("phone-release intake must preserve the approved ticket list");
      if (
        intake.requiredTickets &&
        new Set(intake.requiredTickets.map((ticket) => ticket.replace(/^#/, ""))).size !==
          intake.requiredTickets.length
      )
        throw new Error("approved ticket list must not contain duplicates");
      return [intake];
    } catch (error) {
      throw new Error(`Invalid delivery intake on line ${index + 1}: ${String(error)}`, {
        cause: error,
      });
    }
  });
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/scripts/ci/delivery-report.ts")) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}

export function formatDeliveryReport(report: DeliveryReport): string {
  const duration = report.elapsedMs === null ? "unknown" : formatDuration(report.elapsedMs);
  const merge = report.events.findLast((event) => event.kind === "merged");
  const brasilia = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "medium",
  });
  const rows = report.events.map((event) => {
    const identity = [
      event.identity,
      event.attempt === undefined ? null : `attempt ${event.attempt}`,
      event.candidate ? `candidate ${event.candidate}` : null,
      event.base ? `base ${event.base}` : null,
      event.workflow ? `workflow ${event.workflow}` : null,
      event.commit,
      event.mergeCommit,
    ]
      .filter(Boolean)
      .join(" · ");
    return `| ${event.kind} | ${new Date(event.at).toISOString()} | ${brasilia.format(time(event))} | ${event.build ?? "unknown"} / ${event.cache ?? "unknown"} | ${event.runner ?? "unknown"} / ${event.load ?? "unknown"} | ${event.source} | ${identity || "—"} | ${event.outcome ?? "—"} |`;
  });
  const attempts = report.attempts.map(
    (attempt) =>
      `| ${attempt.identity} | ${attempt.attempt ?? "unknown"} | ${durationOrUnknown(attempt.queuedMs)} | ${durationOrUnknown(attempt.executionMs)} | ${attempt.outcome ?? "unknown"} |`,
  );
  return [
    `# Delivery report: ${report.scope} (${report.sample})`,
    "",
    `Elapsed from authorization to usable delivery: **${duration}**.`,
    "",
    `Authorization: ${report.authorizedAt ?? "unknown"}  `,
    `Delivery stop: ${report.deliveredAt ?? "unknown"}${report.delivery?.build ? ` (${report.delivery.build})` : ""}`,
    "",
    "Final merge to public APK: " +
      durationOrUnknown(report.delivery && merge ? time(report.delivery) - time(merge) : null),
    "",
    "| Event | UTC | Brasilia | Build / cache | Runner / load | Source | Identity | Outcome |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "## Attempts (durations are raw wall time)",
    "",
    "| Run | Attempt | Queue | Execution | Outcome |",
    "|---|---:|---:|---:|---|",
    ...attempts,
    ``,
    `Sum of observed execution durations (compute proxy): **${durationOrUnknown(report.executionComputeMs)}**.`,
    `Critical path wall time from authorization to delivery: **${duration}**; overlapping execution is counted once in wall time.`,
    "",
    "## Unknowns",
    "",
    ...(report.unknowns.length ? report.unknowns.map((item) => `- ${item}`) : ["- None"]),
    "",
  ].join("\n");
}

function durationOrUnknown(ms: number | null): string {
  return ms === null ? "unknown" : formatDuration(ms);
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}
