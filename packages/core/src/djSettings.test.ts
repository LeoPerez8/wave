import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  DEFAULT_DJ_SETTINGS,
  DJ_MOOD_FILTERS,
  DJ_VARIETIES,
  djMixSliders,
  djNewMusicShare,
  djSettingsSummary,
  djToggleMood,
  parseDjSettings,
  storedDjSettings,
  type DjSettings,
} from "./index.ts";

describe("DJ settings", () => {
  test("New music has six shares from zero through all new", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5].map((newMusic) =>
        djNewMusicShare({
          ...DEFAULT_DJ_SETTINGS,
          newMusic: newMusic as DjSettings["newMusic"],
        }),
      ),
      [0, 0.2, 0.4, 0.6, 0.8, 1],
    );
  });

  test("five Artist variety steps retain the old saved Low, Medium and High positions", () => {
    assert.deepEqual(DJ_VARIETIES, ["low", "close", "medium", "wide", "high"]);
    assert.deepEqual(
      ["low", "medium", "high"].map((variety) => parseDjSettings({ variety }).variety),
      ["low", "medium", "high"],
    );
    assert.equal(parseDjSettings({ variety: "not-a-step" }).variety, "medium");
  });

  test("zero and saved New music levels survive storage; old release choices are ignored", () => {
    const chosen: DjSettings = { ...DEFAULT_DJ_SETTINGS, newMusic: 0, variety: "wide" };
    assert.deepEqual(parseDjSettings(JSON.parse(storedDjSettings(chosen))), chosen);
    assert.equal(parseDjSettings({ newMusic: 4 }).newMusic, 4);
    assert.equal("newReleases" in parseDjSettings({ newReleases: true }), false);
    const legacy = { ...DEFAULT_DJ_SETTINGS, newReleases: true };
    assert.equal("newReleases" in JSON.parse(storedDjSettings(legacy)), false);
  });

  test("the genre ranking follows Artist variety and popularity stays independent", () => {
    assert.deepEqual(djMixSliders({ ...DEFAULT_DJ_SETTINGS, variety: "low", popularity: 5 }), {
      faithfulness: 1,
      popularity: 5,
    });
    assert.deepEqual(djMixSliders(DEFAULT_DJ_SETTINGS), { faithfulness: 3, popularity: 3 });
  });

  test("summary lists only changed choices and defaults in both languages", () => {
    assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS), "Default");
    assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS, catalogueOf("pt-BR")), "Padrão");
    assert.equal(
      djSettingsSummary({ ...DEFAULT_DJ_SETTINGS, variety: "high", newMusic: 0, popularity: 5 }),
      "Wander · All familiar · Deep cuts",
    );
    assert.equal(
      djSettingsSummary(
        { ...DEFAULT_DJ_SETTINGS, variety: "low", newMusic: 0 },
        catalogueOf("pt-BR"),
      ),
      "Mesmos artistas · Só conhecidas",
    );
  });

  test("moods remain independent selectable choices", () => {
    assert.deepEqual(DJ_MOOD_FILTERS, ["energetic", "relaxing", "upbeat"]);
    const changed = djToggleMood(DEFAULT_DJ_SETTINGS, "relaxing");
    assert.deepEqual(changed.mood, ["relaxing"]);
    assert.deepEqual(djToggleMood(changed, "relaxing").mood, []);
  });
});
