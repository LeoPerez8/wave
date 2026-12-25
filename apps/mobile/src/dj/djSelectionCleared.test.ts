import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { DEFAULT_DJ_SETTINGS, djArtistTile } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const [{ djSelectionCleared }, { djRemembered }, toast] = await loadWithStubs<
  [
    typeof import("./djSelectionCleared.ts"),
    typeof import("./djRemembered.ts"),
    typeof import("../overlay/toast.ts"),
  ]
>(
  ["./djSelectionCleared.ts", "./djRemembered.ts", "../overlay/toast.ts"].map((url) =>
    import.meta.resolve(url),
  ) as never,
  {
    ...nativeStubs(),
    "@/overlay/alert": stubModule(`export const showError = async () => {};`),
    "@/localisation/localisation": stubModule(
      `import { catalogueOf } from ${core};
       export const currentLocalisation = () => ({ strings: catalogueOf("en") });`,
    ),
  },
);

const [air, burial] = ["Air", "Burial"].map((name) => djArtistTile(name)!) as [
  NonNullable<ReturnType<typeof djArtistTile>>,
  NonNullable<ReturnType<typeof djArtistTile>>,
];
const settings = { ...DEFAULT_DJ_SETTINGS };
const remember = (tiles: readonly (typeof air)[]) => djRemembered.set({ tiles, settings });
const names = () => djRemembered.get().tiles.map(({ name }) => name);
const undo = () => toast.runToastAction(toast.currentToast.get()!.id);

beforeEach(() => {
  toast.currentToast.set(null);
  remember([burial, air]);
});

test("Undo remembers the cleared selection again, in its order, for DJ to open with", () => {
  djSelectionCleared([burial, air]);
  assert.equal(toast.currentToast.get()?.text, "Selection cleared");
  assert.deepEqual(names(), []);
  undo();
  assert.deepEqual(names(), ["Burial", "Air"]);
});

test("Undo does nothing once something was selected since, unselected again or not", () => {
  djSelectionCleared([burial, air]);
  remember([air]);
  undo();
  assert.deepEqual(names(), ["Air"]);

  djSelectionCleared([air]);
  remember([burial]);
  remember([]);
  undo();
  assert.deepEqual(names(), []);
});

test("clearing nothing says nothing", () => {
  djSelectionCleared([]);
  assert.equal(toast.currentToast.get(), null);
});
