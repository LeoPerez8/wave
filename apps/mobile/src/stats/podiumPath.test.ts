import { contrastRatio } from "@wave/core";
import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ CARRIES, podiumCardAt, podiumGroundAt, podiumInkUntil }, { coveredAt, flightAt }] =
  await loadWithStubs<[typeof import("./podiumPath.ts"), typeof import("../motion/flightPath.ts")]>(
    [
      import.meta.resolve("./podiumPath.ts"),
      import.meta.resolve("../motion/flightPath.ts"),
    ] as never,
    {},
  );

const face = {
  rect: { left: 137, top: 300, right: 247, bottom: 518 },
  corners: { left: 0, right: 8 },
};
const name = { left: 170, top: 526, right: 214, bottom: 544 };
const title = { left: 48, top: 28, right: 130, bottom: 76 };
const at = (progress: number, carried = true) => {
  const { left, top, width, height, opacity, ...corners } = podiumCardAt(
    progress,
    face,
    carried ? name : undefined,
    title,
    8,
  );
  return { left, top, right: left + width, bottom: top + height, opacity, corners };
};
const STEPS = Array.from({ length: 101 }, (_, step) => step / 100);

test("the card leaves as the bar stands, corners and all", () => {
  const { corners, opacity, ...rect } = at(0);
  assert.deepEqual(rect, face.rect);
  assert.equal(opacity, 1);
  assert.deepEqual(corners, {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  });
});

test("it never goes over the status bar nor grows wider than what it joins", () => {
  for (const progress of STEPS) {
    const card = at(progress);
    assert.ok(card.top >= title.top, `${progress}`);
    assert.ok(card.right - card.left <= face.rect.right - face.rect.left, `${progress}`);
  }
});

test("the name is always whole on the card while it moves", () => {
  for (const progress of STEPS.filter((step) => step >= CARRIES[0])) {
    const card = at(progress);
    const along = flightAt(progress, { window: CARRIES, ease: "inOut" });
    const mixed = (edge: keyof typeof name) => name[edge] + (title[edge] - name[edge]) * along;
    assert.ok(card.left <= mixed("left") && card.right >= mixed("right"), `${progress}`);
    assert.ok(
      card.top <= mixed("top") + 1e-6 && card.bottom >= mixed("bottom") - 1e-6,
      `${progress}`,
    );
  }
});

test("it is solid until it has the title's place and the page's colour, and gone at the end", () => {
  assert.equal(at(CARRIES[1]).opacity, 1);
  assert.equal(podiumGroundAt(CARRIES[1]), 1);
  assert.equal(at(1).opacity, 0);
});

test("a name that stays behind isn't covered", () => {
  assert.ok(at(CARRIES[0], false).bottom <= face.rect.bottom + 1e-6);
});

test("the name's ink turns where both read the same, in either theme and for every bar", () => {
  const themes = [
    ["#e1ebef", "#000000", "#e1ebef"],
    ["#767b7d", "#000000", "#e1ebef"],
    ["#101418", "#ffffff", "#101418"],
    ["#84878a", "#ffffff", "#101418"],
    ["#e1ebef", "#203040", "#e1ebef"],
  ] as const;
  // As the UI thread mixes them: in linear light, where contrast is a ratio of two of these.
  const light = (colour: string) => contrastRatio(colour, "#000000");
  for (const [fill, background, foreground] of themes) {
    const ink =
      contrastRatio("#ffffff", fill) >= contrastRatio("#000000", fill) ? "#ffffff" : "#000000";
    const until = podiumInkUntil({ fill, background, ink, foreground });
    assert.deepEqual(
      until,
      [...until].sort((a, b) => a - b),
    );
    for (const progress of STEPS.filter((step) => step >= CARRIES[0])) {
      const covered = coveredAt(progress, until);
      if (covered > 0 && covered < 1) continue;
      const share = podiumGroundAt(progress);
      const ground = light(fill) + (light(background) - light(fill)) * share;
      const words = light(covered === 1 ? ink : foreground);
      const read = Math.max(words, ground) / Math.min(words, ground);
      assert.ok(read >= 3, `${fill} on ${background} at ${progress}: ${read}`);
    }
  }
});
