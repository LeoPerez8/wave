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
