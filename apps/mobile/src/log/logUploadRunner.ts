import { type LogUploadCursor, nextLogUpload } from "@wave/core";

/**
 * When and what the app log uploads (docs/spec.md, "App log"): each time Wave goes to the
 * background, and once after a launch whose last session ended in a crash. Core's
 * `nextLogUpload` decides what goes; this sends it, keeps where it ended, and never retries in
 * a loop: a failure waits for the next background or launch.
 */
export interface LogUploadDeps {
  /** Send logs to Leo (Settings › Version History). */
  readonly enabled: () => boolean;
  /** Whether a Wave account is signed in on this phone. */
  readonly signedIn: () => Promise<boolean>;
  /** Writes the entries still waiting in memory to the file. */
  readonly flush: () => Promise<void>;
  /** The log as the file holds it. */
  readonly read: () => Promise<string>;
  /** The header each upload starts with; null without a log. */
  readonly header: () => string | null;
  /** Compresses and sends a body; resolves the service's status. */
  readonly send: (body: string) => Promise<number>;
  readonly cursor: {
    readonly get: () => LogUploadCursor | null;
    readonly set: (cursor: LogUploadCursor) => void;
  };
  /** A line for the log about a refusal worth knowing (never one for being offline). */
  readonly warn: (message: string) => void;
}

/** How many uploads one background or launch sends at most: a full log (2 MiB) is about four. */
const MAX_UPLOADS_PER_TURN = 5;

export interface LogUploadRunner {
  /** Wave went to the background: sends what's new. */
  readonly background: () => Promise<void>;
  /** Soon after launch: sends what's new only when it holds the last session's crash. */
  readonly launched: () => Promise<void>;
}

export const createLogUploadRunner = (deps: LogUploadDeps): LogUploadRunner => {
  let running = false;

  const run = async (onlyAfterCrash: boolean): Promise<void> => {
    if (running || !deps.enabled()) return;
    running = true;
    try {
      if (!(await deps.signedIn())) return;
      await deps.flush();
      const text = await deps.read();
      const header = deps.header();
      if (header === null) return;
      let cursor = deps.cursor.get();
      if (onlyAfterCrash) {
        let ahead = cursor;
        let crashed = false;
        for (let upload = nextLogUpload(text, ahead, header); upload !== null;) {
          if (upload.fatal) crashed = true;
          ahead = upload.cursor;
          upload = upload.more ? nextLogUpload(text, ahead, header) : null;
        }
        if (!crashed) return;
      }
      for (let sent = 0; sent < MAX_UPLOADS_PER_TURN; sent++) {
        if (!deps.enabled()) return;
        const upload = nextLogUpload(text, cursor, header);
        if (upload === null) return;
        // The session can change during a read or upload, and the switch during the session check.
        if (!(await deps.signedIn()) || !deps.enabled()) return;
        const status = await deps.send(upload.body);
        if (status < 200 || status >= 300) {
          if (status !== 429 && status < 500) deps.warn(`Log upload answered ${status}`);
          return;
        }
        cursor = upload.cursor;
        deps.cursor.set(cursor);
        if (!upload.more) return;
      }
    } catch {
      // Offline, signed out meanwhile or the service unreachable: the next turn tries again.
    } finally {
      running = false;
    }
  };

  return {
    background: () => run(false),
    launched: () => run(true),
  };
};
