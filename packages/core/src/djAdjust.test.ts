import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  DEFAULT_DJ_SETTINGS,
  djAdjustGroups,
  djAdjustSliders,
  djAdjustSheetHeight,
  djAdjustSheetSwipeCloses,
  type DjSettings,
} from "./index.ts";

/** Each group as the sheet draws it: its name, its options (the chosen one marked) and its note. */
const drawn = (settings: DjSettings, locale: "en" | "pt-BR" = "en") =>
  djAdjustGroups(settings, catalogueOf(locale)).map((group) => ({
    name: group.name,
    options: group.options.map((option) => (option.selected ? `[${option.label}]` : option.label)),
    note: group.note,
  }));

/** Each slider as the sheet draws it: its name and what it says at its step. */
const sliders = (settings: DjSettings, locale: "en" | "pt-BR" = "en") =>
  djAdjustSliders(settings, catalogueOf(locale)).map((slider) => [
    slider.name,
    slider.value,
    slider.label(slider.value),
  ]);

describe("Adjust's option groups", () => {
  test("show Artist variety, three options, the default chosen", () => {
    assert.deepEqual(drawn(DEFAULT_DJ_SETTINGS), [
      {
        name: "Artist variety",
        options: ["Low", "[Medium]", "High"],
        note: "The artists you picked and those close to them.",
      },
    ]);
  });

  test("mark the chosen option and follow it with that option's note", () => {
    assert.deepEqual(drawn({ ...DEFAULT_DJ_SETTINGS, variety: "high" }), [
      {
        name: "Artist variety",
        options: ["Low", "Medium", "[High]"],
        note: "A wider circle of artists, each showing up less often.",
      },
    ]);
  });

  test("an option holds the choices a tap on it makes, the others kept", () => {
    const settings: DjSettings = { ...DEFAULT_DJ_SETTINGS, popularity: 1, mood: ["relaxing"] };
    const [variety] = djAdjustGroups(settings);
    assert.deepEqual(variety!.options[0]!.settings, { ...settings, variety: "low" });
  });

  test("are in Brazilian Portuguese too", () => {
    assert.deepEqual(drawn(DEFAULT_DJ_SETTINGS, "pt-BR"), [
      {
        name: "Variedade de artistas",
        options: ["Baixa", "[Média]", "Alta"],
        note: "Os artistas que você escolheu e os próximos deles.",
      },
    ]);
  });
});

describe("Adjust's sliders", () => {
  test("are the Magic Queue's three, in the middle at first, named as the recommendations card names them", () => {
    assert.deepEqual(sliders(DEFAULT_DJ_SETTINGS), [
      ["New music", 3, "Balanced · 60% new"],
      ["Genre faithfulness", 3, "Balanced"],
      ["Popularity", 3, "Balanced"],
    ]);
  });

  test("say where each one stands", () => {
    const settings: DjSettings = {
      ...DEFAULT_DJ_SETTINGS,
      newMusic: 5,
      faithfulness: 1,
      popularity: 4,
    };
    assert.deepEqual(sliders(settings), [
      ["New music", 5, "All new · 100% new"],
      ["Genre faithfulness", 1, "Same genres"],
      ["Popularity", 4, "Lesser known"],
    ]);
  });

  test("a step makes the choices with that slider moved, the others kept", () => {
    const settings: DjSettings = { ...DEFAULT_DJ_SETTINGS, variety: "low", mood: ["upbeat"] };
    const [newMusic, faithfulness, popularity] = djAdjustSliders(settings);
    assert.deepEqual(newMusic!.with(1), { ...settings, newMusic: 1 });
    assert.deepEqual(faithfulness!.with(5), { ...settings, faithfulness: 5 });
    assert.deepEqual(popularity!.with(2), { ...settings, popularity: 2 });
  });

  test("are in Brazilian Portuguese too", () => {
    assert.deepEqual(sliders({ ...DEFAULT_DJ_SETTINGS, popularity: 5 }, "pt-BR"), [
      ["Músicas novas", 3, "Equilibrado · 60% novas"],
      ["Fidelidade ao gênero", 3, "Equilibrado"],
      ["Popularidade", 5, "Lado B"],
    ]);
  });
});

describe("Adjust's sheet", () => {
  test("is at most about 85% of the screen", () => {
    assert.equal(djAdjustSheetHeight({ window: 800, top: 24, bottom: 16 }), 680);
  });

  test("stays clear of the status bar on a short screen", () => {
    // 85% of 400 is 340, but only 400 − 120 − 16 − 2 cells is left under the status bar.
    assert.equal(djAdjustSheetHeight({ window: 400, top: 120, bottom: 16 }), 248);
  });

  test("a drag down a third of its height closes it, however slowly it ends", () => {
    assert.equal(djAdjustSheetSwipeCloses({ translationY: 200, velocityY: 0, height: 600 }), true);
  });

  test("a short, slow drag down springs back", () => {
    assert.equal(
      djAdjustSheetSwipeCloses({ translationY: 120, velocityY: 50, height: 600 }),
      false,
    );
  });

  test("a quick flick down closes it", () => {
    assert.equal(djAdjustSheetSwipeCloses({ translationY: 40, velocityY: 900, height: 600 }), true);
  });

  test("a flick back up cancels a long drag down", () => {
    assert.equal(
      djAdjustSheetSwipeCloses({ translationY: 300, velocityY: -900, height: 600 }),
      false,
    );
  });

  test("a drag up never closes it", () => {
    assert.equal(
      djAdjustSheetSwipeCloses({ translationY: -300, velocityY: -900, height: 600 }),
      false,
    );
  });
});
