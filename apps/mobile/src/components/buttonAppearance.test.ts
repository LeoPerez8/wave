import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { iconButtonAppearance, textButtonAppearance } from "./buttonAppearance.ts";

test("icon defaults keep the 48dp accent target and disabled tertiary glyph", () => {
  assert.deepEqual(iconButtonAppearance(), {
    color: "accent",
    size: 48,
    iconSize: 24,
    strokeWidth: 1.5,
    haptic: "selection",
    depth: 0.1,
  });
  assert.equal(iconButtonAppearance({ disabled: true }).color, "tertiary");
});

test("transport and glass controls keep their ink, target, stroke and impact feedback", () => {
  assert.deepEqual(
    iconButtonAppearance({ tone: "primary", size: 72, iconSize: 48, haptic: "impact" }),
    {
      color: "foreground",
      size: 72,
      iconSize: 48,
      strokeWidth: 1.5,
      haptic: "impact",
      depth: 0.1,
    },
  );
  assert.equal(iconButtonAppearance({ tone: "on-glass" }).color, "foreground");
  assert.equal(iconButtonAppearance({ tone: "destructive" }).color, "destructive");
  assert.equal(
    iconButtonAppearance({ tone: "secondary", disabled: true, disabledTone: "secondary" }).color,
    "secondary",
  );
});

test("text actions take their tone's ink, and disabled actions the secondary", () => {
  assert.deepEqual(textButtonAppearance(), { color: "accent", background: null });
  assert.equal(textButtonAppearance({ tone: "destructive" }).color, "destructive");
  assert.equal(textButtonAppearance({ disabled: true }).color, "secondary");
});

test("choice pills keep their selected ink and fill", () => {
  assert.equal(textButtonAppearance({ variant: "pill", selected: true }).background, "accent");
  assert.equal(textButtonAppearance({ variant: "pill", selected: true }).color, "on-accent");
  assert.equal(textButtonAppearance({ variant: "pill" }).background, "fill");
});

test("neutral selected pills keep a neutral fill and foreground ink", () => {
  assert.deepEqual(textButtonAppearance({ variant: "pill", tone: "secondary", selected: true }), {
    color: "foreground",
    background: "fill",
  });
});

test("every text button presses through Press, never a bare Pressable (#1682)", () => {
  const source = readFileSync(new URL("./TextButton.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bPressable\b/);
  assert.match(source, /<Press\b/);
});
