import assert from "node:assert/strict";
import { test } from "node:test";

import { openWhenJoined, type JoinedOpenPorts } from "./openWhenJoined.ts";

/** Ports for `openWhenJoined`: the device has the playlist once [has] holds an id. */
const joinedPorts = (has: { id: number | null }) => {
  const seen = { opened: [] as number[], listening: 0, timers: 0 };
  let changed: (() => void) | null = null;
  let timeUp: (() => void) | null = null;
  const ports: JoinedOpenPorts = {
    find: async () => has.id,
    onPlaylistsEdited: (listener) => {
      changed = listener;
      seen.listening += 1;
      return () => {
        seen.listening -= 1;
      };
    },
    open: (id) => seen.opened.push(id),
    after: (_ms, done) => {
      timeUp = done;
      seen.timers += 1;
      return () => {
        seen.timers -= 1;
      };
    },
  };
  return { ports, seen, edit: () => changed?.(), timeUp: () => timeUp?.() };
};

/** Lets the promises already resolved run their callbacks. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("after Accept, a playlist the device already has opens at once", async () => {
  const { ports, seen } = joinedPorts({ id: 7 });
  openWhenJoined(ports, 60_000);
  await settled();
  assert.deepEqual(seen.opened, [7]);
  assert.equal(seen.listening, 0);
  assert.equal(seen.timers, 0);
});

test("after Accept, the playlist opens when a change brings it, and only once", async () => {
  const has: { id: number | null } = { id: null };
  const { ports, seen, edit } = joinedPorts(has);
  openWhenJoined(ports, 60_000);
  await settled();
  assert.deepEqual(seen.opened, []);
  has.id = 4;
  edit();
  edit();
  await settled();
  assert.deepEqual(seen.opened, [4]);
  assert.equal(seen.listening, 0);
});

test("after Accept, nothing opens once the wait is over", async () => {
  const has: { id: number | null } = { id: null };
  const { ports, seen, edit, timeUp } = joinedPorts(has);
  openWhenJoined(ports, 60_000);
  await settled();
  timeUp();
  has.id = 4;
  edit();
  await settled();
  assert.deepEqual(seen.opened, []);
  assert.equal(seen.listening, 0);
});
