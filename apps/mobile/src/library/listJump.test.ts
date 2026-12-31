import assert from "node:assert/strict";
import { test } from "node:test";

import { jumpWithRows } from "./listJump.ts";

test("a jump moves the scroll view once the rows it lands on are drawn", async () => {
  const done: string[] = [];
  const view = { scrollTo: ({ y }: { y: number }) => void done.push(`scrolled ${y}`) };
  const { scrollTo } = view;
  const list = {
    getNativeScrollRef: () => view,
    // As Legend List does: the rows' stores change, for React to draw, and then the view moves.
    scrollToIndex: ({ index }: { index: number }) => {
      queueMicrotask(() => done.push("drew"));
      view.scrollTo({ y: index * 56 });
    },
  };
  globalThis.requestAnimationFrame = (run) => {
    run(0);
    return 0;
  };
  jumpWithRows(list, 0);
  done.length = 0;
  jumpWithRows(list, 10);
  assert.equal(view.scrollTo, scrollTo, "any other scroll of the list goes straight");
  await Promise.resolve();
  assert.deepEqual(done.slice(-2), ["drew", "scrolled 560"]);
});
