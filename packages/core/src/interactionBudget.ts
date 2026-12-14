/** One terminal result per intended action. Only presentation of that action's usable content counts. */
export type InteractionAttempt =
  | { readonly id: string; readonly outcome: "cancelled" | "superseded" | "failed" | "missing" }
  | {
      readonly id: string;
      readonly outcome: "presented";
      readonly clock: "native" | "draw" | "js";
      readonly inputMs: number;
      readonly readyMs: number;
      readonly presentedMs: number;
    };

/** Use within one action and condition. A missing eligible rank is infinity, encoded as null for JSON. */
export function assessInteractions(attempts: readonly InteractionAttempt[]) {
  const ids = new Set<string>();
  const times: number[] = [];
  let cancelled = 0,
    superseded = 0,
    failed = 0,
    missing = 0,
    draw = 0,
    js = 0,
    invalid = 0;
  for (const attempt of attempts) {
    if (!attempt.id || ids.has(attempt.id)) {
      invalid++;
      continue;
    }
    ids.add(attempt.id);
    switch (attempt.outcome) {
      case "cancelled":
        cancelled++;
        break;
      case "superseded":
        superseded++;
        break;
      case "failed":
        failed++;
        break;
      case "missing":
        missing++;
        break;
      case "presented": {
        const { clock, inputMs, readyMs, presentedMs } = attempt;
        if (clock === "draw") {
          draw++;
          break;
        }
        if (clock === "js") {
          js++;
          break;
        }
        if (
          clock !== "native" ||
          ![inputMs, readyMs, presentedMs].every(Number.isFinite) ||
          inputMs < 0 ||
          readyMs < inputMs ||
          presentedMs < readyMs
        ) {
          invalid++;
          break;
        }
        times.push(presentedMs - inputMs);
        break;
      }
      default:
        invalid++;
    }
  }
  times.sort((a, b) => a - b);
  const eligible = attempts.length - cancelled - superseded;
  const coverage = eligible ? times.length / eligible : 0;
  const rank = (percent: number) => times[Math.ceil((eligible * percent) / 100) - 1] ?? null;
  return {
    attempts: attempts.length,
    eligible,
    measured: times.length,
    coverage,
    cancelled,
    superseded,
    failed,
    missing,
    draw,
    js,
    invalid,
    p50Ms: rank(50),
    p90Ms: rank(90),
    p99Ms: rank(99),
    worstMs: rank(100),
    complete: eligible >= 100 && coverage >= 0.995 && failed + invalid + missing === 0,
  };
}

/** Compare pooled attempts for exactly one fixture, device, action and workload. */
export function compareInteractions(
  before: readonly InteractionAttempt[],
  after: readonly InteractionAttempt[],
  kind: "warm" | "first" | "launch",
  hz: number,
) {
  const baseline = assessInteractions(before);
  const candidate = assessInteractions(after);
  const b = baseline.p90Ms;
  const c = candidate.p90Ms;
  const warm = kind === "warm";
  const limitMs =
    b === null
      ? null
      : kind === "launch"
        ? b / 2
        : Math.min(warm ? 2000 / hz : Infinity, 50, b >= 250 ? b / 10 : b > 50 ? b / 3 : b);
  const enough = !warm || (baseline.eligible >= 1000 && candidate.eligible >= 1000);
  const pass =
    Number.isFinite(hz) &&
    hz > 0 &&
    enough &&
    baseline.complete &&
    candidate.complete &&
    limitMs !== null &&
    c !== null &&
    c <= limitMs &&
    (!warm || (candidate.p99Ms !== null && candidate.p99Ms <= 50));
  return {
    baseline,
    candidate,
    limitMs,
    ratio: b !== null && c !== null && c > 0 ? b / c : null,
    pass,
  };
}
