import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DARK_BACKGROUND_PICKER_RANGE,
  darkBackgroundColourAllowed,
  hexToHsv,
  LIGHT_BACKGROUND_PICKER_RANGE,
} from "@wave/core";

import {
  nearestTurn,
  pastedColour,
  pickerColour,
  pickerStart,
  shadeOverlayEnd,
  typedColour,
} from "./colourPickerColour.ts";

test("a deep, saturated Dark background point gives a colour the Dark row accepts", () => {
  const hex = pickerColour("dark", { h: 0, s: 0.7, v: 0.0425 });
  assert.equal(darkBackgroundColourAllowed(hex), true);
  assert.equal(hexToHsv(hex).h, 0);
});

test("Primary takes the point's colour as it is", () => {
  assert.equal(pickerColour("primary", { h: 0, s: 1, v: 1 }), "#ff0000");
});

test("the Dark background picker opened on black starts on a colour the Dark row accepts", () => {
  const start = pickerStart("dark", "#000000");
  assert.equal(darkBackgroundColourAllowed(start), true);
});

test("a background picker opened on a colour its row accepts starts on that colour", () => {
  assert.equal(pickerStart("dark", "#1c1c1e"), "#1c1c1e");
});

test("the Primary picker starts on the colour it was opened on", () => {
  assert.equal(pickerStart("primary", "#000000"), "#000000");
});

test("a typed hex that isn't a colour is a format error, also in a background picker", () => {
  assert.deepEqual(typedColour("dark", "zz"), { hex: null, error: "format" });
  assert.deepEqual(typedColour("primary", "12345"), { hex: null, error: "format" });
});

test("a typed colour outside the background row's range is a range error", () => {
  assert.deepEqual(typedColour("dark", "000000"), { hex: null, error: "range" });
  assert.deepEqual(typedColour("light", "#000"), { hex: null, error: "range" });
});

test("a typed colour the row takes is the picked colour", () => {
  assert.deepEqual(typedColour("dark", "1c1c1e"), { hex: "#1c1c1e", error: null });
  assert.deepEqual(typedColour("primary", "#000"), { hex: "#000000", error: null });
});

test("the hex field takes rgb() and #rrggbbaa too, as #rrggbb", () => {
  assert.deepEqual(typedColour("primary", "rgb(255, 0, 128)"), { hex: "#ff0080", error: null });
  assert.deepEqual(typedColour("secondary", "#ff0080cc"), { hex: "#ff0080", error: null });
  assert.deepEqual(typedColour("dark", "rgba(0, 0, 0, 0.5)"), { hex: null, error: "range" });
});

test("a pasted colour a row takes is picked as it is", () => {
  assert.equal(pastedColour("secondary", "rgba(255, 0, 128, 0.5)"), "#ff0080");
  assert.equal(pastedColour("topDark", " #FF0080 "), "#ff0080");
  assert.equal(pastedColour("dark", "1c1c1e"), "#1c1c1e");
});

test("a pasted colour outside a background row's range moves to the nearest it takes", () => {
  const light = pastedColour("light", "#ff0080");
  assert.notEqual(light, null);
  assert.notEqual(light, "#ff0080");
  assert.deepEqual(typedColour("light", light!), { hex: light, error: null });
  const dark = pastedColour("dark", "#000000");
  assert.deepEqual(typedColour("dark", dark!), { hex: dark, error: null });
});

test("text that isn't a colour pastes nothing", () => {
  for (const text of ["", "hello", "https://song.link/x", "rgb(300, 0, 0)"])
    assert.equal(pastedColour("primary", text), null, text);
});

test("the shade square's bottom is drawn at the range's least brightness", () => {
  // Black at 1 − 0.04 / 0.15 over a 0.15 base leaves 0.04: 187 of 255.
  assert.equal(shadeOverlayEnd(DARK_BACKGROUND_PICKER_RANGE), "#000000bb");
  // Over Light's full-brightness base, 1 − 0.92 leaves 0.92: 20 of 255.
  assert.equal(shadeOverlayEnd(LIGHT_BACKGROUND_PICKER_RANGE), "#00000014");
  assert.equal(shadeOverlayEnd(undefined), "#000000ff");
});

test("a hue marker goes the short way round, across red too", () => {
  assert.equal(nearestTurn(350, 10), 370);
  assert.equal(nearestTurn(370, 350), 350);
  assert.equal(nearestTurn(10, 200), -160);
  assert.equal(nearestTurn(100, 120), 120);
});
