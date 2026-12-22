import {
  identityKey,
  searchRoomAt,
  stepYtArtistSection,
  ytArtistOpening,
  ytArtistToggle,
  ytPopularReadDue,
  type SearchAllowance,
  type YtArtistSaved,
  type YtArtistSection,
  type YtPick,
  type YtSong,
} from "@wave/core";

export interface ArtistOpeningContext {
  readonly enabled: boolean;
  readonly settled: boolean;
  readonly contentReady: boolean;
  readonly integrated: boolean;
  readonly always: boolean;
  readonly pick: YtPick | null;
}

/** One mounted artist page's Online read, shared by Popular and online additions. */
export const createArtistOpeningRead = <S extends YtSong>(ports: {
  readonly restore: (key: string, signal: AbortSignal) => Promise<YtArtistSaved<S> | null>;
  readonly request: (
    name: string,
    key: string,
    saved: YtArtistSaved<S> | null,
    signal: AbortSignal,
    canSend: () => boolean,
  ) => Promise<YtArtistSaved<S>>;
  readonly online: () => boolean;
  /** Live screen state closes the gap before React delivers its next effect. */
  readonly settled?: () => boolean;
  readonly allowance: () => SearchAllowance;
  /** Rechecks Use mobile data for YT Music at execution (`ytOnlineAllowedNow`). */
  readonly always: () => boolean;
  /**
   * Hears connectivity changes (`subscribeConnectivity`): after an ask that got
   * no answer, the open read asks again once the phone is online and may go online.
   */
  readonly subscribeConnectivity?: (listener: () => void) => () => void;
}) => {
  let name = "";
  let snapshot: {
    readonly key: string;
    readonly state: YtArtistSection<S>;
    readonly openedAt: number;
  } = {
    key: "",
    state: { status: "reading" },
    openedAt: Date.now(),
  };
  let context: ArtistOpeningContext | null = null;
  let active = false;
  const asked = new Set<string>();
  const listeners = new Set<() => void>();
  const publish = (state: YtArtistSection<S>) => {
    snapshot = { ...snapshot, state };
    for (const listener of listeners) listener();
  };
  const eligible = () =>
    context !== null &&
    context.enabled &&
    context.contentReady &&
    context.settled &&
    (ports.settled?.() ?? true) &&
    ytArtistToggle(snapshot.state, { ...context, now: snapshot.openedAt }) === "online" &&
    (context.pick !== null || context.integrated || !context.always || ports.always());
  let retry = false;
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unfollow: (() => void) | null = null;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    controller?.abort();
    controller = null;
  };
  const drive = () => {
    clearTimeout(timer);
    timer = undefined;
    if (context === null || !eligible() || snapshot.state.status !== "ready") return;
    if (snapshot.state.failure !== null && !retry) return;
    const options = { ...context, name, now: snapshot.openedAt, retry };
    if (!ytArtistOpening(snapshot.state, options).ask) return;
    if (!ports.online()) {
      retry = false;
      publish({ status: "ready", saved: snapshot.state.saved, failure: "offline" });
      return;
    }
    if (!retry && asked.has(snapshot.key)) {
      publish({ status: "ready", saved: snapshot.state.saved, failure: "failed" });
      return;
    }
    const freeAt = searchRoomAt(ports.allowance(), "search", Date.now());
    if (freeAt !== null) {
      timer = setTimeout(drive, Math.max(1, freeAt - Date.now()));
      return;
    }
    const saved = snapshot.state.saved;
    const needsRanking =
      saved === null || (saved.outcome === "found" && saved.page.allSongs === undefined);
    if (
      !retry &&
      needsRanking &&
      !ytPopularReadDue({
        ...options,
        onlineSelected: true,
        online: ports.online(),
        saved,
        asked,
        allowance: ports.allowance(),
        now: Date.now(),
      })
    )
      return;
    retry = false;
    asked.add(snapshot.key);
    publish(stepYtArtistSection(snapshot.state, { type: "requested" }));
    const running = new AbortController();
    controller = running;
    const current = () => controller === running && !running.signal.aborted;
    void ports
      .request(
        name,
        snapshot.key,
        saved,
        running.signal,
        () => current() && eligible() && ports.online(),
      )
      .then(
        (answer) => {
          if (current())
            publish(stepYtArtistSection(snapshot.state, { type: "answered", saved: answer }));
        },
        (error: unknown) => {
          const reason =
            typeof error === "object" &&
            error !== null &&
            "reason" in error &&
            error.reason === "offline"
              ? "offline"
              : "failed";
          if (current()) publish(stepYtArtistSection(snapshot.state, { type: "failed", reason }));
        },
      );
  };
  // The phone has no Online to tap again: a connection that comes back asks again.
  const reconnected = () => {
    const state = snapshot.state;
    if (!active || state.status !== "ready" || state.failure === null) return;
    if (!ports.online() || !ports.always()) return;
    // The failure is set aside, so the page under Always selects Online again and asks.
    retry = true;
    publish({ status: "ready", saved: state.saved, failure: null });
    drive();
  };
  const update = (next: ArtistOpeningContext) => {
    if (!active) return;
    context = next;
    if (!eligible() && snapshot.state.status === "loading") {
      cancel();
      publish({ status: "ready", saved: snapshot.state.saved, failure: "failed" });
    }
    drive();
  };
  return {
    snapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: (nextName: string) => {
      cancel();
      if (!active) asked.clear();
      active = true;
      unfollow ??= ports.subscribeConnectivity?.(reconnected) ?? null;
      retry = false;
      name = nextName;
      snapshot = { key: identityKey(name), state: { status: "reading" }, openedAt: Date.now() };
      const restoring = new AbortController();
      controller = restoring;
      const restored = (saved: YtArtistSaved<S> | null) => {
        if (controller !== restoring || restoring.signal.aborted) return;
        publish({ status: "ready", saved, failure: null });
        drive();
      };
      void ports.restore(snapshot.key, restoring.signal).then(restored, () => restored(null));
    },
    update,
    retry: () => {
      if (!active || snapshot.state.status === "loading") return;
      retry = true;
      drive();
    },
    /**
     * Try Again under the page's quiet line: the failure is set aside, so the page selects
     * Online again and asks once more (offline, it says so again).
     */
    tryAgain: () => {
      const state = snapshot.state;
      if (!active || state.status !== "ready" || state.failure === null) return;
      retry = true;
      publish({ status: "ready", saved: state.saved, failure: null });
      drive();
    },
    close: () => {
      active = false;
      context = null;
      retry = false;
      unfollow?.();
      unfollow = null;
      cancel();
    },
  };
};
