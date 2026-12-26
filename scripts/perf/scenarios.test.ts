import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findScenario, localTarget, type ScenarioConfig } from "./scenarios.ts";

const config: ScenarioConfig = {
  tabs: ["Home", "Library", "Playlists"],
  artist: null,
  playlist: null,
  song: "Beetlebum",
};

describe("scenarios on a phone set to Brazilian Portuguese (#1550)", () => {
  it("finds the tab bar, Settings and the header's Back by their pt-BR labels", () => {
    assert.deepEqual(localTarget({ desc: "Home" }, "pt-BR"), { desc: "Início" });
    assert.deepEqual(localTarget({ desc: "Library" }, "pt-BR"), { desc: "Biblioteca" });
    assert.deepEqual(localTarget({ desc: "Settings" }, "pt-BR"), { desc: "Ajustes" });
    assert.deepEqual(localTarget({ desc: "Back" }, "pt-BR"), { desc: "Voltar" });
    assert.deepEqual(localTarget({ text: "Appearance" }, "pt-BR"), { text: "Aparência" });
    assert.deepEqual(localTarget({ text: "Songs" }, "pt-BR"), { text: "Músicas" });
  });

  it("leaves names that aren't UI text, and every label in English, as they are", () => {
    assert.deepEqual(localTarget({ text: "Archive" }, "pt-BR"), { text: "Archive" });
    assert.deepEqual(localTarget({ descPrefix: "Beetlebum" }, "pt-BR"), {
      descPrefix: "Beetlebum",
    });
    assert.deepEqual(localTarget({ desc: "Home" }, "en"), { desc: "Home" });
  });
});

describe("Library Health's pages (#2436)", () => {
  const OPEN_SETTINGS = [{ kind: "tap", target: { desc: "Settings" } }];
  const LIBRARY = { kind: "tap", target: { text: "Library" } };
  const HEALTH = { kind: "tap", target: { text: "Library Health" } };
  const BACK = { kind: "tap", target: { desc: "Back" } };
  const pushed = (name: string) =>
    findScenario(name)
      ?.steps(config)
      .map(({ action }) => action);

  it("pushes Settings › Library, Library Health, a problem's list and Duplicates, each and back", () => {
    assert.deepEqual(findScenario("push-settings-library")?.setup, OPEN_SETTINGS);
    assert.deepEqual(pushed("push-settings-library"), [LIBRARY, BACK]);
    assert.deepEqual(findScenario("push-library-health")?.setup, [...OPEN_SETTINGS, LIBRARY]);
    assert.deepEqual(pushed("push-library-health"), [HEALTH, BACK]);
    for (const name of ["push-health-list", "push-health-duplicates"])
      assert.deepEqual(findScenario(name)?.setup, [...OPEN_SETTINGS, LIBRARY, HEALTH]);
    assert.deepEqual(pushed("push-health-list"), [
      { kind: "tap", target: { descPrefix: "No Lyrics, " } },
      BACK,
    ]);
    assert.deepEqual(pushed("push-health-duplicates"), [
      { kind: "tap", target: { descPrefix: "Duplicates, " } },
      BACK,
    ]);
  });

  it("runs only by name, changing nothing, and finds the rows by their pt-BR names", () => {
    for (const name of [
      "push-settings-library",
      "push-library-health",
      "push-health-list",
      "push-health-duplicates",
      "scroll-health-list",
    ]) {
      assert.equal(findScenario(name)?.byName, true, name);
      assert.equal(findScenario(name)?.readOnly, true, name);
    }
    assert.deepEqual(localTarget({ text: "Library Health" }, "pt-BR"), {
      text: "Saúde da biblioteca",
    });
    assert.deepEqual(localTarget({ descPrefix: "No Lyrics, " }, "pt-BR"), {
      descPrefix: "Sem letra, ",
    });
    assert.deepEqual(localTarget({ descPrefix: "Duplicates, " }, "pt-BR"), {
      descPrefix: "Duplicadas, ",
    });
  });
});

