/** Platform-free collection seam. React/native adapters supply timestamps, never log text. */
import {
  TAB_PATH,
  TIMING_BUDGETS,
  tabOfPath,
  createSlowTapLines,
  lostTouchEndLine,
  longPressMenuLine,
  TAP_BLOCKS_WAIT_MS,
  TOUCH_GRACE_MS,
  SLOW_RENDER_MS,
  lateFramesLine,
  screenBudgetExceeded,
  slowScreenLine,
  speedSummaryLine,
  stuttered,
  timingBudgetExceeded,
  timingSplit,
  type InteractionCounter,
  type LaneFrames,
  type TimedInteraction,
  type TimingFrames,
  type TimingKind,
  type TimingLongPressMenu,
  type TimingRender,
  type TimingTap,
  type TimingScreen,
} from "@wave/core";

export interface TimingTransition {
  readonly id: number;
  readonly at: number;
  readonly kind: TimingKind;
  readonly from: string;
  readonly to: string;
  readonly phase: "start" | "settled" | "cancelled";
}
export interface InteractionStamp {
  /** Existing state at JS handler entry. A missing probe supplies no playback evidence. */
  readonly load?: {
    readonly playing: boolean | null;
    readonly scan: boolean;
    readonly downloads: number;
  };
  readonly id: number;
  readonly kind: TimingKind;
  readonly outcome: "superseded" | "cancelled" | "dismissed" | "settled";
  readonly inputMs: number;
  readonly origin: "hold" | "lift" | "fallback";
  readonly dispatchMs: number | null;
  readonly responseMs: number | null;
  readonly commitMs: number | null;
  readonly contentMs: number | null;
  readonly jsFrameMs: number | null;
  readonly drawMs: number | null;
  readonly endMs: number | null;
}
export const observedLoad = (background: readonly string[], playing?: boolean | null) => ({
  playing: playing ?? null,
  scan: background.includes("scan"),
  downloads: Number(background.find((value) => /^\d+ downloads$/.test(value))?.split(" ")[0] ?? 0),
});
interface Ports {
  readonly attempt?: (stamp: InteractionStamp) => void;
  readonly now: () => number;
  readonly wallNow: () => number;
  /** Writes [line]; one with a [kind] only while the log's budget has room. */
  readonly write: (line: string, kind?: string) => void;
  /** A slow tap's line also tells its slow screen and late frames, instead of their own (#3390). */
  readonly folds?: boolean;
  /** The lines of what was only counted since [since], written after the summary. */
  readonly counted?: (since: number) => readonly string[];
  readonly context: () => {
    readonly background: readonly string[];
    readonly offline: boolean;
    readonly playing?: boolean | null;
  };
  readonly build: () => { readonly version: string; readonly commit: string };
  /** Runs [run] [ms] from now: a slow tap's line waits for its window's JS blocks (#1446). */
  readonly later: (ms: number, run: () => void) => void;
  /** Counts what isn't timed (#2786); without it the summary leaves the interactions out. */
  readonly interactions?: InteractionCounter;
}
interface Pending {
  id: number;
  kind: TimingKind;
  from: string;
  to: string;
  /** Where the tap asked to go: `to` follows the commits, this stays. */
  requested: string;
  at: number;
  /** When `begin` ran: [at] can be earlier, the touch's time. */
  begunAt: number;
  /** The finger's lift (its native timestamp), when JS heard it: what the step counts from (#1600). */
  lift: number | null;
  /** When its navigation action was dispatched (`dispatched`); the first one counts. */
  dispatch: number | null;
  /** When the UI thread made the switch (a worklet's frame time): its first frame counts from it. */
  uiStarted: number | null;
  /** The lift of a gesture that JS only saw begin; its milestones still count from the touch. */
  fingerLift: number | null;
  tap: boolean;
  measurement: {
    kind: TimingKind;
    responseMs?: number;
    firstFrameMs?: number;
    jsFirstFrameMs?: number;
    screen?: string;
  };
  /** The touch it counts instead of (#2786), for a tap's step. */
  interaction: TimedInteraction | undefined;
  screen: boolean;
  response: number | null;
  frame: number | null;
  /** When its first commit that shows a tab, a screen or a route ran its insertion effects. */
  committing: number | null;
  /** Android's frame timing is watching for its first frame on screen (#1569). */
  drawing: boolean;
  /** When that frame finished drawing; null until it's seen. */
  drawn: number | null;
  /** The render spans over `SLOW_RENDER_MS` in its window (#1569), on the session's clock. */
  renders: {
    name: string;
    durationMs: number;
    startedAt: number;
    renderMs?: number;
    commitMs?: number;
    cause?: string;
  }[];
  /** A menu's entrance's UI frames, when they come before its record is written. */
  uiFrames: Omit<TimingFrames, "motion"> | null;
  content: number | null;
  end: number | null;
  background: Set<string>;
  load?: InteractionStamp["load"];
  offline: boolean;
  block: number;
  reads: { operation: string; durationMs: number }[];
  missedFrames: number;
  /** Its late frames, heard while its record still waits for its frame on screen. */
  late: { readonly event: TimingTransition; readonly lanes: LaneFrames } | null;
  /** A long-press menu's hold delay: its first frame is counted from the delay elapsing. */
  delayMs: number;
  /** When the UI thread showed a prepared menu's veil (#1611), on the frame clock. */
  veilAt: number | null;
  /** A menu timed beside a tap's still-settling step (#1641): that step, as "push to /artist/12". */
  during: string | null;
}

