import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const lines: string[] = [];
Object.assign(globalThis, { __lines: lines });
const [{ makeQueueHold }] = await loadWithStubs<[typeof import("./queueHold.ts")]>(
  [import.meta.resolve("./queueHold.ts")],
  {
    "@/log/appLog": stubModule(
      `export const appLog = (_level, _tag, line) => void globalThis.__lines.push(line);`,
    ),
  },
);

beforeEach(() => {
  lines.length = 0;
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

const settled = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

/** A hold whose picture is taken and faded when the test says. */
const queue = () => {
  const hold = makeQueueHold<string>();
  /** The song on top of the list itself. */
  let top = "old";
  const did: string[] = [];
  let faded = () => {};
  let plain = false;
  hold.holds(
    () => void did.push("stop"),
    {
      cover: async () => {
        did.push("cover");
        return true;
      },
      fade: () => {
        did.push("fade");
        return new Promise((done) => {
          faded = done;
        });
      },
      drop: () => void did.push("drop"),
    },
    () => plain,
    () => {
      const now = top;
      return () => now;
    },
  );
  return {
    hold,
    did,
    held: () => hold.held.get(),
    draws: (song: string) => {
      top = song;
    },
    plainly: (now: boolean) => {
      plain = now;
    },
    fades: async () => {
      faded();
      await settled();
    },
  };
};

test("the list is held from the tap until the picture has faded off the new order", async () => {
  const { hold, did, held, fades } = queue();
  hold.ask(true);
  assert.deepEqual(did, ["stop", "cover"], "at the tap itself");
  await settled();
  await hold.turn.take();
  assert.deepEqual(did, ["stop", "cover", "stop", "cover"], "it can have been flung meanwhile");
  hold.ask(null);
  mock.timers.tick(4_000);
  assert.equal(held(), true);
  void hold.turn.give();
  assert.equal(did.at(-1), "fade");
  assert.equal(held(), true);
  await fades();
  assert.equal(held(), false);
  assert.match(
    lines.join(),
    /^queue order: picture \d+ ms, rows \d+ ms, faded \d+ ms after the tap$/,
  );
});

test("a tap that brings no order gives the list back, when it says so or after a while", () => {
  const { hold, did, held } = queue();
  hold.ask(true);
  hold.ask(null);
  assert.deepEqual([held(), did.at(-1)], [false, "fade"]);
  hold.ask(false);
  mock.timers.tick(1_999);
  assert.deepEqual([held(), did.at(-1)], [true, "cover"]);
  mock.timers.tick(1);
  assert.deepEqual([held(), did.at(-1)], [false, "fade"]);
});

test("a turn whose order never comes to the screen gives the list back", async () => {
  const { hold, did, held } = queue();
  await hold.turn.take();
  mock.timers.tick(4_999);
  assert.equal(held(), true);
  mock.timers.tick(1);
  assert.deepEqual([held(), did.at(-1)], [false, "fade"]);
});

test("a tap during a turn keeps the list held into its own", async () => {
  const { hold, held, fades } = queue();
  hold.ask(true);
  await hold.turn.take();
  void hold.turn.give();
  hold.ask(false);
  await fades();
  assert.equal(held(), true);
  await hold.turn.take();
  void hold.turn.give();
  await fades();
  assert.equal(held(), false);
});

test("a turn that begins while another's picture fades isn't ended by it", async () => {
  const { hold, held, fades } = queue();
  await hold.turn.take();
  void hold.turn.give();
  await hold.turn.take();
  await fades();
  assert.equal(held(), true);
  hold.drop();
  assert.equal(held(), false);
});

test("the next song or a removal gives the list back as its rows start to show (#3358)", async () => {
  const { hold, did, held, fades } = queue();
  await hold.turn.take();
  assert.equal(held(), true);
  void hold.turn.give();
  assert.deepEqual([held(), did.at(-1)], [true, "fade"], "the old rows still show more");
  mock.timers.tick(123);
  assert.equal(held(), false);
  await hold.turn.take();
  assert.deepEqual([held(), did.at(-1)], [true, "cover"], "a second one holds it again at once");
  void hold.turn.give();
  await fades();
  assert.equal(held(), false);
});

test("a change that lands mid-fade is timed from its own tap (#3358)", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const { hold, fades } = queue();
  await hold.turn.take();
  now = 200;
  void hold.turn.give();
  now = 300;
  await hold.turn.take();
  now = 700;
  void hold.turn.give();
  now = 900;
  await fades();
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /rows 400 ms, faded 600 ms after the tap$/);
});

test("a tap during a turn reads the picture's rows until it is half gone (#3358)", async () => {
  const { hold, draws, fades } = queue();
  const read = () => [hold.rowAt(0), hold.covers()];
  const taken = hold.turn.take();
  assert.deepEqual(read(), ["old", false], "the list still shows them itself");
  await taken;
  draws("new");
  assert.deepEqual(read(), ["old", true]);
  void hold.turn.give();
  mock.timers.tick(122);
  assert.deepEqual(read(), ["old", true]);
  mock.timers.tick(1);
  assert.deepEqual(read(), ["new", false]);

  // Another change before the first's rows are given keeps the picture, and one after takes its own.
  await hold.turn.take();
  draws("newer");
  await hold.turn.take();
  assert.deepEqual(read(), ["new", true]);
  void hold.turn.give();
  await fades();
  assert.deepEqual(read(), ["newer", false]);
});

test("a picture that comes once its change is over covers nothing (#3358)", async () => {
  for (const end of ["put away", "no order"]) {
    const { hold, draws } = queue();
    if (end === "put away") {
      void hold.turn.take();
      hold.drop();
    } else {
      hold.ask(true);
      hold.ask(null);
    }
    await settled();
    assert.equal(hold.covers(), false, end);
    draws("new");
    void hold.turn.take();
    await settled();
    draws("newer");
    assert.equal(hold.rowAt(0), "new", "the next change has a picture of its own");
    hold.drop();
  }
});

test("a Queue put away during the fade drops the picture", async () => {
  const { hold, did } = queue();
  await hold.turn.take();
  void hold.turn.give();
  hold.drop();
  assert.equal(did.at(-1), "drop");
});

test("a change that moves nothing in sight neither holds nor covers the list (#3358)", async () => {
  const { hold, did, held, plainly } = queue();
  plainly(true);
  await hold.turn.take();
  await hold.turn.give();
  assert.deepEqual([held(), did], [false, []]);
  hold.ask(true);
  await hold.turn.take();
  assert.equal(held(), true, "a shuffle always does");
  hold.drop();
});
