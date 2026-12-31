import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  PROGRESS_BAR,
  progressBarAtRest,
  progressBarOnPixels,
  progressBarPaths,
  progressBarRestMs,
  progressBarShape,
  seekProgressBar,
  skipProgressBar,
  stayProgressBar,
  stepProgressBar,
  type ProgressBarDirection,
  type ProgressBarInput,
  type ProgressBarShape,
  type ProgressBarState,
} from "./index.ts";

const FRAME = 1000 / 60;
const WIDTH = 336;

interface Point {
  readonly x: number;
  readonly y: number;
  readonly slopeIn: number | null;
  readonly slopeOut: number | null;
  readonly command: string;
}

/** The points of [d] with the slope it reaches and leaves each one with. */
const read = (d: string): Point[] => {
  assert.doesNotMatch(d, /NaN|undefined|Infinity/);
  const points: Point[] = [];
  let x = 0;
  let y = 0;
  let mirror = 0;
  for (const [, command = "", text = ""] of d.matchAll(/([MLQTCs])([^MLQTCs]*)/g)) {
    const n = text.trim().split(/ +/).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const from = { x, y };
    let out: number | null = null;
    let slope: number | null = null;
    if (command === "s") {
      out = mirror;
      [x, y] = [from.x + n[2], from.y + n[3]];
      slope = (n[3] - n[1]) / (n[2] - n[0]);
    } else if (command === "C") {
      out = (n[1] - from.y) / (n[0] - from.x);
      [x, y] = [n[4], n[5]];
      slope = (n[5] - n[3]) / (n[4] - n[2]);
    } else if (command === "Q") {
      out = (n[1] - from.y) / (n[0] - from.x);
      [x, y] = [n[2], n[3]];
      slope = (n[3] - n[1]) / (n[2] - n[0]);
    } else {
      if (command === "T") out = mirror;
      if (command === "L") out = 0;
      [x, y] = [n[0], n[1]];
      slope = command === "T" ? -mirror : command === "L" ? 0 : null;
    }
    mirror = slope ?? 0;
    const last = points.pop();
    if (last !== undefined) points.push({ ...last, slopeOut: out });
    points.push({ x, y, slopeIn: slope, slopeOut: null, command });
  }
  return points;
};

const heights = (d: string): number => Math.max(0, ...read(d).map(({ y }) => Math.abs(y)));

/** Every promise about one frame's drawing. */
const check = (shape: ProgressBarShape): void => {
  const { elapsed, remaining } = progressBarPaths(shape);
  for (const d of [elapsed, remaining]) {
    for (const { x, slopeIn, slopeOut, command } of read(d)) {
      assert.ok(x >= 0 && x <= shape.width + 0.01, `${x} is on the bar`);
      if (slopeIn === null || slopeOut === null || command === "M") continue;
      const turn = Math.abs(Math.atan(slopeIn) - Math.atan(slopeOut));
      assert.ok(turn < 0.12, `no kink at ${x}: ${turn} in ${d}`);
    }
  }
  if (elapsed !== "") {
    const end = read(elapsed).at(-1)!;
    assert.ok(Math.abs(end.x - shape.join) < 0.01 && Math.abs(end.y) < 0.02, "ends on the dot");
  }
  if (shape.width - shape.join > 0.4) {
    const starts = read(remaining).find(
      ({ x, command }) => command === "M" && Math.abs(x - shape.join) < 0.01,
    );
    assert.equal(starts?.y, 0, "leaves from the dot");
    assert.ok(Math.abs(read(remaining).at(-1)!.y) < 0.02, "ends on the line");
  }
};