describe("Stats' pages (#2914)", () => {
  const actions = (name: string) =>
    findScenario(name)
      ?.steps(config)
      .map(({ measure, action }) => [measure, action]);
  const BACK = { kind: "tap", target: { desc: "Back" } };

  it("pushes the cards' pages, a decade from Taste and Library, then the pages at Stats' end", () => {
    const tap = (descPrefix: string) => ({ kind: "tap", target: { descPrefix } });
    assert.deepEqual(actions("push-stats-pages"), [
      ["taste-push", tap("Taste and Library, ")],
      ["decade-push", tap("Plays by decade, ")],
      ["decade-pop", BACK],
      ["taste-pop", BACK],
      ["songs-push", tap("Songs, ")],
      ["songs-pop", BACK],
      ["genre-push", tap("#1, ")],
      ["genre-pop", BACK],
      ["habits-push", tap("Map of hours, ")],
      ["habits-pop", BACK],
      ["discovery-push", tap("Discovery, ")],
      ["discovery-pop", BACK],
    ]);
    assert.deepEqual(localTarget({ descPrefix: "Taste and Library, " }, "pt-BR"), {
      descPrefix: "Gosto e biblioteca, ",
    });
  });

  it("goes on from Stats before its cards have filled, timed from the last tap", () => {
    const [push] = findScenario("push-taste-straight")?.steps(config) ?? [];
    assert.equal(push?.anchor, "last");
    assert.equal(push.action.kind, "sequence");
    assert.deepEqual(
      actions("scroll-stats-cards")?.map(([measure]) => measure),
      ["reading", "reading-pop", "read", "read-pop"],
    );
  });

  it("opens Song Details unmeasured, then times its Stats button", () => {
    assert.deepEqual(actions("push-song-stats"), [
      ["push", { kind: "tap", target: { desc: "Stats" } }],
      ["pop", BACK],
    ]);
    assert.deepEqual(
      findScenario("push-song-stats")
        ?.steps(config)[0]
        ?.before?.map((action) => "target" in action && action.target),
      [{ descPrefix: "Beetlebum" }, { desc: "Expand menu" }, { desc: "Song Details" }],
    );
  });
});

describe("Stats' pages opened for the first time (#2914)", () => {
  it("plays the same steps on a fresh process each time, with no open before the measured one", () => {
    for (const name of ["push-stats", "push-stats-pages", "push-song-stats"]) {
      const first = findScenario(`${name}-first`);
      assert.deepEqual(first?.steps(config), findScenario(name)?.steps(config));
      assert.equal(first?.coldEachIteration, true);
      assert.equal(first.warmup, 0);
      assert.equal(first.readOnly, false);
    }
  });
});

describe("opening cached release dates (#2254)", () => {
  it("opens the dated fixture in a fresh process each time, without a cache-warming visit", () => {
    const scenario = findScenario("push-release-playlist");
    assert.equal(scenario?.byName, true);
    assert.equal(scenario.coldEachIteration, true);
    assert.equal(scenario.warmup, 0);
    assert.deepEqual(scenario.setup, [{ kind: "tap", target: { desc: "Playlists" } }]);
    assert.deepEqual(
      scenario.steps(config).map(({ action }) => action),
      [
        { kind: "tap", target: { text: "A Date Archive" } },
        { kind: "tap", target: { desc: "Back" } },
      ],
    );
  });
});

describe("Settings behind Home's gear (#1932)", () => {
  const SETTINGS = { kind: "tap", target: { desc: "Settings" } };

  it("pushes Settings from the gear on Home's title line, with nothing opened before it", () => {
    const scenario = findScenario("push-settings");
    assert.deepEqual(
      scenario?.steps(config).map((step) => [step.measure, step.before, step.action]),
      [
        ["push", undefined, SETTINGS],
        ["pop", undefined, { kind: "tap", target: { desc: "Back" } }],
      ],
    );
  });

  it("reaches Settings' pages through the gear (#1709)", () => {
    assert.deepEqual(findScenario("push-appearance")?.setup, [SETTINGS]);
    assert.deepEqual(findScenario("push-empty")?.setup, [SETTINGS]);
    assert.deepEqual(
      findScenario("push-empty")
        ?.steps(config)
        .map((step) => step.action),
      [
        { kind: "tap", target: { text: "Layout" } },
        { kind: "tap", target: { desc: "Back" } },
      ],
    );
  });

  it("finds Home's menu and About Wave by their pt-BR labels", () => {
    assert.deepEqual(localTarget({ desc: "Home options" }, "pt-BR"), { desc: "Opções do Início" });
    assert.deepEqual(localTarget({ text: "About Wave" }, "pt-BR"), { text: "Sobre o Wave" });
  });
});

