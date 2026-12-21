import assert from "node:assert/strict";
import { test } from "node:test";
import { settledTurn } from "../lib/settledWork.ts";
import { visibleArtwork } from "./visibleArtwork.ts";

test("artwork waits for settlement and a free turn, dropping recycled rows before and after the read", async () => {
  let settled = false;
  const listeners = new Set<() => void>();
  const turns = new Set<() => void>();
  const gate = settledTurn({
    settled: () => settled,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    schedule: (turn) => {
      turns.add(turn);
      return () => {
        turns.delete(turn);
      };
    },
  });
  const calls: string[] = [];
  const row = (id: string) =>
    visibleArtwork(
      gate,
      async () => {
        calls.push(id);
        return id;
      },
      (uri) => calls.push("show " + uri),
    );
  const first = row("A");
  const second = row("B");
  assert.equal(turns.size, 0);
  settled = true;
  for (const notify of listeners) notify();
  assert.equal(turns.size, 2);
  first.stop();
  assert.equal(turns.size, 1);
  assert.deepEqual(calls, []);
  for (const turn of turns) {
    turns.delete(turn);
    turn();
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["B", "show B"]);
  second.refresh();
  for (const turn of turns) {
    turns.delete(turn);
    turn();
  }
  second.stop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["B", "show B", "B"]);
  assert.equal(listeners.size, 0);
});
