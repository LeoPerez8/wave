/**
 * Now Playing's progress bar (#3322): how it moves and what it draws. The line past the dot is
 * straight at rest and becomes a wave only where something moves it: the finger, or one packet of
 * three crests. The played part keeps its wave. Everything here is a worklet, run on the UI thread.
 */

import { GHOST_WAVE } from "./ghostWave.ts";

/** The bar's look, in dp. */
export const PROGRESS_BAR = {
  /** The playing song's underline, scaled up. */
  wavelength: 16,
  amplitude: 2.5,
  stroke: 2,
  heldStroke: 4,
  dotRadius: 6,
  heldDotRadius: 8,
  /** What the dot grows by for a moment as a packet leaves or reaches it. */
  dotSwell: 1.2,
  /** Extra crest height under a finger, and the most its speed adds. */
  touchLift: 1.4,
  speedLift: 6.7,
} as const;

/** How often a packet calls while the network holds the song up, and how long each one lives. */
const CALLS = {
  offline: { everyMs: GHOST_WAVE.offlinePeriodMs, runMs: 1500 },
  slow: { everyMs: GHOST_WAVE.slowPeriodMs, runMs: 2250 },
} as const;

const HALF_WAVE = 8;
/** One cubic each, from grid point to grid point. */
const STEP = 4;
/** Half the width of the calm stretch around the dot. */
const NOTCH = 7;
const PACKET_HEIGHT = 7;
const PACKET_REACH = 22;
/** A packet that only calls, or stands still, is this much lower. */
const CALL_SCALE = 0.72;
const SWELL_MS = 220;
/** The longest the bar waits for the player to report the song it skipped to. */
const HOLD_MS = 1000;

type ProgressBarWait = keyof typeof CALLS;
export type ProgressBarDirection = 1 | -1;

/** What the bar follows. Lengths in dp from its left end. */
export interface ProgressBarInput {
  readonly width: number;
  /** The song's position, or a release's until its seek shows. */
  readonly position: number;
  /** Where the finger is while it is down. */
  readonly finger: number | null;
  readonly playing: boolean;
  /** The network holds the song up. */
  readonly waiting: ProgressBarWait | null;
  /** The connection came back to a song its wait had left paused. */
  readonly returned: boolean;
  /** The width and the song's length are known. */
  readonly ready: boolean;
  /** Nothing travels: Remove animations, or the bar is out of sight. */
  readonly still: boolean;
}

interface Packet {
  at: number;
  direction: ProgressBarDirection;
  /** dp per ms. */
  speed: number;
  height: number;
  /** 0 to 1: it comes in, and a calmed one goes out. */
  gain: number;
  dying: boolean;
  landed: boolean;
  /** The room it left with, and how much of its full size that allows. */
  room: number;
  fit: number;
  /** Set while it only calls: it dies on the way. */
  call: { from: number; progress: number; runMs: number } | null;
}

/** The dot's way to another song's start: on past the end, or back along the line. */
interface Flight {
  kind: "on" | "back";
  direction: ProgressBarDirection;
  ms: number;
  runMs: number;
  from: number;
  at: number;
  tailFrom: number;
  sent: boolean;
}

interface State {
  packet: Packet | null;
  flight: Flight | null;
  press: number;
  speed: number;
  velocity: number;
  /** How far the lift trails the finger. */
  wake: number;
  /** Where the played part starts while it slides out after the dot. */
  tail: number;
  dot: number;
  swellMs: number;
  /** Until the next call. */
  callMs: number;
  /** A packet asked for before the bar was ready. */
  owed: ProgressBarDirection | null;
  /** The position is still the song left behind's: the bar is at 0 until it moves. */
  hold: { from: number; last: number; ms: number } | null;
  /** The song goes on from here while the player loads it again. */
  stay: { at: number; ms: number } | null;
  /** The input the last step saw. */
  seen: ProgressBarInput;
  drawn: boolean;
}