/** A bar a test drives as the app does, checking each frame. */
const makeBar = (over: Partial<ProgressBarInput> = {}) => {
  let input: ProgressBarInput = {
    width: WIDTH,
    position: 120,
    finger: null,
    playing: false,
    waiting: null,
    returned: false,
    ready: true,
    still: false,
    ...over,
  };
  let state: ProgressBarState = progressBarAtRest(input);
  const shape = () => progressBarShape(state, input);
  const run = (ms: number, frame?: (shape: ProgressBarShape, at: number) => void) => {
    for (let at = FRAME; at <= ms; at += FRAME) {
      state = stepProgressBar(state, input, FRAME);
      check(shape());
      frame?.(shape(), at);
    }
  };
  run(FRAME);
  return {
    run,
    shape,
    set: (next: Partial<ProgressBarInput>) => {
      input = { ...input, ...next };
    },
    skip: (direction: ProgressBarDirection) => {
      state = skipProgressBar(state, input, direction, shape().join);
    },
    stay: () => {
      state = stayProgressBar(state, input);
    },
    seek: (lifted: boolean) => {
      state = seekProgressBar(state, input, lifted);
    },
    sleep: (ms: number) => {
      state = stepProgressBar(state, input, FRAME, FRAME, ms);
    },
    rests: () => progressBarRestMs(state),
  };
};

describe("at rest", () => {
  test("the played part is a wave that calms before the dot, and the rest is straight", () => {
    for (const playing of [false, true]) {
      const bar = makeBar({ playing });
      assert.equal(bar.rests(), Number.POSITIVE_INFINITY, "opening on a song sends nothing");
      const { elapsed, remaining } = progressBarPaths(bar.shape());
      assert.match(elapsed, /^M0 0Q4 -5 8 0T16 0T24 0/);
      assert.equal(remaining, "M120 0L336 0");
    }
  });

  test("0:00 has no wave and the end no line", () => {
    assert.equal(progressBarPaths(makeBar({ position: 0 }).shape()).elapsed, "");
    assert.equal(progressBarPaths(makeBar({ position: WIDTH }).shape()).remaining, "");
  });

  test("a song of unknown length has a line and no dot", () => {
    const bar = makeBar({ position: 0, ready: false, playing: true, waiting: "slow" });
    bar.run(400);
    assert.equal(bar.shape().dotRadius, 0);
    assert.equal(progressBarPaths(bar.shape()).remaining, "M0 0L336 0");
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
  });
});

test("no kink, no step at the dot and nothing past the end, wherever things meet", () => {
  for (const join of [0, 3.3, 24.4, 99.7, 168, 260.2, 331.5, WIDTH])
    for (const lift of [0, 1.4, 8.1])
      for (const wake of [-9, 0, 5])
        for (const at of [null, join + 30, 230, 310])
          check({
            width: WIDTH,
            join,
            tail: 0,
            dotRadius: 6,
            stroke: 2,
            lift,
            fill: lift > 0 ? 2.5 : 0,
            wake,
            packet: at === null || at > 310 ? null : { at, height: at > 300 ? 1 : 5, reach: 22 },
          });
});

describe("a drag", () => {
  const drag = (dpPerMs: number) => {
    const bar = makeBar();
    bar.set({ finger: 120 });
    bar.run(FRAME);
    bar.run(300, (_, at) => bar.set({ finger: 120 + dpPerMs * at }));
    return bar;
  };

  test("lifts both sides, higher and behind the finger with speed", () => {
    const [slow, fast, back] = [drag(0.05), drag(0.6), drag(-0.3)];
    assert.ok(fast.shape().lift > slow.shape().lift + 2);
    assert.ok(fast.shape().lift <= PROGRESS_BAR.touchLift + PROGRESS_BAR.speedLift);
    assert.ok(fast.shape().wake > 0 && back.shape().wake < 0);
    const { elapsed, remaining } = progressBarPaths(fast.shape());
    assert.ok(heights(elapsed) > PROGRESS_BAR.amplitude + 2 && heights(remaining) > 3);
  });

  test("a finger that holds still lets the bar rest, thick, until it moves", () => {
    const bar = drag(0.3);
    bar.run(1800);
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
    assert.equal(bar.shape().stroke, PROGRESS_BAR.heldStroke);
    assert.equal(bar.shape().dotRadius, PROGRESS_BAR.heldDotRadius);
  });

  test("settles after the release, and calms a packet on its way when it starts", () => {
    const bar = makeBar();
    bar.set({ playing: true });
    bar.run(150);
    assert.ok(bar.shape().packet);
    bar.set({ finger: 150 });
    bar.run(250);
    assert.equal(bar.shape().packet, null);
    bar.set({ finger: null, position: 150 });
    bar.run(1500);
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
    assert.equal(progressBarPaths(bar.shape()).remaining, "M150 0L336 0");
  });
});

