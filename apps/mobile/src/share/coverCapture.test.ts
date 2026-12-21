/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { coverCapture } from "./coverCapture.ts";

test("sharing waits for the lead cover and any other poster images", async () => {
  const capture = coverCapture();
  capture.add();
  capture.onReady(undefined);
  const result = capture.prepare(
    () => assert.fail("unexpected prompt"),
    () => assert.fail(),
  );
  capture.settle();
  capture.onReady("file:///cover.jpg");
  assert.equal(await result, true);
});
test("a missing cover offers a fresh attempt and allows sharing without it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const capture = coverCapture();
  capture.onReady(undefined);
  let retries = 0;
  const result = capture.prepare(
    async () => (retries === 0 ? "retry" : "share"),
    () => {
      retries++;
    },
  );
  t.mock.timers.tick(3000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(retries, 1);
  t.mock.timers.tick(3000);
  assert.equal(await result, true);
});

test("closing a preview cancels its pending export without asking", async () => {
  const capture = coverCapture();
  capture.onReady(undefined);
  const result = capture.prepare(
    () => assert.fail(),
    () => assert.fail(),
  );
  capture.cancel();
  assert.equal(await result, false);
});
