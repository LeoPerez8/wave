import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  DEFAULT_DJ_SETTINGS,
  DJ_FILTERS,
  DJ_MOOD_FILTERS,
  djFilterOn,
  djMixSliders,
  djNewMusicShare,
  djSettingsSummary,
  djToggleFilter,
  djToggleMood,
  parseDjSettings,
  storedDjSettings,
  type DjSettings,
} from "./index.ts";

describe("DJ's ranking choices", () => {
  test("New music sets the New music share a session starts at, on the Magic Queue's scale", () => {
    const share = (newMusic: 1 | 2 | 3 | 4 | 5) =>
      djNewMusicShare({ ...DEFAULT_DJ_SETTINGS, newMusic });
    assert.deepEqual([share(1), share(2), share(3), share(4), share(5)], [0.2, 0.4, 0.6, 0.8, 1]);
  });

  test("Genre faithfulness and Popularity are the shared ranking's sliders", () => {
    assert.deepEqual(djMixSliders(DEFAULT_DJ_SETTINGS), { faithfulness: 3, popularity: 3 });
    assert.deepEqual(djMixSliders({ ...DEFAULT_DJ_SETTINGS, faithfulness: 1, popularity: 5 }), {
      faithfulness: 1,
      popularity: 5,
    });
  });

  test("the three controls start in the middle", () => {
    const { newMusic, faithfulness, popularity } = DEFAULT_DJ_SETTINGS;
    assert.deepEqual([newMusic, faithfulness, popularity], [3, 3, 3]);
  });

  test("saved choices read back, the default standing in for any that isn't one", () => {
    const chosen: DjSettings = {
      variety: "high",
      newMusic: 1,
      faithfulness: 2,
      popularity: 4,
      newReleases: true,
      mood: ["energetic"],
    };
    assert.deepEqual(parseDjSettings(JSON.parse(storedDjSettings(chosen))), chosen);
    assert.deepEqual(parseDjSettings(null), DEFAULT_DJ_SETTINGS);
    assert.deepEqual(
      parseDjSettings({ variety: "toString", newMusic: 7, faithfulness: "3", newReleases: "yes" }),
      DEFAULT_DJ_SETTINGS,
    );
  });

  test("new and previous builds can both read the saved controls", () => {
    const chosen: DjSettings = {
      ...DEFAULT_DJ_SETTINGS,
      newMusic: 2,
      popularity: 4,
      mood: ["relaxing"],
    };
    const saved = JSON.parse(storedDjSettings(chosen)) as Record<string, unknown>;

    assert.equal(saved["newMusic"], 2);
    assert.equal(saved["discovery"], "familiar");
    assert.equal(saved["popularityStep"], 4);
    assert.equal(saved["popularity"], "lesserKnown");
    assert.deepEqual(parseDjSettings(saved), chosen);
  });

  test("choices saved before the controls keep where they stood", () => {
    const old = (discovery: string, popularity: string) =>
      parseDjSettings({ variety: "low", discovery, popularity });
    assert.deepEqual(
      [old("familiar", "trending"), old("blend", "balanced"), old("discover", "lesserKnown")].map(
        ({ newMusic, popularity, faithfulness }) => [newMusic, popularity, faithfulness],
      ),
      [
        [1, 1, 3],
        [3, 3, 3],
        [5, 5, 3],
      ],
    );
  });
});

describe("Adjust's filters", () => {
  const on = (settings: DjSettings) => DJ_FILTERS.filter((filter) => djFilterOn(settings, filter));

  test("offers New releases alone, off at first", () => {
    assert.deepEqual(DJ_FILTERS, ["newReleases"]);
    assert.deepEqual(on(DEFAULT_DJ_SETTINGS), []);
  });

  test("New releases turns on and off by itself, leaving the controls", () => {
    const chosen: DjSettings = { ...DEFAULT_DJ_SETTINGS, variety: "high", newMusic: 5 };
    const once = djToggleFilter(chosen, "newReleases");
    assert.deepEqual(on(once), ["newReleases"]);
    assert.deepEqual(on(djToggleFilter(once, "newReleases")), []);
    assert.deepEqual([once.variety, once.newMusic], ["high", 5]);
  });

  test("their text is in both languages", () => {
    const en = catalogueOf("en").dj;
    assert.equal(en.filters, "Filters");
    assert.deepEqual(en.filterNames, { newReleases: "New releases" });
    const pt = catalogueOf("pt-BR").dj;
    assert.equal(en.mood, "Mood");
    assert.deepEqual(en.moodNames, {
      energetic: "Energetic",
      relaxing: "Relaxing",
      upbeat: "Upbeat",
    });
    assert.equal(pt.mood, "Humor");
    assert.deepEqual(pt.moodNames, {
      energetic: "Agitada",
      relaxing: "Relaxante",
      upbeat: "Animada",
    });
    assert.equal(pt.filters, "Filtros");
    assert.deepEqual(pt.filterNames, { newReleases: "Lançamentos" });
  });
});

