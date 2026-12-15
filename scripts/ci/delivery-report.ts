/** Event model and report builder for approved change delivery (#2269). */
import { appendFile, readFile, writeFile } from "node:fs/promises";

export type DeliveryKind =
  | "authorization"
  | "reviewed"
  | "queued"
  | "started"
  | "completed"
  | "merged"
  | "release-public"
  | "apk-uploaded"
  | "workflow-ended";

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
  commit?: string;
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
      (merge?.commit &&
        (release.mergeCommit !== merge.commit || upload.mergeCommit !== merge.commit)) ||
      (release.commit && upload.commit && release.commit !== upload.commit)
    )
      continue;
    const build = upload.build ?? release.build;
    delivery = build ? { ...event, build } : event;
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
    commit,
    mergeCommit,
    cache,
    runner,
    load,
  } = event;
  return `${JSON.stringify({ sample: event.sample, scope, kind, at, source, identity, attempt, outcome, build, signed, commit, mergeCommit, cache, runner, load })}\n`;
}

async function main(args: string[]): Promise<void> {
  const [command, first, second, third] = args;
  if (command === "capture" && first && second) {
    const event = JSON.parse(second) as DeliveryEvent;
    await appendFile(first, encodeDeliveryEvent(event), "utf8");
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
  throw new Error(
    "Usage: node scripts/ci/delivery-report.ts capture <events.jsonl> '<event-json>' | report|report-controlled <scope> <events.jsonl> [report.md]",
  );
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
