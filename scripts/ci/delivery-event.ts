import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { deliveryStorePath, recordDeliveryEvent } from "./delivery-store.ts";
import type { DeliveryEvent, DeliveryKind } from "./delivery-report.ts";

export async function activeDeliveryScope(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  const path = deliveryStorePath(env).replace(/events\.jsonl$/, "active-scope.json");
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as { scope?: unknown };
    return typeof value.scope === "string" && value.scope ? value.scope : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function activeDeliveryTickets(
  scope: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const path = deliveryStorePath(env).replace(/events\.jsonl$/, "intakes.jsonl");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return text.split(/\r?\n/).flatMap((line) => {
    if (!line.trim()) return [];
    const intake = JSON.parse(line) as { scope?: string; requiredTickets?: unknown };
    return intake.scope === scope && Array.isArray(intake.requiredTickets)
      ? intake.requiredTickets.filter((ticket): ticket is string => typeof ticket === "string")
      : [];
  });
}

export async function recordActiveDeliveryEvent(
  kind: string,
  source: string,
  scopeArg?: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const scope = await activeDeliveryScope(env);
  if (!scope) return;
  if (env.WAVE_DELIVERY_SCOPE && env.WAVE_DELIVERY_SCOPE !== scope)
    throw new Error("WAVE_DELIVERY_SCOPE does not match the approved active intake");
  if (scopeArg && scopeArg !== scope)
    throw new Error("event scope does not match the approved active intake");
  const git = (args: string[]) =>
    execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
  const branch = git(["branch", "--show-current"]);
  const ticket = env.WAVE_DELIVERY_TICKET ?? /^(?:feat|fix)\/(\d+)-/.exec(branch)?.[1];
  if (!ticket) return;
  const approved = await activeDeliveryTickets(scope, env);
  if (!approved.includes(`#${ticket}`) && !approved.includes(ticket)) return;
  const candidate = env.WAVE_DELIVERY_CANDIDATE ?? git(["rev-parse", "HEAD"]);
  const base = env.WAVE_DELIVERY_BASE ?? git(["rev-parse", "origin/main"]);
  const workflow = env.WAVE_DELIVERY_WORKFLOW ?? source;
  const event: DeliveryEvent = {
    scope,
    kind: kind as DeliveryKind,
    at: new Date().toISOString(),
    source,
    identity: env.WAVE_DELIVERY_IDENTITY ?? `${workflow}:${candidate}`,
    attempt: Number(env.WAVE_DELIVERY_ATTEMPT ?? 1),
    commit: env.WAVE_DELIVERY_COMMIT ?? candidate,
    candidate,
    base,
    workflow,
    ...(env.WAVE_DELIVERY_MERGE_COMMIT ? { mergeCommit: env.WAVE_DELIVERY_MERGE_COMMIT } : {}),
    ...(env.WAVE_DELIVERY_OUTCOME
      ? { outcome: env.WAVE_DELIVERY_OUTCOME as NonNullable<DeliveryEvent["outcome"]> }
      : {}),
  };
  await recordDeliveryEvent(deliveryStorePath(env), event);
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/scripts/ci/delivery-event.ts")) {
  const [kind, source, scopeArg] = process.argv.slice(2);
  if (!kind || !source) throw new Error("Usage: delivery-event.ts <kind> <source> [scope]");
  await recordActiveDeliveryEvent(kind, source, scopeArg);
}