describe("play and pause", () => {
  test("a packet leaves the dot, runs to the end and leaves a straight line", () => {
    const bar = makeBar();
    bar.set({ playing: true });
    let last = 0;
    let highest = 0;
    bar.run(700, ({ packet, join }) => {
      if (packet === null) return;
      assert.ok(packet.at >= last && packet.at >= join);
      last = packet.at;
      highest = Math.max(highest, packet.height);
    });
    assert.ok(highest > 6 && highest <= 7);
    assert.ok(last > WIDTH - 10);
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
  });

  test("pausing calms the packet where it is, and playing again takes it up", () => {
    const bar = makeBar();
    bar.set({ playing: true });
    bar.run(200);
    const at = bar.shape().packet!.at;
    bar.set({ playing: false });
    bar.run(50);
    assert.ok(bar.shape().packet!.at > at);
    bar.set({ playing: true });
    bar.run(50);
    assert.ok(bar.shape().packet!.at > at, "no second packet from the dot");
    bar.set({ playing: false });
    bar.run(300);
    assert.equal(bar.shape().packet, null);
  });

  test("a song whose length comes late lets its packet go then", () => {
    const bar = makeBar({ position: 0, ready: false });
    bar.set({ playing: true });
    bar.run(300);
    assert.equal(bar.shape().packet, null);
    bar.set({ ready: true });
    bar.run(100);
    assert.ok(bar.shape().packet);
    const paused = makeBar({ position: 0, ready: false });
    paused.set({ playing: true });
    paused.run(100);
    paused.set({ playing: false });
    paused.run(100);
    paused.set({ ready: true });
    paused.run(100);
    assert.equal(paused.shape().packet, null);
  });
});

