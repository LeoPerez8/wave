import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { catalogueOf } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const errors: unknown[][] = [];
Object.assign(globalThis, { __undoToastTest: errors });
const [{ afterOtherUndo, offerUndo }, toast] = await loadWithStubs<
  [typeof import("./undoToast.ts"), typeof import("./toast.ts")]
>(["./undoToast.ts", "./toast.ts"].map((url) => import.meta.resolve(url)) as never, {
  ...nativeStubs(),
  "@/overlay/alert": stubModule(
    `export const showError = async (...error) => { globalThis.__undoToastTest.push(error); };`,
  ),
});

const settle = () => new Promise((resolve) => setImmediate(resolve));
const shown = () => toast.currentToast.get()!;
beforeEach(() => {
  errors.length = 0;
  toast.currentToast.set(null);
});

test("Undo restores once and then settles, and one that fails says so", async () => {
  const done: string[] = [];
  const full = new Error("full");
  const offer = (undo: () => Promise<unknown>) =>
    offerUndo("Hidden", undo, "Couldn't restore", () => done.push("settled"));
  const first = offer(async () => done.push("restored"));
  assert.equal(shown().action?.label, catalogueOf("en").playbackText.undo);
  toast.runToastAction(shown().id);
  await settle();
  assert.deepEqual(done, ["restored", "settled"]);
  const second = offer(() => Promise.reject(full));
  assert.equal(await first, false);
  toast.runToastAction(shown().id);
  toast.removeToast(shown().id);
  assert.equal(await second, false);
  await settle();
  assert.deepEqual(errors, [["Couldn't restore", full]]);
  assert.deepEqual(done, ["restored", "settled", "settled"]);
});

test("a toast that goes without Undo settles, and says so", async () => {
  let settled = 0;
  const offered = offerUndo("Hidden", assert.fail, "", () => settled++);
  toast.removeToast(shown().id);
  assert.equal(await offered, true);
  assert.equal(settled, 1);
});

test("a late toast waits for every Undo but its own, and for no other toast", async () => {
  const late: string[] = [];
  const undoable = (text: string) => void toast.showToast(text, { label: "Undo", run: () => {} });
  undoable("Own");
  afterOtherUndo(() => late.push("own"), shown().id);
  toast.dismissToast(shown().id);
  afterOtherUndo(() => late.push("leaving"));
  void toast.showToast("Plain");
  afterOtherUndo(() => late.push("plain"));
  assert.deepEqual(late, ["own", "leaving", "plain"]);

  undoable("First");
  let gone = false;
  afterOtherUndo(() => {
    late.push("waited");
    void toast.showToast("Late").then(() => (gone = true));
  });
  undoable("Second");
  await settle();
  assert.equal(late.length, 3);
  toast.removeToast(shown().id);
  await settle();
  assert.deepEqual(late.slice(3), ["waited"]);
  assert.deepEqual([shown().text, gone], ["Late", false]);
});
