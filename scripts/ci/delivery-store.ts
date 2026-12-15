/** Private, idempotent local event journal for delivery measurement (#2291). */
import { mkdir, open, readFile, chmod, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { encodeDeliveryEvent, parseDeliveryEvents, type DeliveryEvent } from "./delivery-report.ts";

export function deliveryStorePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.WAVE_DELIVERY_STORE) return env.WAVE_DELIVERY_STORE;
  const root = env.LOCALAPPDATA ?? env.XDG_STATE_HOME ?? join(homedir(), ".local", "state");
  return join(root, "Wave", "delivery-events.jsonl");
}

const key = (event: DeliveryEvent): string =>
  [
    event.scope,
    event.kind,
    event.attempt === undefined ? event.at : "",
    event.source,
    event.identity ?? "",
    event.attempt ?? "",
    event.commit ?? "",
    event.candidate ?? "",
    event.base ?? "",
    event.workflow ?? "",
    event.mergeCommit ?? "",
  ].join("\u0000");

/** Atomically serializes writers and suppresses duplicate observations after retries/restarts. */
export async function recordDeliveryEvent(path: string, event: DeliveryEvent): Promise<boolean> {
  const encoded = encodeDeliveryEvent(event);
  const lockPath = `${path}.lock`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  let lock;
  for (let retry = 0; retry < 1500; retry++) {
    try {
      lock = await open(lockPath, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        if (Date.now() - (await stat(lockPath)).mtimeMs > 5 * 60_000) await unlink(lockPath);
      } catch (staleError) {
        if ((staleError as NodeJS.ErrnoException).code !== "ENOENT") throw staleError;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  if (!lock) throw new Error(`Timed out waiting for delivery journal lock: ${lockPath}`);
  try {
    let existing: DeliveryEvent[] = [];
    try {
      existing = parseDeliveryEvents(await readFile(path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (existing.some((item) => key(item) === key(event))) return false;
    const file = await open(path, "a", 0o600);
    try {
      await file.writeFile(encoded, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    if (process.platform !== "win32") await chmod(path, 0o600);
    return true;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
