import assert from "node:assert/strict";
import { test } from "node:test";
import { titleLineControls, titleMenuButton } from "./titleMenu.ts";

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

test("the title line counts the ⋯ and the screen's own control", () => {
  const card = { label: "Options", open: () => {} };
  assert.equal(titleLineControls({ titleLongPress: card, action: undefined }), 1);
  assert.equal(titleLineControls({ titleLongPress: card, action: "gear" }), 2);
  assert.equal(titleLineControls({ titleLongPress: undefined, action: "gear" }), 1);
  assert.equal(titleLineControls({ titleLongPress: undefined, action: undefined }), 0);
});
