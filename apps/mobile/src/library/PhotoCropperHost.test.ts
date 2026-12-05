import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

/** Framing a playlist's photo: the crop screen stubbed, opened as a card in the overlay host. */
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const stubs: Record<string, string> = {
  ...nativeStubs(),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
  `),
  "./PhotoCropper": stubModule('export const CropScreen = "crop-screen";'),
};
const [cropper, overlay] = await loadWithStubs<
  [typeof import("./PhotoCropperHost.tsx"), typeof import("../overlay/overlay.ts")]
>(
  [import.meta.resolve("./PhotoCropperHost.tsx"), import.meta.resolve("../overlay/overlay.ts")],
  stubs,
);

/** The overlay host's cards, drawn as the host draws their content. */
function Cards() {
  const entries = overlay.useOverlayEntries();
  return entries
    .filter((entry) => !entry.closing)
    .map((entry) =>
      createElement(
        Fragment,
        { key: entry.id },
        entry.request.render(() => overlay.closeOverlay(entry.id)),
      ),
    );
}
let renderer: ReturnType<typeof create> | undefined;
act(() => {
  renderer = create(createElement(Cards));
});

const photo = { path: "/photos/a.jpg", width: 400, height: 300 };
const framing = { zoom: 1, centerX: 0.5, centerY: 0.5 };
const screens = () => renderer!.root.findAll((node) => node.type === ("crop-screen" as never));
/** Lets the host remove the cards that have faded out. */
const fadeOut = () =>
  act(() => {
    for (const entry of overlay.hostCards().entries) {
      if (entry.closing) overlay.removeOverlay(entry.id);
    }
  });

test("the crop screen opens as a card in the overlay host, named for what it does", () => {
  act(() => {
    void cropper.framePhoto(photo, framing);
  });
  assert.equal(overlay.hostCards().entries.at(-1)?.request.label, "Move and Scale");
  assert.equal(screens().length, 1);
  act(() => {
    overlay.dismissTopOverlay();
  });
  fadeOut();
});

for (const dismiss of ["Back", "a tap outside"] as const) {
  test(`${dismiss} closes the crop screen and keeps the image as it was`, async () => {
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = cropper.framePhoto(photo, framing);
    });
    act(() => {
      if (dismiss === "Back") overlay.dismissTopOverlay();
      else overlay.dismissOverlay(overlay.hostCards().entries.at(-1)!);
    });
    assert.equal(await done, null);
    assert.equal(screens().length, 0);
    fadeOut();
    assert.equal(overlay.isOverlayOpen(), false);
  });
}

test("Done gives the framing and closes the card", async () => {
  let done: Promise<unknown> = Promise.resolve();
  act(() => {
    done = cropper.framePhoto(photo, framing);
  });
  const moved = { zoom: 2, centerX: 0.25, centerY: 0.75 };
  act(() => screens()[0]!.props.request.done(moved));
  assert.deepEqual(await done, moved);
  assert.equal(screens().length, 0);
  fadeOut();
});

test("a second photo picked while one is being framed replaces it", async () => {
  let first: Promise<unknown> = Promise.resolve();
  let second: Promise<unknown> = Promise.resolve();
  act(() => {
    first = cropper.framePhoto(photo, framing);
  });
  act(() => {
    second = cropper.framePhoto({ ...photo, path: "/photos/b.jpg" }, framing);
  });
  assert.equal(await first, null);
  assert.equal(screens().length, 1);
  assert.equal(screens()[0]!.props.request.photo.path, "/photos/b.jpg");
  act(() => {
    overlay.dismissTopOverlay();
  });
  assert.equal(await second, null);
  fadeOut();
});
