import { latestApkKey, historyKey, latestKey } from "./layout.ts";
import type { UpdateBucket } from "./release.ts";

// All ti writers hold the same Actions concurrency group. Persist the undo record
// before the first mutable write so even a killed job can be recovered by the next.
const key = "updates/ti/publication.json";
type State = {
  run: number;
  withdrawn?: boolean;
  retry?: { pointer: string; digest: string };
  pending?: {
    apk: string | null;
    pointer: string;
    previous: string | null;
    history: string | null;
    digest: string;
  };
};

export async function tiPublication(
  bucket: UpdateBucket,
  run: number,
  action: "claim" | "check" | "start" | "abort" | "rollback" | "finish" | "published",
  runtime = "",
  digest = "",
) {
  if (!Number.isSafeInteger(run) || run <= 0) throw new Error("Missing workflow run");
  const state: State = JSON.parse((await bucket.read(key)) ?? '{"run":0}');
  const write = async (name: string, value: string | null) =>
    value === null
      ? bucket.remove(name)
      : bucket.put(name, new TextEncoder().encode(value), "application/json");
  const pending = state.pending;
  if (action === "abort" && (run !== state.run || !pending)) return;
  if (state.run > run) throw new Error("Superseded ti publication");
  // Rollback and full publication have no pending export. Only their owner
  // can acknowledge the new signed pointer. Pending exports use finish.
  if (action === "published") {
    if (state.run !== run || pending || state.retry) throw new Error("No matching ti publication");
    if (state.withdrawn) await write(key, JSON.stringify({ run }));
    return;
  }
  if (
    action === "check" &&
    run === state.run &&
    !pending &&
    state.retry?.pointer === latestKey("ti", runtime) &&
    state.retry.digest === digest
  )
    return "fallback";
  if (action === "check" || action === "finish") {
    if (
      state.run !== run ||
      !pending ||
      pending.digest !== digest ||
      pending.pointer !== latestKey("ti", runtime)
    )
      throw new Error("APK does not match the pending ti export");
    if (action === "check") return;
    await write(key, JSON.stringify({ run }));
    return;
  }
  if (pending) {
    await write(latestApkKey("ti"), pending.apk);
    await write(pending.pointer, pending.previous);
    await write(historyKey("ti"), pending.history);
  }
  const withdrawn = Boolean(pending || state.withdrawn);
  const next: State = { run, withdrawn };
  if (action === "abort" && pending)
    next.retry = { pointer: pending.pointer, digest: pending.digest };
  if (action === "start") {
    const pointer = latestKey("ti", runtime);
    next.pending = {
      pointer,
      apk: await bucket.read(latestApkKey("ti")),
      previous: await bucket.read(pointer),
      history: await bucket.read(historyKey("ti")),
      digest,
    };
  }
  await write(key, JSON.stringify(next));
  return withdrawn;
}

// Validate rollback against the last complete history. Only a verified target
// may withdraw a pending bundle or supersede its APK.
export async function prepareTiRollback(bucket: UpdateBucket, run: number) {
  const state: State = JSON.parse((await bucket.read(key)) ?? '{"run":0}');
  return {
    withdrawn: Boolean(state.pending || state.withdrawn),
    read: async (name: string) =>
      state.pending && name === historyKey("ti") ? state.pending.history : bucket.read(name),
    beforePublish: async () => {
      await tiPublication(bucket, run, "rollback");
    },
    afterPublish: async () => {
      // Only the fresh signed pointer can reach phones that took the withdrawn bundle.
      if (state.pending || state.withdrawn) await tiPublication(bucket, run, "published");
    },
  };
}