describe("Next and Previous", () => {
  test("Next carries the dot past the end, its wave after it, and the new song's packet leaves 0", () => {
    const bar = makeBar({ playing: true, position: 200 });
    bar.skip(1);
    bar.set({ position: 0 });
    let last = 200;
    let tail = 0;
    let landed = 0;
    bar.run(600, ({ join, tail: start, dotRadius, packet }, at) => {
      if (landed === 0 && join >= last) {
        last = join;
        tail = Math.max(tail, start);
        if (join > WIDTH - 1) assert.ok(dotRadius < 0.1, "the dot shrinks into the end");
        assert.equal(packet, null);
      } else landed ||= at;
    });
    assert.ok(last > WIDTH - 1 && tail > WIDTH - 40);
    assert.ok(landed > 230 && landed < 330);
    assert.equal(bar.shape().join, 0);
    assert.ok(bar.shape().packet);
  });

  test("Next near the start goes back along the line instead", () => {
    const bar = makeBar({ playing: true, position: 20 });
    bar.skip(1);
    bar.set({ position: 0 });
    bar.run(250, ({ join }) => assert.ok(join <= 20));
    assert.equal(bar.shape().join, 0);
    assert.ok(bar.shape().packet, "and still lets the packet go");
  });

  test("Previous brings the dot back while a packet comes from the end to meet it", () => {
    const bar = makeBar({ playing: true, position: 200 });
    bar.skip(-1);
    bar.set({ position: 0 });
    let join = 200;
    let at = WIDTH;
    bar.run(400, (shape) => {
      assert.ok(shape.join <= join);
      join = shape.join;
      if (shape.packet) {
        assert.ok(shape.packet.at <= at);
        at = shape.packet.at;
      }
    });
    assert.equal(join, 0);
    bar.run(600);
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
  });

  test("quick skips keep one dot and one packet, which goes on or turns round", () => {
    const bar = makeBar({ playing: true, position: 200 });
    bar.skip(1);
    bar.set({ position: 0 });
    bar.run(120);
    const passing = bar.shape().join;
    bar.skip(1);
    bar.run(FRAME);
    assert.ok(bar.shape().join > passing, "a second Next doesn't start over");
    bar.run(300);
    const at = bar.shape().packet!.at;
    bar.skip(-1);
    bar.run(FRAME * 2);
    const turned = bar.shape().packet!.at;
    assert.ok(turned < at && at - turned < 40, "the same packet turned round");
  });

  test("Previous takes over a Next on its way from where the dot is", () => {
    const bar = makeBar({ position: 200 });
    bar.skip(1);
    bar.set({ position: 0 });
    bar.run(150);
    const { join, tail } = bar.shape();
    assert.ok(join > 250 && tail > 0);
    bar.skip(-1);
    bar.run(FRAME);
    assert.ok(bar.shape().join < join && bar.shape().join > join - 60);
    bar.run(600);
    assert.equal(bar.shape().tail, 0);
    assert.equal(bar.shape().packet, null, "paused, no packet");
  });

  test("the position of the song left behind never pulls the dot back", () => {
    const bar = makeBar({ playing: true, position: 200 });
    bar.skip(-1);
    bar.run(400);
    assert.equal(bar.shape().join, 0, "the player hasn't said yet");
    bar.set({ position: 1 });
    bar.run(FRAME * 2);
    assert.equal(bar.shape().join, 1);
    const silent = makeBar({ position: 200 });
    silent.skip(-1);
    silent.run(1200);
    assert.equal(silent.shape().join, 200, "a player that stays put is believed in the end");
  });
});

describe("waiting for the network", () => {
  const leaves = (waiting: "offline" | "slow", ms: number) => {
    const bar = makeBar({ playing: true });
    bar.set({ waiting });
    const starts: number[] = [];
    let alive = false;
    let furthest = 0;
    bar.run(ms, ({ packet }, at) => {
      if (packet !== null && !alive) starts.push(at);
      alive = packet !== null;
      furthest = Math.max(furthest, packet?.at ?? 0);
    });
    return { bar, starts, furthest };
  };

  test("a packet leaves every 2.4 s offline and 3.6 s slow, and dies before the end", () => {
    const every = (starts: readonly number[], ms: number) => {
      assert.equal(starts.length, 3);
      starts.forEach((at, index) =>
        assert.ok(Math.abs(at - index * ms) < 5 * FRAME, `${at} is call ${index} of ${ms} ms`),
      );
    };
    const offline = leaves("offline", 5000);
    every(offline.starts, 2400);
    assert.ok(offline.furthest < 120 + 0.79 * 216);
    every(leaves("slow", 7500).starts, 3600);
  });

  test("between two calls the bar rests until the next is due", () => {
    const { bar } = leaves("offline", 1600);
    const rest = bar.rests();
    assert.ok(rest > 700 && rest < 900, `${rest}`);
    bar.sleep(rest);
    assert.ok(bar.shape().packet !== null || bar.rests() === 0);
  });

  test("as the connection returns the packet on its way reaches the end", () => {
    for (const back of [{}, { playing: false, returned: true }]) {
      const { bar } = leaves("offline", 500);
      const at = bar.shape().packet!.at;
      bar.set({ waiting: null, ...back });
      let furthest = at;
      bar.run(900, ({ packet }) => {
        if (packet !== null) {
          assert.ok(packet.at >= furthest);
          furthest = packet.at;
        }
      });
      assert.ok(furthest > WIDTH - 10);
      assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
    }
  });

  test("pausing by hand calms it", () => {
    const { bar } = leaves("offline", 300);
    bar.set({ waiting: null, playing: false });
    bar.run(300);
    assert.equal(bar.shape().packet, null);
  });
});

