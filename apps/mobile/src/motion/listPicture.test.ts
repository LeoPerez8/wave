import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const phone = {
  cards: 0,
  told: [] as (() => void)[],
  did: [] as string[],
  cover: (): Promise<boolean> => Promise.resolve(true),
  uncover: (): Promise<void> => Promise.resolve(),
};
Object.assign(globalThis, { __phone: phone });
const [{ listPicture }] = await loadWithStubs<[typeof import("./listPicture.ts")]>(
  [import.meta.resolve("./listPicture.ts")],
  {
    "react-native": stubModule(`export const findNodeHandle = view => view && 7;`),
    "@/native/waveNative": stubModule(`
      const phone = globalThis.__phone;
      export const WaveNative = {
        coverList: tag => { phone.did.push("cover " + tag); return phone.cover(); },
        uncoverList: ms => { phone.did.push("uncover " + ms); return phone.uncover(); },
      };
    `),
    "@/overlay/overlay": stubModule(`
      const phone = globalThis.__phone;
      export const hostCards = () => ({ entries: Array(phone.cards).fill({}) });
      export const onOverlaysChange = run => { phone.told.push(run); return () => {}; };
    `),
    "./motionDuration": stubModule(`export const motionDuration = ms => ms;`),
  },
);

const picture = listPicture(() => ({}) as never);
const never = new Promise<never>(() => {});
const settled = () => new Promise((done) => setImmediate(done));

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { cards: 0, cover: async () => true, uncover: async () => {} });
  phone.did.length = phone.told.length = 0;
});

test("a picture is taken, fades and is dropped", async () => {
  assert.equal(await picture.cover(), true);
  await picture.fade();
  picture.drop();
  assert.deepEqual(phone.did, ["cover 7", "uncover 180", "uncover 0"]);
});

test("the shuffle card is gone before the picture is taken, and a late one takes none", async () => {
  phone.cards = 1;
  const covered = picture.cover();
  await settled();
  assert.deepEqual(phone.did, []);
  phone.cards = 0;
  phone.told.forEach((run) => run());
  assert.equal(await covered, true);
  assert.deepEqual(phone.did, ["cover 7"]);

  phone.cards = 1;
  const late = picture.cover();
  await settled();
  mock.timers.tick(500);
  assert.equal(await late, false);
  phone.cards = 0;
  phone.told.forEach((run) => run());
  await settled();
  assert.deepEqual(phone.did, ["cover 7"], "it would stand over the new order");
});

test("every call answers though Android fails or never does", async () => {
  for (const answer of [() => never, () => Promise.reject(new Error("no view"))]) {
    Object.assign(phone, { cover: answer, uncover: answer });
    const covered = picture.cover();
    const faded = picture.fade();
    picture.drop();
    await settled();
    mock.timers.tick(2_000);
    assert.equal(await covered, false);
    await faded;
  }
});

/** A picture whose fades end when the test says. */
const fadesOnCue = () => {
  const ends: (() => void)[] = [];
  phone.uncover = () => new Promise<void>((done) => void ends.push(done));
  return ends;
};

test("a change that lands mid-fade lets the fade end before its own picture (#3358)", async () => {
  const ends = fadesOnCue();
  await picture.cover();
  void picture.fade();
  const covered = picture.cover();
  await settled();
  assert.deepEqual(phone.did, ["cover 7", "uncover 180"], "Android would hold it half gone");
  // Its own wait counts from the fade's end.
  mock.timers.tick(600);
  ends[0]!();
  assert.equal(await covered, true);
  assert.deepEqual(phone.did, ["cover 7", "uncover 180", "cover 7"]);
  picture.drop();
});

test("a list let go while a picture waits for a fade gets none (#3358)", async () => {
  for (const letGo of [() => void picture.fade(), () => picture.drop()]) {
    phone.did.length = 0;
    const ends = fadesOnCue();
    void picture.fade();
    const covered = picture.cover();
    letGo();
    ends.forEach((end) => end());
    assert.equal(await covered, false);
    assert.equal(phone.did.includes("cover 7"), false, "nothing would take it away again");
  }
});
