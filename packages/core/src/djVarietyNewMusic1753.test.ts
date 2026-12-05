import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_DJ_SETTINGS,
  DISCOVER_MIX_LEVELS,
  DJ_VARIETIES,
  catalogueOf,
  djAdjustGroups,
  djAdjustSliders,
  djNewMusicShare,
  djSettingsSummary,
  parseDjSettings,
  type DjSettings,
} from "./index.ts";

test("New music exposes 0% and keeps saved percentages", () => {
  assert.deepEqual(
    DISCOVER_MIX_LEVELS.map(({ level, share }) => [level, share]),
    [
      [0, "0% new"],
      [1, "20% new"],
      [2, "40% new"],
      [3, "60% new"],
      [4, "80% new"],
      [5, "100% new"],
    ],
  );
  assert.equal(djNewMusicShare({ ...DEFAULT_DJ_SETTINGS, newMusic: 0 }), 0);
  assert.equal(parseDjSettings({ newMusic: 4 }).newMusic, 4);
  assert.equal(parseDjSettings({ newMusic: 5 }).newMusic, 5);
});

test("saved DJ variety levels migrate to the five-step scale", () => {
  assert.deepEqual(DJ_VARIETIES, ["low", "close", "medium", "wide", "high"]);
  assert.deepEqual(
    ["low", "medium", "high"].map((variety) => parseDjSettings({ variety }).variety),
    ["low", "medium", "high"],
  );
});

test("DJ controls and recommendations card share the new localized names", () => {
  const en = catalogueOf("en");
  const pt = catalogueOf("pt-BR");
  assert.equal(en.discover.levels[0], "All familiar");
  assert.equal(pt.discover.levels[0], "Só conhecidas");
  assert.deepEqual(
    djAdjustGroups(DEFAULT_DJ_SETTINGS, en).map((group) => group.options.map((o) => o.label)),
    [["Same artists", "Close", "Balanced", "Wide", "Wander"]],
  );
  assert.deepEqual(
    djAdjustSliders(DEFAULT_DJ_SETTINGS, pt).map((slider) => slider.key),
    ["newMusic", "popularity"],
  );
  assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS), "Default");
  assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS, pt), "Padrão");
  const changed: DjSettings = { ...DEFAULT_DJ_SETTINGS, variety: "low", newMusic: 0 };
  assert.equal(djAdjustSliders(changed, pt)[0]!.label(0), "Só conhecidas · 0% novas");
});
