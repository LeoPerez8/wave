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
    assert.deepEqual(findScenario("push-health-duplicates")?.setup, [
      ...OPEN_SETTINGS,
      LIBRARY,
      HEALTH,
    ]);
    // Back is found before a long list mounts, as uiautomator can't look for it meanwhile.
    for (const name of ["push-health-list", "push-health-cover"])
      assert.deepEqual(findScenario(name)?.setup, [
        ...OPEN_SETTINGS,
        LIBRARY,
        HEALTH,
        BACK,
        HEALTH,
      ]);
    assert.deepEqual(pushed("push-health-cover"), [
      { kind: "tap", target: { descPrefix: "No Cover, " } },
      BACK,
    ]);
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
      "push-health-cover",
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

describe("Library Health v2's pages (#2483)", () => {
  const OPEN_HEALTH = [
    { kind: "tap", target: { desc: "Settings" } },
    { kind: "tap", target: { text: "Library" } },
    { kind: "tap", target: { text: "Library Health" } },
  ];
  const END = [...OPEN_HEALTH, { kind: "fling", direction: "up" }];
  const BACK = { kind: "tap", target: { desc: "Back" } };
  const pushed = (name: string) =>
    findScenario(name)
      ?.steps(config)
      .map(({ action }) => action);

  it("pushes Music Videos from the page's top, and the Playlists lists and Swapped for You from its end", () => {
    assert.deepEqual(findScenario("push-health-videos")?.setup, OPEN_HEALTH);
    assert.deepEqual(pushed("push-health-videos"), [
      { kind: "tap", target: { descPrefix: "Music Videos, " } },
      BACK,
    ]);
    for (const [name, row] of [
      ["push-health-not-found", "Not Found"],
      ["push-health-repeated", "Repeated"],
      ["push-health-online-only", "Only Play Online"],
    ] as const) {
      assert.deepEqual(findScenario(name)?.setup, END, name);
      assert.deepEqual(pushed(name), [{ kind: "tap", target: { descPrefix: `${row}, ` } }, BACK]);
    }
    assert.deepEqual(findScenario("push-health-swapped")?.setup, END);
    assert.deepEqual(pushed("push-health-swapped"), [
      { kind: "tap", target: { text: "Swapped for You" } },
      BACK,
    ]);
    assert.deepEqual(findScenario("scroll-health-online-only")?.setup, [
      ...END,
      { kind: "tap", target: { descPrefix: "Only Play Online, " } },
    ]);
  });

  it("runs only by name, changing nothing, and finds the rows by their pt-BR names", () => {
    for (const name of [
      "push-health-videos",
      "push-health-not-found",
      "push-health-repeated",
      "push-health-online-only",
      "push-health-swapped",
      "scroll-health-page",
      "scroll-health-online-only",
    ]) {
      assert.equal(findScenario(name)?.byName, true, name);
      assert.equal(findScenario(name)?.readOnly, true, name);
    }
    for (const [en, pt] of [
      ["Music Videos", "Videoclipes"],
      ["Not Found", "Não encontradas"],
      ["Repeated", "Repetidas"],
      ["Only Play Online", "Só tocam online"],
    ])
      assert.deepEqual(localTarget({ descPrefix: `${en}, ` }, "pt-BR"), {
        descPrefix: `${pt}, `,
      });
    assert.deepEqual(localTarget({ text: "Swapped for You" }, "pt-BR"), {
      text: "Trocadas sozinhas",
    });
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
