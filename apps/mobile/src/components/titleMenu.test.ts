import assert from "node:assert/strict";
import { test } from "node:test";
import { largeTitleLine, titleLineControls, titleMenuButton } from "./titleMenu.ts";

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
