import { deliveryStorePath, recordDeliveryEvent } from "./delivery-store.ts";
import type { DeliveryEvent, DeliveryKind } from "./delivery-report.ts";

const [kind, source, scopeArg] = process.argv.slice(2);
if (!kind || !source) throw new Error("Usage: delivery-event.ts <kind> <source> [scope]");
const scope =
  process.env.WAVE_DELIVERY_SCOPE ?? scopeArg ?? process.env.GITHUB_REF_NAME ?? "unscoped";
const event: DeliveryEvent = {
  scope,
  kind: kind as DeliveryKind,
  at: new Date().toISOString(),
  source,
  ...(process.env.WAVE_DELIVERY_IDENTITY ? { identity: process.env.WAVE_DELIVERY_IDENTITY } : {}),
  ...(process.env.WAVE_DELIVERY_ATTEMPT
    ? { attempt: Number(process.env.WAVE_DELIVERY_ATTEMPT) }
    : {}),
  ...(process.env.WAVE_DELIVERY_COMMIT ? { commit: process.env.WAVE_DELIVERY_COMMIT } : {}),
  ...(process.env.WAVE_DELIVERY_CANDIDATE
    ? { candidate: process.env.WAVE_DELIVERY_CANDIDATE }
    : {}),
  ...(process.env.WAVE_DELIVERY_BASE ? { base: process.env.WAVE_DELIVERY_BASE } : {}),
  ...(process.env.WAVE_DELIVERY_WORKFLOW ? { workflow: process.env.WAVE_DELIVERY_WORKFLOW } : {}),
  ...(process.env.WAVE_DELIVERY_MERGE_COMMIT
    ? { mergeCommit: process.env.WAVE_DELIVERY_MERGE_COMMIT }
    : {}),
  ...(process.env.WAVE_DELIVERY_OUTCOME
    ? { outcome: process.env.WAVE_DELIVERY_OUTCOME as NonNullable<DeliveryEvent["outcome"]> }
    : {}),
};
await recordDeliveryEvent(deliveryStorePath(), event);