/** The bar between two frames. Only this module looks inside. */
export type ProgressBarState = {
  readonly [K in keyof State]: State[K] extends object | null ? Readonly<State[K]> : State[K];
};

export interface ProgressBarShape {
  readonly width: number;
  /** Where the dot is, and the two paths meet. */
  readonly join: number;
  readonly tail: number;
  readonly dotRadius: number;
  readonly stroke: number;
  /** The finger's lift on both sides, and the resting wave it brings to the line ahead. */
  readonly lift: number;
  readonly fill: number;
  readonly wake: number;
  readonly packet: { readonly at: number; readonly height: number; readonly reach: number } | null;
}

const clamp = (x: number, low: number, high: number): number => {
  "worklet";
  return x < low ? low : x > high ? high : x;
};

const smooth = (x: number): number => {
  "worklet";
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

const inOut = (x: number): number => {
  "worklet";
  const t = clamp(x, 0, 1);
  return t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
};

/** [value] on its way to [target], settling exactly on it. */
const ease = (value: number, target: number, ms: number, tau: number): number => {
  "worklet";
  return Math.abs(target - value) < 0.002
    ? target
    : value + (target - value) * (1 - Math.exp(-ms / tau));
};

/** How long a packet takes to cross [room]. */
const crossMs = (room: number): number => {
  "worklet";
  return 240 + 1.35 * room;
};

const songAt = (state: ProgressBarState, input: ProgressBarInput): number => {
  "worklet";
  if (state.hold !== null) return 0;
  const position = clamp(input.position, 0, input.width);
  return state.stay !== null && position < state.stay.at - 3 ? state.stay.at : position;
};

const joinAt = (state: ProgressBarState, input: ProgressBarInput): number => {
  "worklet";
  if (input.finger !== null) return clamp(input.finger, 0, input.width);
  return state.flight === null ? songAt(state, input) : state.flight.at;
};

const copyOf = (state: ProgressBarState): State => {
  "worklet";
  const { packet, flight, hold, stay } = state;
  return {
    ...state,
    packet:
      packet === null
        ? null
        : { ...packet, call: packet.call === null ? null : { ...packet.call } },
    flight: flight === null ? null : { ...flight },
    hold: hold === null ? null : { ...hold },
    stay: stay === null ? null : { ...stay },
  };
};

const calm = (state: State): void => {
  "worklet";
  if (state.packet !== null) state.packet.dying = true;
};

/** Sends a packet along the line. There is one at most: a living one goes on, or turns round. */
const launch = (state: State, input: ProgressBarInput, direction: ProgressBarDirection): void => {
  "worklet";
  if (input.still || input.finger !== null) return;
  if (!input.ready) {
    state.owed = direction;
    return;
  }
  state.owed = null;
  const { width } = input;
  const { packet } = state;
  if (packet !== null) {
    if (packet.call !== null || packet.direction !== direction)
      packet.speed = width / crossMs(width);
    packet.call = null;
    packet.direction = direction;
    packet.dying = false;
    packet.landed = false;
    return;
  }
  const join = joinAt(state, input);
  const room = direction > 0 ? width - join : width;
  if (direction > 0) state.swellMs = 0;
  if (room < HALF_WAVE) return;
  const fit = clamp(room / 44, 0, 1);
  state.packet = {
    at: direction > 0 ? join : width,
    direction,
    speed: room / crossMs(room),
    height: PACKET_HEIGHT * fit,
    gain: 1,
    dying: false,
    landed: false,
    room,
    fit,
    call: null,
  };
};

const call = (state: State, input: ProgressBarInput, wait: ProgressBarWait): void => {
  "worklet";
  const from = joinAt(state, input);
  const room = input.width - from;
  state.swellMs = 0;
  if (room < HALF_WAVE) return;
  state.packet = {
    at: from,
    direction: 1,
    speed: 0,
    height: 0,
    gain: 1,
    dying: false,
    landed: false,
    room,
    fit: clamp(room / 44, 0, 1),
    call: { from, progress: 0, runMs: CALLS[wait].runMs },
  };
};

/** The bar as a screen first draws it: at rest, whatever is playing. */
export const progressBarAtRest = (input: ProgressBarInput): ProgressBarState => ({
  packet: null,
  flight: null,
  press: 0,
  speed: 0,
  velocity: 0,
  wake: 0,
  tail: 0,
  dot: 1,
  swellMs: SWELL_MS,
  callMs: 0,
  owed: null,
  hold: null,
  stay: null,
  seen: { ...input, waiting: null },
  drawn: false,
});

/** What changed since the last step. */
const notice = (state: State, input: ProgressBarInput): void => {
  "worklet";
  const { seen } = state;
  state.seen = input;
  if (input.finger !== null && seen.finger === null) {
    state.velocity = 0;
    state.wake = 0;
    state.flight = null;
    state.hold = null;
    state.stay = null;
    calm(state);
  } else if (input.finger === null && seen.finger !== null) {
    state.callMs = 0;
  }
  if (!input.playing) state.owed = null;
  if (input.waiting !== seen.waiting) {
    state.callMs = 0;
    // A dot already on its way to the next song lets that song's packet go as it lands.
    if (input.waiting === null && (input.playing || input.returned) && state.flight?.kind !== "on")
      launch(state, input, 1);
  }
  if (seen.playing && !input.playing && !input.returned) calm(state);
  else if (input.playing && input.waiting === null && (!seen.playing || state.owed !== null))
    launch(state, input, state.owed ?? 1);
};

const stepHold = (state: State, input: ProgressBarInput, ms: number): void => {
  "worklet";
  const { hold, stay } = state;
  // A stream says how long it is only once it loads.
  if (stay !== null && input.ready) {
    stay.ms += ms;
    if (stay.ms > HOLD_MS) state.stay = null;
  }
  if (hold === null) return;
  hold.ms += ms;
  if (hold.ms > HOLD_MS || input.position < hold.from - 0.5 || input.position > hold.last + 3)
    state.hold = null;
  else hold.last = input.position;
};

const stepFinger = (
  state: State,
  input: ProgressBarInput,
  last: number | null,
  ms: number,
  realMs: number,
): void => {
  "worklet";
  const { finger, still } = input;
  if (finger === null) state.velocity = 0;
  else {
    const now = ((finger - (last ?? finger)) / Math.max(1, realMs)) * 1000;
    state.velocity += (now - state.velocity) * (1 - Math.exp(-realMs / 30));
    if (Math.abs(state.velocity) < 0.1) state.velocity = 0;
  }
  const down = finger === null ? 0 : 1;
  if (still) {
    state.press = down;
    state.speed = 0;
    state.wake = 0;
    return;
  }
  state.press = ease(state.press, down, ms, 68);
  const lift = PROGRESS_BAR.speedLift * Math.min(1, Math.abs(state.velocity) / 850);
  state.speed = ease(state.speed, lift, ms, lift > state.speed ? 40 : 125);
  state.wake = ease(state.wake, clamp(state.velocity * 0.011, -9, 9), ms, 70);
};

const stepFlight = (state: State, input: ProgressBarInput, ms: number): void => {
  "worklet";
  const { flight } = state;
  if (flight === null) {
    state.tail = ease(state.tail, 0, ms, 40);
    state.dot = ease(state.dot, input.ready || state.stay !== null ? 1 : 0, ms, 45);
    return;
  }
  flight.ms += ms;
  const done = clamp(flight.ms / flight.runMs, 0, 1);
  const plays = input.playing && input.waiting === null;
  if (flight.kind === "back") {
    const left = (1 - done) ** 3;
    flight.at = flight.from + (songAt(state, input) - flight.from) * (1 - left);
    state.tail = flight.tailFrom * left;
    state.dot = ease(state.dot, 1, ms, 40);
    if (flight.direction > 0 && !flight.sent && flight.ms > flight.runMs * 0.7) {
      flight.sent = true;
      if (plays) launch(state, input, 1);
    }
    if (done >= 1) state.flight = null;
    return;
  }
  const { width } = input;
  flight.at = flight.from + (width - flight.from) * inOut(done / 0.8);
  state.tail = flight.tailFrom + (width - flight.tailFrom) * inOut((done - 0.2) / 0.8);
  state.dot = 1 - smooth((flight.at - (width - 26)) / 26);
  if (done < 1) return;
  state.tail = 0;
  state.dot = 0;
  state.flight = null;
  if (plays) launch(state, input, 1);
};

const stepCalls = (state: State, input: ProgressBarInput, ms: number): void => {
  "worklet";
  const { packet } = state;
  if (input.waiting === null || !input.ready) {
    if (packet !== null && packet.call !== null) packet.dying = true;
    return;
  }
  if (input.finger !== null || state.flight !== null) return;
  state.callMs -= ms;
  if (state.callMs > 0 || (packet !== null && !(packet.dying && packet.gain < 0.1))) return;
  state.packet = null;
  call(state, input, input.waiting);
  state.callMs = CALLS[input.waiting].everyMs;
};

const stepPacket = (state: State, input: ProgressBarInput, ms: number): void => {
  "worklet";
  const { packet } = state;
  if (packet === null) return;
  packet.gain = packet.dying ? packet.gain * Math.exp(-ms / 45) : ease(packet.gain, 1, ms, 60);
  let gone = packet.gain < 0.02;
  const calling = packet.call;
  if (calling !== null) {
    calling.progress += ms / calling.runMs;
    const run = clamp(calling.progress, 0, 1);
    packet.at = calling.from + 0.78 * packet.room * (1 - (1 - run) ** 1.6);
    packet.height = PACKET_HEIGHT * CALL_SCALE * packet.fit * (1 - smooth((run - 0.2) / 0.8));
    if (run >= 1) gone = true;
  } else {
    const join = joinAt(state, input);
    packet.at += packet.direction * packet.speed * ms;
    if (packet.direction < 0 && !packet.landed && packet.at < join + 20) {
      packet.landed = true;
      state.swellMs = 0;
    }
    packet.height = ease(packet.height, PACKET_HEIGHT * packet.fit, ms, 60);
    if (packet.direction > 0 ? packet.at >= input.width : packet.at <= join + 1) gone = true;
  }
  if (gone) state.packet = null;
};

/**
 * The bar [ms] later. [realMs] is the same time on the clock, which the finger's speed goes by when
 * Android scales animations, and [asleepMs] what passed since a bar at rest last stepped.
 */
export const stepProgressBar = (
  before: ProgressBarState,
  input: ProgressBarInput,
  ms: number,
  realMs: number = ms,
  asleepMs = 0,
): ProgressBarState => {
  "worklet";
  const state = copyOf(before);
  const lastFinger = before.seen.finger;
  state.callMs -= asleepMs;
  notice(state, input);
  if (input.ready && !state.drawn) {
    state.drawn = true;
    state.dot = 1;
  }
  stepHold(state, input, realMs);
  stepFinger(state, input, lastFinger, ms, realMs);
  if (input.still) {
    state.packet = null;
    state.flight = null;
    state.owed = null;
    state.tail = 0;
    state.dot = input.ready || state.stay !== null ? 1 : 0;
    state.swellMs = SWELL_MS;
    return state;
  }
  state.swellMs = Math.min(SWELL_MS, state.swellMs + ms);
  stepFlight(state, input, ms);
  stepCalls(state, input, ms);
  stepPacket(state, input, ms);
  return state;
};

/** Another song, or this one from its start: the dot leaves [from], where it was last drawn. */
export const skipProgressBar = (
  before: ProgressBarState,
  input: ProgressBarInput,
  direction: ProgressBarDirection,
  from: number,
): ProgressBarState => {
  "worklet";
  const state = copyOf(before);
  state.hold = input.position > 1 ? { from: input.position, last: input.position, ms: 0 } : null;
  state.stay = null;
  if (input.waiting !== null) state.callMs = 0;
  if (state.packet !== null && state.packet.call !== null) calm(state);
  if (input.still || input.finger !== null) return state;
  const on = direction > 0 && from > 24;
  if (state.flight === null || state.flight.kind !== "on" || direction < 0)
    state.flight = {
      kind: on ? "on" : "back",
      direction,
      ms: 0,
      runMs: on ? 200 + 0.5 * (input.width - from) : clamp(180 + 0.7 * from, 180, 390),
      from,
      at: from,
      tailFrom: state.tail,
      sent: false,
    };
  if (direction < 0 && input.playing && input.waiting === null) launch(state, input, -1);
  return state;
};

/** The same song loads again, from another file: the dot stays, whatever the player says meanwhile. */
export const stayProgressBar = (
  before: ProgressBarState,
  input: ProgressBarInput,
): ProgressBarState => {
  "worklet";
  const state = copyOf(before);
  if (state.hold === null) state.stay = { at: songAt(state, input), ms: 0 };
  return state;
};

/** The dot goes to a point of the same song. [lifted] marks the place, for a lyric's seek. */
export const seekProgressBar = (
  before: ProgressBarState,
  input: ProgressBarInput,
  lifted: boolean,
): ProgressBarState => {
  "worklet";
  const state = copyOf(before);
  state.flight = null;
  state.hold = null;
  state.stay = null;
  state.callMs = 0;
  calm(state);
  if (lifted && !input.still) state.speed = PROGRESS_BAR.speedLift;
  return state;
};

/** How long the bar stays as it is: 0 while it moves, Infinity until something changes. */
export const progressBarRestMs = (state: ProgressBarState): number => {
  "worklet";
  const { seen } = state;
  const down = seen.finger !== null;
  const rests =
    state.packet === null &&
    state.flight === null &&
    state.hold === null &&
    state.press === (down ? 1 : 0) &&
    state.speed === 0 &&
    state.velocity === 0 &&
    state.wake === 0 &&
    state.tail === 0 &&
    state.dot === (seen.ready || state.stay !== null ? 1 : 0) &&
    (state.stay === null || !seen.ready) &&
    state.swellMs >= SWELL_MS;
  if (!rests) return 0;
  const calls = seen.waiting !== null && seen.ready && !seen.still && !down;
  return calls ? Math.max(0, state.callMs) : Number.POSITIVE_INFINITY;
};

export const progressBarShape = (
  state: ProgressBarState,
  input: ProgressBarInput,
): ProgressBarShape => {
  "worklet";
  const { width } = input;
  const join = joinAt(state, input);
  const moving = state.packet;
  let packet: ProgressBarShape["packet"] = null;
  if (input.still) {
    const room = width - join;
    // One still packet, a third of the way along.
    if (input.waiting !== null && input.ready && input.finger === null && room > HALF_WAVE)
      packet = {
        at: join + Math.max(room / 3, Math.min(room * 0.5, 30)),
        height: PACKET_HEIGHT * CALL_SCALE * clamp(room / 44, 0, 1),
        reach: PACKET_REACH * clamp(room / 70, 0.3, 1),
      };
  } else if (moving !== null) {
    const reach = PACKET_REACH * clamp(moving.room / 70, 0.3, 1);
    // It opens as it leaves the dot, and closes on the end.
    const opens = smooth((moving.at - join) / (1.1 * reach));
    const closes = moving.call !== null ? 1 : smooth((width - moving.at) / (1.5 * reach));
    packet = { at: moving.at, height: moving.height * moving.gain * opens * closes, reach };
  }
  const { press } = state;
  const swell =
    input.still || state.swellMs >= SWELL_MS ? 0 : Math.sin((Math.PI * state.swellMs) / SWELL_MS);
  const held =
    PROGRESS_BAR.dotRadius + (PROGRESS_BAR.heldDotRadius - PROGRESS_BAR.dotRadius) * press;
  return {
    width,
    join,
    tail: state.tail,
    dotRadius: (held + PROGRESS_BAR.dotSwell * swell) * state.dot,
    stroke: PROGRESS_BAR.stroke + (PROGRESS_BAR.heldStroke - PROGRESS_BAR.stroke) * press,
    lift: PROGRESS_BAR.touchLift * press + state.speed,
    fill: PROGRESS_BAR.amplitude * press,
    wake: state.wake,
    packet,
  };
};

const round = (value: number): number => {
  "worklet";
  return Math.round(value * 100) / 100;
};

/** How far the finger's lift reaches, before its trail. */
const liftReach = (lift: number): number => {
  "worklet";
  return 14 + 11 * Math.min(1, lift / 6);
};

/**
 * The wave from [from] to [to], one cubic every 4 dp with its true slope at both ends. Written
 * flat, with no call or object per point: it runs for each one, on each frame that moves.
 */
const curve = (
  shape: ProgressBarShape,
  from: number,
  to: number,
  ahead: boolean,
  start: string,
): string => {
  "worklet";
  const { width, join, tail, packet } = shape;
  const { wake } = shape;
  const base = ahead ? 0 : PROGRESS_BAR.amplitude;
  const lift = shape.lift + (ahead ? shape.fill : 0);
  const lifted = lift > 0.01;
  const centre = join - wake;
  const reach = liftReach(shape.lift);
  const before = wake > 0 ? reach + wake : reach;
  const after = wake < 0 ? reach - wake : reach;
  const carried = ahead && packet !== null && packet.height > 0;
  const packetAt = carried ? packet.at : 0;
  const packetHeight = carried ? packet.height : 0;
  const packetReach = carried ? packet.reach : 1;
  let d = start;
  let x = from;
  let y = 0;
  let slope = 0;
  let step = 0;
  /** The height the path itself has reached, rounded as written. */
  let drawn = 0;
  for (let n = from; ;) {
    const half = Math.floor(n / HALF_WAVE);
    const t = n / HALF_WAVE - half;
    const side = half % 2 === 0 ? -1 : 1;
    let height = base;
    let rise = 0;
    if (lifted) {
      const r = n < centre ? before : after;
      const u = (n - centre) / r;
      if (u > -3.4 && u < 3.4) {
        const g = lift * Math.exp(-u * u);
        height += g;
        rise -= ((2 * u) / r) * g;
      }
    }
    if (carried) {
      const u = (n - packetAt) / packetReach;
      if (u > -3.4 && u < 3.4) {
        const g = packetHeight * Math.exp(-u * u);
        height += g;
        rise -= ((2 * u) / packetReach) * g;
      }
    }
    // Flat at the dot, so it always sits on the line, and at a tail sliding out.
    const near = (n - join) / NOTCH;
    if (near > -3.4 && near < 3.4) {
      const e = Math.exp(-near * near);
      rise = rise * (1 - e) + ((height * 2 * near) / NOTCH) * e;
      height *= 1 - e;
    }
    if (tail > 0) {
      const u = (n - tail) / NOTCH;
      const e = Math.exp(-u * u);
      rise = rise * (1 - e) + ((height * 2 * u) / NOTCH) * e;
      height *= 1 - e;
    }
    // And at the end, whatever phase the bar's width leaves there.
    if (ahead && n > width - HALF_WAVE) {
      const k = Math.max(0, (width - n) / HALF_WAVE);
      const close = k * k * (3 - 2 * k);
      rise = rise * close - (height * 6 * k * (1 - k)) / HALF_WAVE;
      height *= close;
    }
    const lobe = side * 4 * t * (1 - t);
    const nextY = height * lobe;
    const nextSlope = rise * lobe + (height * side * 4 * (1 - 2 * t)) / HALF_WAVE;
    if (n > x) {
      const third = (n - x) / 3;
      const nextDrawn = round(nextY);
      // Between equal steps the first handle mirrors the last one's and x is always the same, so
      // `s` leaves them out: half the numbers to write and to read.
      d +=
        n - x === step
          ? `s2.67 ${round(nextY - nextSlope * third - drawn)} 4 ${round(nextDrawn - drawn)}`
          : `C${round(x + third)} ${round(y + slope * third)} ${round(n - third)} ${round(nextY - nextSlope * third)} ${round(n)} ${nextDrawn}`;
      step = n - x === STEP ? STEP : 0;
      drawn = nextDrawn;
    } else if (d === "") d = `M${round(from)} ${round(nextY)}`;
    x = n;
    y = nextY;
    slope = nextSlope;
    if (n >= to - 0.01) return d;
    n = (Math.floor(n / STEP + 0.001) + 1) * STEP;
    if (to - n < 0.4) n = to;
  }
};

/**
 * [shape] on a screen of [pixels] per dp: places to the pixel, heights to a quarter of one. The bar
 * is drawn again only when this changes, a few times a second while a song just plays.
 */
export const progressBarOnPixels = (shape: ProgressBarShape, pixels: number): ProgressBarShape => {
  "worklet";
  const place = (dp: number): number => Math.round(dp * pixels) / pixels;
  const fine = (dp: number): number => Math.round(dp * pixels * 4) / (pixels * 4);
  const { packet } = shape;
  return {
    width: shape.width,
    join: Math.min(shape.width, place(shape.join)),
    tail: place(shape.tail),
    dotRadius: fine(shape.dotRadius),
    stroke: fine(shape.stroke),
    lift: fine(shape.lift),
    fill: Math.round(shape.fill * 32) / 32,
    wake: place(shape.wake),
    packet:
      packet === null
        ? null
        : { at: place(packet.at), height: fine(packet.height), reach: place(packet.reach) },
  };
};

/**
 * The two SVG paths, meeting at the dot, with their centre line at y = 0. Resting stretches are
 * shorthand; only what moves is computed.
 */
export const progressBarPaths = (
  shape: ProgressBarShape,
): { readonly elapsed: string; readonly remaining: string } => {
  "worklet";
  const { width, join, packet } = shape;
  const tail = Math.min(shape.tail, join);
  const crest = -2 * PROGRESS_BAR.amplitude;
  const lifted = shape.lift + shape.fill > 0.02;
  const reach = (liftReach(shape.lift) + Math.abs(shape.wake)) * 2.7;
  const centre = join - shape.wake;
  let elapsed = "";
  if (join - tail > 0.3) {
    const resting = Math.min(join - 20, lifted ? centre - reach : join);
    const halves = tail > 0 ? 0 : Math.max(0, Math.floor(resting / HALF_WAVE));
    if (halves > 0) {
      elapsed = `M0 0Q4 ${crest} 8 0`;
      for (let i = 2; i <= halves; i++) elapsed += `T${i * HALF_WAVE} 0`;
    }
    elapsed = curve(shape, halves > 0 ? halves * HALF_WAVE : tail, join, false, elapsed);
  }
  let remaining = tail > 0 ? `M0 0L${round(tail)} 0` : "";
  if (width - join > 0.3) {
    let from = width;
    let to = join;
    if (lifted) {
      from = join;
      to = centre + reach;
    }
    if (packet !== null && packet.height > 0.02) {
      from = Math.min(from, packet.at - packet.reach * 2.7);
      to = Math.max(to, packet.at + packet.reach * 2.7);
    }
    from = Math.max(join, from);
    to = Math.min(width, to);
    remaining += `M${round(join)} 0`;
    if (to > from + 0.5) {
      from = Math.max(join, Math.floor(from / STEP) * STEP);
      if (from > join) remaining += `L${from} 0`;
      remaining = curve(shape, from, to, true, remaining);
      if (to < width) remaining += `L${round(width)} 0`;
    } else remaining += `L${round(width)} 0`;
  }
  return { elapsed, remaining };
};