test("a lyric's seek lifts the line where it lands and settles", () => {
  const bar = makeBar({ playing: true });
  bar.set({ position: 220 });
  bar.seek(true);
  bar.run(FRAME);
  assert.equal(bar.shape().join, 220);
  assert.ok(bar.shape().lift > 5);
  assert.equal(bar.shape().packet, null);
  bar.run(1200);
  assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
});

test("a song that loads again from another file keeps its dot where it is", () => {
  for (const still of [false, true]) {
    const bar = makeBar({ playing: true, position: 120, still });
    bar.stay();
    const stays = (ms: number) =>
      bar.run(ms, ({ join, dotRadius, packet }) => {
        assert.ok(Math.abs(join - 120) < 1);
        assert.equal(dotRadius, PROGRESS_BAR.dotRadius);
        assert.equal(packet, null);
      });
    bar.set({ position: 0, ready: false });
    stays(3000);
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY, "a slow load costs no frame");
    bar.set({ ready: true });
    stays(100);
    bar.set({ position: 120.5 });
    stays(1500);
    assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
    bar.set({ position: 20 });
    bar.run(FRAME);
    assert.equal(bar.shape().join, 20, "and then follows the song again");
  }
});

test("with Remove animations nothing travels", () => {
  const bar = makeBar({ still: true });
  bar.set({ playing: true });
  bar.run(FRAME);
  assert.equal(bar.shape().packet, null);
  bar.set({ finger: 180 });
  bar.run(FRAME);
  assert.equal(bar.shape().lift, PROGRESS_BAR.touchLift, "lifted at once");
  bar.set({ finger: null });
  bar.run(FRAME);
  assert.equal(bar.rests(), Number.POSITIVE_INFINITY);
  bar.skip(1);
  bar.set({ position: 0 });
  bar.run(FRAME);
  assert.equal(bar.shape().join, 0);
  bar.set({ waiting: "offline" });
  bar.run(FRAME);
  const { packet } = bar.shape();
  assert.equal(packet?.at, WIDTH / 3);
  assert.equal(bar.rests(), Number.POSITIVE_INFINITY, "the still packet costs no frame");
  bar.set({ waiting: null });
  assert.equal(bar.shape().packet, null);
});

test("a song that just plays draws its bar again only as it reaches another pixel", () => {
  const bar = makeBar({ playing: true });
  const drawn = new Set<string>();
  let frames = 0;
  // Three minutes across the bar: under 2 dp a second.
  for (let ms = 0; ms < 2000; ms += FRAME, frames++) {
    bar.set({ position: 120 + (WIDTH * ms) / 180_000 });
    bar.run(FRAME);
    drawn.add(JSON.stringify(progressBarOnPixels(bar.shape(), 3)));
  }
  assert.ok(frames > 100);
  assert.ok(drawn.size <= 13, `${drawn.size} drawings`);
});

test("on pixels the bar still ends where it did", () => {
  const bar = makeBar({ position: WIDTH });
  assert.equal(progressBarOnPixels(bar.shape(), 2.75).join, WIDTH);
});

test("a step leaves the state it was given alone", () => {
  const input: ProgressBarInput = {
    width: WIDTH,
    position: 120,
    finger: null,
    playing: true,
    waiting: null,
    returned: false,
    ready: true,
    still: false,
  };
  const moving = skipProgressBar(progressBarAtRest(input), input, -1, 120);
  const before = structuredClone(moving);
  stepProgressBar(moving, input, FRAME);
  assert.deepEqual(moving, before);
});
