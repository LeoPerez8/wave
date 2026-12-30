import assert from "node:assert/strict";
import { test } from "node:test";
import {
  homeTitleSlop,
  largeTitleLine,
  TITLE_CONTROL,
  TITLE_CONTROL_OUTDENT,
  titleLineControls,
  titleMenuButton,
} from "./titleMenu.ts";

test("a title with a long-press card gets a ⋯ named for what it opens and opening the same card", () => {
  let opened = 0;
  const button = titleMenuButton({ label: "Choose how playlists show", open: () => opened++ });
  assert.equal(button?.label, "Choose how playlists show");
  button?.open();
  assert.equal(opened, 1);
});

test("a title without a long-press card gets no ⋯", () => {
  assert.equal(titleMenuButton(undefined), undefined);
});

test("a long-press card can go without its ⋯", () => {
  assert.equal(
    titleMenuButton({ label: "Home options", open: () => {}, menuButton: false }),
    undefined,
  );
});

test("the title line counts the ⋯ and the screen's own control", () => {
  const card = { label: "Options", open: () => {} };
  assert.equal(titleLineControls({ titleLongPress: card, action: undefined }), 1);
  assert.equal(titleLineControls({ titleLongPress: card, action: "gear" }), 2);
  assert.equal(titleLineControls({ titleLongPress: undefined, action: "gear" }), 1);
  assert.equal(titleLineControls({ titleLongPress: undefined, action: undefined }), 0);
  const home = { ...card, menuButton: false };
  assert.equal(titleLineControls({ titleLongPress: home, action: "gear" }), 1);
});

test("a large title's controls sit centred on its line and leave the title where it was", () => {
  // A 48 dp target on a 32 dp line: 16 dp over the title, the target overhanging 8 dp each way.
  assert.deepEqual(largeTitleLine({ controls: 1, lineHeight: 32 }), {
    paddingTop: 16,
    controlMargin: -8,
  });
});

test("a large title without controls, or taller than them, gets no extra room", () => {
  assert.deepEqual(largeTitleLine({ controls: 0, lineHeight: 32 }), {
    paddingTop: 0,
    controlMargin: 0,
  });
  assert.deepEqual(largeTitleLine({ controls: 1, lineHeight: 56 }), {
    paddingTop: 0,
    controlMargin: 0,
  });
});

test("Home's title and gear take touches 56 dp tall, 8 dp clear of the status bar, to the screen's edges", () => {
  const margin = 24;
  const { title, gear } = homeTitleSlop(margin);
  // From the status bar: the 32 dp title starts at 16 dp, the 48 dp gear centred on it at 8 dp.
  assert.deepEqual([16 - title.top, 16 + 32 + title.bottom], [8, 64]);
  assert.deepEqual([8, 8 + TITLE_CONTROL + gear.bottom], [8, 64]);
  assert.equal(title.left, margin);
  assert.equal(margin - TITLE_CONTROL_OUTDENT - gear.right, 0);
});
