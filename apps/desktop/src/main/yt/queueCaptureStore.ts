import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { QueueCapture } from "@wave/client";

/** Appends private capture rows inside Electron's user data directory, never the repository. */
export const desktopQueueCapture =
  (userData: string) =>
  (capture: QueueCapture): void => {
    if (process.env["WAVE_QUEUE_CAPTURE"] !== "1") return;
    const directory = join(userData, "queue-captures");
    mkdirSync(directory, { recursive: true });
    appendFileSync(join(directory, "sessions.jsonl"), `${JSON.stringify(capture)}\n`, "utf8");
  };