describe("the weak phone's read-only steps (#1550)", () => {
  it("pushes Settings › Appearance and back, from Settings", () => {
    const scenario = findScenario("push-appearance");
    assert.equal(scenario?.readOnly, true);
    assert.deepEqual(
      scenario?.steps(config).map((step) => [step.measure, step.action]),
      [
        ["push", { kind: "tap", target: { text: "Appearance" } }],
        ["pop", { kind: "tap", target: { desc: "Back" } }],
      ],
    );
  });

  it("holds the fixture's song on Library › Songs until its menu opens, then closes it", () => {
    const scenario = findScenario("hold-song");
    assert.equal(scenario?.readOnly, true);
    assert.equal(scenario?.needsSong, true);
    assert.deepEqual(
      scenario?.steps(config).map((step) => [step.measure, step.action]),
      [["menu", { kind: "hold", target: { descPrefix: "Beetlebum" }, durationMs: 800 }]],
    );
    assert.deepEqual(scenario?.teardown, [{ kind: "back" }]);
  });
});

it("holds the named playlist on its tab, then dismisses without editing", () => {
  const scenario = findScenario("hold-playlist");
  assert.deepEqual(scenario?.setup, [{ kind: "tap", target: { desc: "Playlists" } }]);
  assert.deepEqual(scenario?.steps({ ...config, playlist: "Road" }), [
    { measure: "menu", action: { kind: "hold", target: { text: "Road" }, durationMs: 800 } },
  ]);
  assert.deepEqual(scenario?.teardown, [{ kind: "back" }]);
  assert.equal(scenario?.needsPlaylist, true);
});

it("measures the result of Select separately from opening the native menu", () => {
  const scenario = findScenario("select-playlist");
  assert.deepEqual(
    scenario?.steps({ ...config, playlist: "Road" }).map((s) => [s.measure, s.expect?.mark]),
    [
      ["menu", undefined],
      ["select", "playlist.selected"],
    ],
  );
  assert.deepEqual(localTarget({ text: "Select" }, "pt-BR"), { text: "Selecionar" });
  assert.deepEqual(scenario?.teardown, [{ kind: "back" }]);
});

describe("the native-switch baseline's holds and song change (#2246)", () => {
  const fixture: ScenarioConfig = {
    ...config,
    homeCard: "Lights Silver (Single)",
    libraryRow: "Restless Tides, album by",
  };

  it("holds the fixture's Home card and Library item past the hold delay, then backs out", () => {
    for (const [name, tab, label] of [
      ["hold-home-card", "Home", "Lights Silver (Single)"],
      ["hold-library-row", "Library", "Restless Tides, album by"],
    ] as const) {
      const scenario = findScenario(name);
      assert.deepEqual(scenario?.setup, [{ kind: "tap", target: { desc: tab } }]);
      assert.deepEqual(scenario?.steps(fixture), [
        {
          measure: "menu",
          action: { kind: "hold", target: { descPrefix: label }, durationMs: 800 },
        },
      ]);
      assert.deepEqual(scenario?.teardown, [{ kind: "back" }]);
    }
    assert.equal(findScenario("hold-home-card")?.needsHomeCard, true);
    assert.equal(findScenario("hold-library-row")?.needsLibraryRow, true);
  });

  it("opens Library › Favorites and back, and flings it, in its saved sort (#2407)", () => {
    const push = findScenario("push-favorites");
    assert.deepEqual(push?.setup, [{ kind: "tap", target: { desc: "Library" } }]);
    assert.deepEqual(
      push?.steps(fixture).map((step) => [step.measure, step.action, step.expect]),
      [
        ["push", { kind: "tap", target: { text: "Favorites" } }, { mark: "route" }],
        ["pop", { kind: "tap", target: { desc: "Back" } }, { mark: "route" }],
      ],
    );
    const scroll = findScenario("scroll-favorites");
    assert.deepEqual(scroll?.setup, [
      { kind: "tap", target: { desc: "Library" } },
      { kind: "tap", target: { text: "Favorites" } },
    ]);
    assert.deepEqual(
      scroll?.steps(fixture).map((step) => step.action),
      [
        { kind: "fling", direction: "up" },
        { kind: "fling", direction: "down" },
      ],
    );
    for (const scenario of [push, scroll]) {
      assert.equal(scenario?.readOnly, true);
      assert.equal(scenario?.byName, true);
    }
    assert.deepEqual(localTarget({ text: "Favorites" }, "pt-BR"), { text: "Favoritas" });
  });

  it("changes the song, unmeasured, just before each measured Now Playing open", () => {
    const steps = findScenario("now-playing-skipped")?.steps(fixture) ?? [];
    assert.deepEqual(
      steps.map((step) => [step.measure, step.before, step.expect]),
      [
        ["open", [{ kind: "tap", target: { desc: "Next track" } }], { mark: "nowPlaying.shown" }],
        ["close", undefined, { mark: "nowPlaying.hidden" }],
      ],
    );
  });
});