describe("Adjust's mood filters", () => {
  test("offers three moods, all off by default", () => {
    assert.deepEqual(DJ_MOOD_FILTERS, ["energetic", "relaxing", "upbeat"]);
    assert.deepEqual(DEFAULT_DJ_SETTINGS.mood, []);
  });

  test("each mood turns on and off by itself, opposites included, in the order they're picked", () => {
    const relaxing = djToggleMood(DEFAULT_DJ_SETTINGS, "relaxing");
    assert.deepEqual(relaxing.mood, ["relaxing"]);
    const both = djToggleMood(relaxing, "energetic");
    assert.deepEqual(both.mood, ["relaxing", "energetic"]);
    assert.deepEqual(djToggleMood(both, "upbeat").mood, ["relaxing", "energetic", "upbeat"]);
    assert.deepEqual(djToggleMood(both, "relaxing").mood, ["energetic"]);
    assert.deepEqual(djToggleMood(relaxing, "relaxing").mood, []);
  });

  test("several moods are saved and read back in the order they were picked", () => {
    const both = { ...DEFAULT_DJ_SETTINGS, mood: ["upbeat", "energetic"] } as const;
    assert.deepEqual(parseDjSettings(JSON.parse(storedDjSettings(both))).mood, [
      "upbeat",
      "energetic",
    ]);
  });

  test("a single mood saved by an older build reads as a set of one", () => {
    assert.deepEqual(parseDjSettings({ mood: "energetic" }).mood, ["energetic"]);
    assert.deepEqual(parseDjSettings({ mood: null }).mood, []);
    assert.deepEqual(parseDjSettings({ mood: "melancholic" }).mood, []);
    assert.deepEqual(parseDjSettings({}).mood, []);
  });

  test("an older build reads what's saved now as one of its moods, or as none", () => {
    // An older build reads `mood` as one mood's name, and anything else as no mood.
    const olderMood = (saved: string): unknown => (JSON.parse(saved) as { mood: unknown }).mood;
    const one = { ...DEFAULT_DJ_SETTINGS, mood: ["relaxing"] } as const;
    const two = { ...DEFAULT_DJ_SETTINGS, mood: ["upbeat", "relaxing"] } as const;
    assert.equal(olderMood(storedDjSettings(one)), "relaxing");
    assert.equal(olderMood(storedDjSettings(two)), "upbeat");
    assert.equal(olderMood(storedDjSettings(DEFAULT_DJ_SETTINGS)), null);
  });

  test("saved moods that aren't moods, or repeat, are left out", () => {
    assert.deepEqual(
      parseDjSettings({ mood: "relaxing", moods: ["relaxing", "sad", "relaxing", 3, "upbeat"] })
        .mood,
      ["relaxing", "upbeat"],
    );
    assert.deepEqual(parseDjSettings({ mood: "upbeat", moods: "relaxing" }).mood, ["upbeat"]);
  });
});

describe("DJ's summary of its choices", () => {
  test("with the defaults it names the variety and New music steps", () => {
    assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS), "Medium variety · Balanced");
  });

  test("Genre faithfulness and Popularity off the middle, a filter or a mood follow them", () => {
    const chosen: DjSettings = {
      variety: "high",
      newMusic: 5,
      faithfulness: 1,
      popularity: 5,
      newReleases: true,
      mood: ["relaxing"],
    };
    assert.equal(
      djSettingsSummary(chosen),
      "High variety · All new · Same genres · Deep cuts · New releases · Relaxing",
    );
    assert.equal(
      djSettingsSummary({ ...DEFAULT_DJ_SETTINGS, mood: ["energetic", "relaxing"] }),
      "Medium variety · Balanced · Energetic + Relaxing",
    );
    assert.equal(
      djSettingsSummary({ ...DEFAULT_DJ_SETTINGS, variety: "low", popularity: 1 }),
      "Low variety · Balanced · Hits",
    );
  });

  test("it reads in Brazilian Portuguese", () => {
    const pt = catalogueOf("pt-BR");
    assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS, pt), "Variedade média · Equilibrado");
    assert.equal(
      djSettingsSummary(
        { ...DEFAULT_DJ_SETTINGS, variety: "low", newMusic: 1, mood: ["energetic", "relaxing"] },
        pt,
      ),
      "Variedade baixa · Quase só conhecidas · Agitada + Relaxante",
    );
  });
});
