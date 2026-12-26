import { describeCause, type DatedRelease, type LogLevel } from "@wave/core";
import * as Effect from "effect/Effect";

import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";

/** What Version History has read of the channel's history, in this JS runtime. */
export interface VersionHistoryState {
  readonly status: "idle" | "loading" | "loaded" | "failed";
  /**
   * The last list read, or the one the phone kept from an earlier run; it stays while a read is on
   * its way and after one fails. Null while nothing was ever read.
   */
  readonly releases: readonly DatedRelease[] | null;
}

export interface VersionHistoryStoreOptions {
  /** The channel's whole history from the update service. */
  readonly fetchHistory: () => Effect.Effect<readonly DatedRelease[], unknown>;
  /** The last list read, kept on the phone across runs of Wave; each read that answers replaces it. */
  readonly kept: {
    readonly read: () => readonly DatedRelease[] | null;
    /** Null keeps nothing. */
    readonly write: (releases: readonly DatedRelease[] | null) => void;
  };
  readonly log: (level: LogLevel, message: string) => void;
}

/**
 * The channel's history for Settings' row and the Version History page. It starts from the list the
 * phone kept, read when first asked for. `load` reads the service, and an answer replaces the list
 * and what's kept. A failure goes to the log and leaves the state `failed`, with the list it had,
 * until the next `load` (Try Again).
 *
 * `status` is the state's status alone (#1558): Settings' pull control follows it from the push's
 * first frame, and reading it never reads the kept list, a synchronous read and a parse of the
 * channel's whole history that only the Version History page needs.
 */
export const createVersionHistoryStore = ({
  fetchHistory,
  kept,
  log,
}: VersionHistoryStoreOptions) => {
  const status = makeExternalStore<VersionHistoryState["status"]>("idle");
  let made: ExternalStore<VersionHistoryState> | null = null;
  const theStore = (): ExternalStore<VersionHistoryState> =>
    (made ??= makeExternalStore<VersionHistoryState>({
      status: status.get(),
      releases: kept.read(),
    }));
  const set = (next: (state: VersionHistoryState) => VersionHistoryState): void => {
    const store = theStore();
    store.update(next);
    status.set(store.get().status);
  };

  let reading = new AbortController();

  const load = (): void => {
    if (status.get() === "loading") return;
    const { signal } = reading;
    set((state) => ({ ...state, status: "loading" }));
    void Effect.runPromiseExit(
      fetchHistory().pipe(
        Effect.map((releases) => {
          set(() => ({ status: "loaded", releases }));
          kept.write(releases);
        }),
        Effect.catch((error) =>
          Effect.sync(() => {
            log("warn", `The version history fetch failed: ${describeCause(error)}`);
            set((state) => ({ ...state, status: "failed" }));
          }),
        ),
      ),
      { signal },
    );
  };

  /** This phone follows another channel: its list replaces this one, kept copy included. */
  const startOver = (): void => {
    reading.abort();
    reading = new AbortController();
    kept.write(null);
    set(() => ({ status: "idle", releases: null }));
    load();
  };

  return {
    get: () => theStore().get(),
    subscribe: (listener: () => void) => theStore().subscribe(listener),
    status: { get: status.get, subscribe: status.subscribe },
    load,
    startOver,
  };
};