/** A menu's line, waiting for its window's late JS blocks and its entrance's UI frames. */
interface WaitingMenu {
  readonly id: number;
  menu: TimingLongPressMenu;
  readonly from: number;
  readonly to: number;
}

/**
 * How long a settled step's record waits for Android to report its first frame on screen (#1569):
 * the native observer gives up 2 s after the commit, so a step settled after that never waits long.
 */
const DRAWN_WAIT_MS = 2000;

/** A touch JS heard this long ago, still held, made nothing that's beginning now. */
const TOUCH_LIFE_MS = 60_000;

export const createTimingSession = (ports: Ports) => {
  let nextId = 0;
  let route = "/";
  let pending: Pending | null = null;
  /**
   * A long-press menu opened while a tap's step still settles (#1641), timed beside it: that step
   * stays the one under way, and this one's settling settles nothing else.
   */
  let beside: Pending | null = null;
  let touchAt: number | undefined;
  let touchEndedAt: number | undefined;
  /** When JS heard the touch: its age is judged from here, so blocked JS never expires it. */
  let touchHeardAt: number | undefined;
  /** The current touch's lift, its native timestamp, when JS heard one (#1600). */
  let touchLiftAt: number | undefined;
  /** The step a press began before JS heard its touch's lift: that lift is its own. */
  let liftOwner: Pending | null = null;
  let settled = false;
  let since = ports.wallNow();
  let lastSummary: number | null = null;
  let taps: TimingTap[] = [];
  let measurements: Pending["measurement"][] = [];
  let screens: TimingScreen[] = [];
  let hitches: number[] = [];
  let lostTaps = 0;
  const completedScreens = new Map<number, { missedFrames: number }>();
  const transitions = new Set<(event: TimingTransition) => void>();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const emit = (p: Pending, phase: TimingTransition["phase"]) => {
    if (!p.tap) return;
    for (const listener of transitions)
      listener({ id: p.id, at: p.at, kind: p.kind, from: p.from, to: p.to, phase });
  };
  const write = (line: string | null, kind?: string) => {
    if (line !== null) ports.write(line, kind);
  };
  const slowTaps = createSlowTapLines({
    write: (line) => ports.write(line, "slow tap"),
    later: ports.later,
  });
  /** Late frames go in their slow tap's line; a quick tap's only when they were a stutter. */
  const tellLate = (event: TimingTransition, lanes: LaneFrames) => {
    if (!slowTaps.missed(event.id, lanes) && stuttered(lanes))
      write(lateFramesLine(event, lanes), "missed frames");
  };
  const menus: WaitingMenu[] = [];
  const writeMenu = (entry: WaitingMenu) => {
    const index = menus.indexOf(entry);
    if (index === -1) return;
    menus.splice(index, 1);
    ports.write(longPressMenuLine(entry.menu), "menu");
  };
  const context = (p: Pending) => {
    const current = ports.context();
    for (const name of current.background) p.background.add(name);
    p.offline ||= current.offline;
  };
  /** Settled steps whose record waits for their first frame on screen (#1569). */
  const held = new Map<number, Pending>();
  /** What [p] counts from, and its hold, JS's wait and its dispatch (#1600). */
  const split = (p: Pending) =>
    timingSplit({
      downAt: p.at,
      pressAt: p.begunAt,
      ...(p.lift === null ? {} : { liftAt: p.lift }),
      ...(p.dispatch === null ? {} : { dispatchAt: p.dispatch }),
    });
  const zeroOf = (p: Pending): number => split(p).zeroAt;
  const stamp = (p: Pending | null, outcome: InteractionStamp["outcome"]) => {
    if (!p?.tap || !ports.attempt) return;
    ports.attempt({
      ...(p.load ? { load: p.load } : {}),
      id: p.id,
      kind: p.kind,
      outcome,
      inputMs: zeroOf(p) + p.delayMs,
      origin: p.kind === "longPressMenu" ? "hold" : p.lift === null ? "fallback" : "lift",
      dispatchMs: p.dispatch,
      responseMs: p.response,
      commitMs: p.committing,
      contentMs: p.content,
      jsFrameMs: p.frame,
      drawMs: p.drawn,
      endMs: p.end,
    });
  };
  const rendersOf = (p: Pending, zero: number): TimingRender[] =>
    p.renders.map(({ name, durationMs, startedAt, renderMs, commitMs, cause }) => ({
      name,
      durationMs,
      offsetMs: startedAt - zero,
      ...(renderMs === undefined ? {} : { renderMs }),
      ...(commitMs === undefined ? {} : { commitMs }),
      ...(cause === undefined ? {} : { cause }),
    }));
  /**
   * The settled [p]'s record and lines: its first frame is the one on screen when Android
   * reported it, with JS's frame second, else JS's.
   */
  const record = (p: Pending) => {
    held.delete(p.id);
    stamp(p, "settled");
    const frame = p.frame!;
    // Budgets count from the lift (#1600); the hold and JS's wait are shown apart.
    const { zeroAt: zero, ...parts } = split(p);
    // A step isn't settled before its first frame is on screen: its line and window run to then.
    const settledAt = Math.max(p.content!, p.end!, frame, p.drawn ?? frame);
    const firstFrameMs = (p.drawn ?? frame) - zero - p.delayMs;
    const jsFirstFrameMs = frame - zero - p.delayMs;
    const jsFrame = p.drawn === null ? {} : { jsFirstFrameMs };
    const renders = rendersOf(p, zero);
    const screen = p.screen
      ? {
          route: p.to,
          firstFrameMs,
          ...jsFrame,
          contentMs: p.content! - zero,
          reads: p.reads,
          missedFrames: p.missedFrames,
        }
      : null;
    let screenTold = false;
    if (p.response !== null && p.kind !== "longPressMenu")
      p.measurement.responseMs = p.response - zero;
    p.measurement.firstFrameMs = firstFrameMs;
    if (p.drawn !== null) p.measurement.jsFirstFrameMs = jsFirstFrameMs;
    if (p.kind === "longPressMenu") {
      const entry: WaitingMenu = {
        id: p.id,
        menu: {
          from: p.from,
          delayMs: p.delayMs,
          firstFrameMs,
          ...jsFrame,
          ...(p.veilAt === null ? {} : { veilMs: Math.max(0, p.veilAt - zero - p.delayMs) }),
          ...(p.during === null ? {} : { during: p.during }),
          background: [...p.background],
          offline: p.offline,
          longestJsBlockMs: p.block,
          frames: p.uiFrames,
          renders,
        },
        from: p.at,
        to: settledAt,
      };
      measurements.push(p.measurement);
      menus.push(entry);
      ports.later(TAP_BLOCKS_WAIT_MS, () => writeMenu(entry));
    } else if (p.tap) {
      const sample: TimingTap = {
        kind: p.kind,
        from: p.from,
        to: p.to,
        ...parts,
        responseMs: p.response! - zero,
        firstFrameMs,
        ...jsFrame,
        settledMs: settledAt - zero,
        ...(p.fingerLift === null ? {} : { fingerLiftMs: p.fingerLift - zero }),
        background: [...p.background],
        offline: p.offline,
        longestJsBlockMs: p.block,
        renders,
      };
      taps.push(sample);
      screenTold =
        ports.folds === true &&
        screen !== null &&
        screenBudgetExceeded(screen) &&
        timingBudgetExceeded(sample);
      slowTaps.settled(
        screenTold ? { ...sample, slowScreen: screen! } : sample,
        p.at,
        settledAt,
        p.id,
      );
    }
    if (p.late !== null) tellLate(p.late.event, p.late.lanes);
    if (screen !== null) {
      screens.push(screen);
      completedScreens.set(p.id, screen);
      if (!screenTold) write(slowScreenLine(screen), "slow screen");
    }
  };
  /** Records the settled [p], or holds it a while for its frame on screen. */
  const settle = (p: Pending) => {
    context(p);
    // Settling doesn't wait for the frame on screen: only the record does, for a while.
    if (p.drawing && p.drawn === null) {
      held.set(p.id, p);
      ports.later(DRAWN_WAIT_MS, () => {
        if (held.get(p.id) === p) record(p);
      });
    } else record(p);
  };
  /** The menu beside a tap's step settled: it's recorded, and the screen's settling is left alone. */
  const finishBeside = () => {
    const p = beside;
    if (
      p === null ||
      p.response === null ||
      p.frame === null ||
      p.content === null ||
      p.end === null
    )
      return;
    beside = null;
    settle(p);
  };
  const finish = () => {
    const p = pending;
    if (
      p === null ||
      p.response === null ||
      p.frame === null ||
      p.content === null ||
      p.end === null
    )
      return;
    settle(p);
    pending = null;
    settled = true;
    // Finalize before callbacks: a listener may navigate, or return late UI-thread frame totals.
    emit(p, "settled");
    notify();
  };
  /** A long press ended before its menu settled: no timed kind counts it, so its touch does. */
  const uncounted = (p: Pending | null) => {
    if (p?.kind === "longPressMenu" && p.interaction !== undefined)
      ports.interactions?.untimed(p.interaction);
  };
  const cancel = (outcome: "cancelled" | "superseded" = "cancelled") => {
    stamp(beside, outcome);
    stamp(pending, outcome);
    uncounted(beside);
    uncounted(pending);
    beside = null;
    if (pending !== null) emit(pending, "cancelled");
    pending = null;
    settled = false;
    notify();
  };
  const step = (kind: TimingKind, to: string, at: number, tap: boolean, from: string): Pending => {
    const current = ports.context();
    const interaction = tap ? ports.interactions?.timed() : undefined;
    const measurement = {
      kind,
      ...(interaction === undefined ? {} : { screen: interaction.screen }),
    };
    // A long press counts once its menu settles: one that opens none was no menu (#1555).
    if (tap && kind !== "longPressMenu") measurements.push(measurement);
    return {
      id: ++nextId,
      kind,
      from,
      to,
      requested: to,
      at,
      begunAt: ports.now(),
      lift: null,
      dispatch: null,
      uiStarted: null,
      fingerLift: null,
      tap,
      measurement,
      interaction,
      screen: ["tab", "push", "pop", "artistLink", "albumLink", "goToArtist"].includes(kind),
      response: null,
      frame: null,
      committing: null,
      drawing: false,
      drawn: null,
      renders: [],
      uiFrames: null,
      content: null,
      end: null,
      background: new Set(current.background),
      ...(ports.attempt ? { load: observedLoad(current.background, current.playing) } : {}),
      offline: current.offline,
      block: 0,
      reads: [],
      missedFrames: 0,
      late: null,
      delayMs: 0,
      veilAt: null,
      during: null,
    };
  };
  const begin = (
    kind: TimingKind,
    to: string,
    at = ports.now(),
    tap = true,
    from = route,
  ): number => {
    cancel("superseded");
    pending = step(kind, to, at, tap, from);
    emit(pending, "start");
    return pending.id;
  };
  const liveTouch = (): number | undefined => {
    const now = ports.now();
    if (touchAt === undefined || touchHeardAt === undefined) return undefined;
    if (now - touchHeardAt >= TOUCH_LIFE_MS) return undefined;
    if (touchEndedAt !== undefined && now - touchEndedAt >= TOUCH_GRACE_MS) return undefined;
    return touchAt;
  };
  const dropTouch = (): void => {
    touchAt = undefined;
    touchEndedAt = undefined;
    touchHeardAt = undefined;
    touchLiftAt = undefined;
  };
  const forgetTouch = (): void => {
    dropTouch();
    liftOwner = null;
  };
  /** Step [id] under way: the tap's, or a menu's beside it. */
  const under = (id: number): Pending | null =>
    pending?.id === id ? pending : beside?.id === id ? beside : null;
  /** The steps under way and the held ones, whose windows take renders and JS blocks. */
  const underWay = (): Pending[] => [
    ...(pending === null ? [] : [pending]),
    ...(beside === null ? [] : [beside]),
    ...held.values(),
  ];
  const update = (id: number | undefined, set: (p: Pending) => void) => {
    if (id !== undefined && beside?.id === id) {
      set(beside);
      finishBeside();
      return;
    }
    if (pending === null || (id !== undefined && pending.id !== id)) return;
    set(pending);
    finish();
  };
  const session = {
    begin,
    cancel,
    /**
     * A touch began, at its native timestamp; the press it turns into counts from there. A second
     * finger ([first] false) joins the interaction the first one began. [x], [y] is where, in dp.
     */
    touch: (timestamp: number, first = true, x = 0, y = 0): void => {
      if (first) ports.interactions?.touchStarted(x, y);
      const now = ports.now();
      // On Android the stamp shares performance.now()'s clock (see timing.ts), so it is never
      // ahead of now; one that is (another clock, an older RN's epoch) counts from JS hearing it.
      touchAt = Number.isFinite(timestamp) && timestamp <= now ? timestamp : now;
      touchEndedAt = undefined;
      touchHeardAt = now;
      touchLiftAt = undefined;
      liftOwner = null;
    },
    /**
     * The finger lifted, or a native scroll or gesture took the touch over. Timed by when JS
     * hears it, not by the event's timestamp, so blocked JS doesn't expire the press it delays.
     * Past the grace, a Back press or a timer doesn't count from an old scroll (#866).
     *
     * A lift gives its native [timestamp] (the clock `touch` uses): what the press's step counts
     * from (#1600). A take-over gives none. A press can run before the root hears its lift: its
     * step then takes the lift as it comes. [x], [y] is where it lifted; a take-over's position
     * means nothing.
     */
    touchEnded: (timestamp?: number, x = 0, y = 0): void => {
      if (timestamp === undefined) ports.interactions?.touchTaken();
      else ports.interactions?.touchLifted(x, y);
      const now = ports.now();
      const lift =
        timestamp !== undefined && Number.isFinite(timestamp) && timestamp <= now
          ? timestamp
          : undefined;
      if (touchAt !== undefined && touchEndedAt === undefined) {
        touchEndedAt = now;
        touchLiftAt = lift;
      } else if (liftOwner !== null && lift !== undefined) liftOwner.lift ??= lift;
      liftOwner = null;
    },
    hasTouch: (): boolean => liveTouch() !== undefined,
    /**
     * Android's Back, before the handler it reaches begins anything. No finger is on Wave's screen
     * then, so a touch JS still holds lost its end: Android drops the events of a view removed
     * under the finger (a slot's long press into edit mode). Back counts from itself, not from that
     * touch seconds ago (#1488). A touch whose end JS heard stays for its grace: the system's back
     * gesture takes over a touch that began on Wave's screen (#866).
     */
    backPressed: (): void => {
      ports.interactions?.back();
      if (touchAt === undefined || touchEndedAt !== undefined) return;
      if (liveTouch() !== undefined) write(lostTouchEndLine(ports.now() - touchAt));
      forgetTouch();
    },
    /** The app left the screen: the touch's end may never come. */
    forgetTouch: (): void => {
      ports.interactions?.left();
      forgetTouch();
    },
    /** A gesture counted from the touch that made it (or from now, with none), using that touch up. */
    beginTouched: (kind: TimingKind, to: string, from?: string): number => {
      const live = liveTouch();
      const ended = touchEndedAt !== undefined;
      const lift = touchLiftAt;
      dropTouch();
      const id = begin(kind, to, live ?? ports.now(), true, from ?? route);
      const p = pending!;
      if (live !== undefined) {
        p.lift = lift ?? null;
        liftOwner = ended ? null : p;
      } else liftOwner = null;
      return id;
    },
    /**
     * The step under way dispatched its navigation action (React Navigation's container handled
     * it), or Now Playing's spring started (#1600). The first after the press counts.
     */
    dispatched: (): void => {
      if (pending !== null) pending.dispatch ??= ports.now();
    },
    /**
     * The UI thread made [id]'s switch at [atMs], a worklet's frame time (#1600): its first frame
     * on screen is the first frame begun after it, not one after a commit.
     */
    uiStarted: (id: number, atMs: number): void => {
      const p = under(id);
      if (p !== null) p.uiStarted ??= atMs;
    },
    /** The gesture that began [id] let go at [atMs]: its line also counts from there. */
    fingerLifted: (id: number, atMs: number): void => {
      const p = under(id);
      if (p !== null) p.fingerLift ??= atMs;
    },
    /**
     * A long press's delay elapsed and its handler is opening a menu: the step counts from the
     * finger down at [at] (the touch's timestamp), its first frame from [at] + [delayMs] (#1555).
     * Its touch stays: the finger is still down, sliding onto an entry. A menu opens over the
     * screen, not instead of it: a tap's step still settling (a push whose content is loading)
     * goes on, and this menu is timed beside it (#1641), its line naming that step. An older
     * menu's step is superseded.
     */
    beginLongPressMenu: (at: number, delayMs: number, from?: string): number => {
      if (pending?.tap && pending.kind !== "longPressMenu") {
        uncounted(beside);
        const p = step("longPressMenu", "menu", at, true, from ?? route);
        p.delayMs = delayMs;
        p.during = `${pending.kind} to ${pending.to}`;
        stamp(beside, "superseded");
        beside = p;
        return p.id;
      }
      const id = begin("longPressMenu", "menu", at, true, from ?? route);
      pending!.delayMs = delayMs;
      return id;
    },
    /** The UI thread showed long-press menu [id]'s veil at [atMs], before JS heard the delay (#1611). */
    veil: (id: number, atMs: number): void => {
      const p = under(id);
      if (p?.kind === "longPressMenu") p.veilAt ??= atMs;
    },
    /** [id]'s tap opened nothing: it ends unmeasured, and the screen it was made on is settled. */
    dismiss: (id: number): void => {
      // A menu beside a tap's step leaves that step, and the screen's settling, alone (#1641).
      if (beside?.id === id) {
        stamp(beside, "dismissed");
        uncounted(beside);
        beside = null;
        return;
      }
      if (pending === null || pending.id !== id) return;
      const p = pending;
      stamp(p, "dismissed");
      uncounted(p);
      pending = null;
      // Unlike `cancel` (a newer tap or backgrounding), nothing else will settle this screen.
      settled = true;
      emit(p, "cancelled");
      notify();
    },
    reclassify: (kind: TimingKind, to: string): number | null => {
      if (pending === null) return null;
      pending.measurement.kind = kind;
      pending.kind = kind;
      pending.to = to;
      pending.requested = to;
      pending.screen = kind !== "choiceCard";
      return pending.id;
    },
    active: () =>
      pending === null
        ? null
        : { id: pending.id, kind: pending.kind, to: pending.to, at: pending.at },
    route: () => route,
    routeCommitted: (path: string): number | null => {
      route = path;
      if (pending === null) begin("push", path, ports.now(), false);
      const p = pending!;
      if (!p.screen) return null;
      if (p.kind === "tab") {
        const target =
          p.requested
            .split("?")[0]!
            .replace(/\/\([^/]+\)/g, "")
            .replace(/\/$/, "") || "/";
        // A restored stack can commit its pushed screen instead of the tab root. Home and
        // Search show screens pushed over the tabs; every other tab keeps its own under its
        // path, so any other commit is an intermediate one on the way there.
        const inTarget = path === target || (target !== "/" && path.startsWith(`${target}/`));
        const showsPushed =
          (target === TAB_PATH.index || target === TAB_PATH.search) && tabOfPath(path) === null;
        if (!inTarget && !showsPushed) return null;
      }
      p.to = path;
      p.response ??= ports.now();
      p.measurement.responseMs = p.response - zeroOf(p);
      return p.id;
    },
    response: (id?: number) =>
      update(id, (p) => {
        p.response ??= ports.now();
        // A menu's response would hold its delay, which has no budget: only its first frame counts.
        if (p.kind !== "longPressMenu") p.measurement.responseMs = p.response - zeroOf(p);
      }),
    frame: (id?: number) =>
      update(id, (p) => {
        p.frame ??= ports.now();
        p.measurement.firstFrameMs = p.frame - zeroOf(p) - p.delayMs;
      }),
    /**
     * A commit that shows a tab, a screen or a route is under way (an insertion effect). The step
     * under way keeps its first: one before the step began is another navigation's.
     */
    committing: () => {
      if (pending !== null) pending.committing ??= ports.now();
    },
    /**
     * What Android's frame timing counts [id]'s first frame from (#1569): its first commit's
     * stamp, else now with when its step began ([sinceMs]): an unstamped surface, menu or
     * re-focus asks after its commit, so native takes the last mount scheduled since then. A
     * stale step's question counts from now.
     */
    firstFrameFrom: (id: number): { atMs: number; sinceMs?: number; ui?: true } => {
      const p = under(id);
      if (p === null) return { atMs: ports.now() };
      if (p.uiStarted !== null) return { atMs: p.uiStarted, ui: true };
      if (p.committing !== null) return { atMs: p.committing };
      return { atMs: ports.now(), sinceMs: p.begunAt };
    },
    /** Android's frame timing is watching for [id]'s first frame on screen (#1569). */
    drawing: (id: number) => {
      const p = under(id);
      if (p !== null) p.drawing = true;
    },
    /**
     * Android drew [id]'s first frame on screen, finishing at [at] (performance.now()'s clock), or
     * never saw it (null). A step settled meanwhile is recorded now.
     */
    drawn: (id: number, at: number | null) => {
      const p = under(id) ?? held.get(id);
      if (p === undefined || p.drawn !== null) return;
      if (at === null) p.drawing = false;
      else p.drawn = at;
      if (held.get(id) === p) record(p);
    },
    /** A screen or section rendered from [startedAt] for [durationMs] (`useRenderCost`). */
    render: (
      name: string,
      startedAt: number,
      durationMs: number,
      renderMs?: number,
      commitMs?: number,
      cause?: string,
    ) => {
      if (durationMs <= SLOW_RENDER_MS) return;
      for (const p of underWay()) {
        if (startedAt < p.at || p.renders.length >= 50) continue;
        if (held.get(p.id) === p && startedAt > Math.max(p.content!, p.end!, p.frame!)) continue;
        p.renders.push({
          name,
          durationMs,
          startedAt,
          ...(renderMs === undefined ? {} : { renderMs }),
          ...(commitMs === undefined ? {} : { commitMs }),
          ...(cause === undefined ? {} : { cause }),
        });
      }
    },
    content: (id?: number) =>
      update(id, (p) => {
        p.content ??= ports.now();
      }),
    end: (id?: number) =>
      update(id, (p) => {
        p.end ??= ports.now();
      }),
    isSettled: () => settled,
    onSettled: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onTransition: (listener: (event: TimingTransition) => void): (() => void) => {
      transitions.add(listener);
      return () => {
        transitions.delete(listener);
      };
    },
    read: (operation: string, durationMs: number) => {
      if (pending?.screen && pending.reads.length < 50)
        pending.reads.push({ operation, durationMs });
    },
    jsBlock: (startTime: number, durationMs: number) => {
      // A held step's window runs on until its frame on screen comes: any block since it began counts.
      for (const p of underWay())
        if (startTime + durationMs >= p.at) p.block = Math.max(p.block, durationMs);
      slowTaps.block(startTime, durationMs);
      for (const entry of menus)
        if (startTime <= entry.to && startTime + durationMs >= entry.from)
          entry.menu = {
            ...entry.menu,
            longestJsBlockMs: Math.max(entry.menu.longestJsBlockMs ?? 0, durationMs),
          };
    },
    backgroundChanged: () => {
      if (pending !== null) context(pending);
      if (beside !== null) context(beside);
    },
    frames: (id: number, missed: number) => {
      const p = pending?.id === id ? pending : held.get(id);
      if (p !== undefined) p.missedFrames += missed;
      else {
        const screen = completedScreens.get(id);
        if (screen !== undefined) screen.missedFrames += missed;
      }
    },
    /** Transition [event]'s late frames on both threads, for its tap's line or one of their own. */
    lateFrames: (event: TimingTransition, lanes: LaneFrames) => {
      session.frames(event.id, (lanes.JS?.count ?? 0) + (lanes.UI?.count ?? 0));
      const waiting = held.get(event.id);
      if (waiting === undefined) tellLate(event, lanes);
      else waiting.late = { event, lanes };
    },
    /** A settled menu's UI-thread frames: its entrance's, after the delay, when they were marked. */
    uiFrames: (id: number, frames: TimingFrames) => {
      const waiting = held.get(id);
      if (waiting !== undefined) {
        const { count, longestGapMs } = frames.motion ?? frames;
        waiting.uiFrames = { count, longestGapMs };
        return;
      }
      const entry = menus.find((menu) => menu.id === id);
      if (entry !== undefined) {
        const { count, longestGapMs } = frames.motion ?? frames;
        entry.menu = { ...entry.menu, frames: { count, longestGapMs } };
      }
    },
    hitch: (durationMs: number) => {
      hitches.push(durationMs);
    },
    lost: () => {
      lostTaps++;
    },
    /** A short return doesn't discard samples. Only an actual summary advances the window. */
    leave: () => {
      // `record` deletes each from `held`: a Map iteration allows that.
      for (const p of held.values()) record(p);
      slowTaps.flush();
      for (const entry of menus.splice(0)) ports.write(longPressMenuLine(entry.menu), "menu");
      const now = ports.wallNow();
      if (lastSummary !== null && now - lastSummary < TIMING_BUDGETS.summaryIntervalMs) return;
      const interactions = ports.interactions?.take();
      if (measurements.length === 0 && !interactions?.length) return;
      write(
        speedSummaryLine({
          since,
          ...ports.build(),
          taps,
          measurements,
          screens,
          hitches,
          lostTaps,
          ...(interactions === undefined ? {} : { interactions }),
        }),
      );
      for (const line of ports.counted?.(since) ?? []) write(line);
      lastSummary = now;
      since = now;
      taps = [];
      measurements = [];
      screens = [];
      completedScreens.clear();
      hitches = [];
      lostTaps = 0;
    },
  };
  return session;
};
