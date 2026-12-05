import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogueOf,
  tabBarMenu,
  tabCardUpdateMark,
  tabCardVersionLine,
  versionHistoryStrip,
} from "./index.ts";

const en = catalogueOf("en");
const ptBr = catalogueOf("pt-BR");

test("a tab's long press offers Settings, Version History and Edit tab bar, in that order", () => {
  assert.deepEqual(
    tabBarMenu(en).map((entry) => [entry.id, entry.label]),
    [
      ["settings", "Settings"],
      ["versionHistory", "Version History"],
      ["editTabBar", "Edit tab bar"],
    ],
  );
});

test("the tab card reads in Brazilian Portuguese", () => {
  assert.deepEqual(
    tabBarMenu(ptBr).map((entry) => entry.label),
    [ptBr.settings.settings, "Histórico de versões", "Editar barra de abas"],
  );
});

test("the tab card's update mark offers a check while nothing runs", () => {
  assert.equal(tabCardUpdateMark({ look: "idle", upToDate: false }), "check");
});

test("a check the card ran that found nothing leaves a tick", () => {
  assert.equal(tabCardUpdateMark({ look: "idle", upToDate: true }), "upToDate");
});

test("the update mark follows a check, a download and a ready update", () => {
  assert.equal(tabCardUpdateMark({ look: "checking", upToDate: false }), "checking");
  assert.deepEqual(tabCardUpdateMark({ look: { downloading: 42 }, upToDate: true }), {
    downloading: 42,
  });
  assert.equal(tabCardUpdateMark({ look: "installNow", upToDate: true }), "installNow");
  assert.equal(tabCardUpdateMark({ look: "installing", upToDate: false }), "installing");
});

test("the tab card's version line says Wave is up to date after the card's check found nothing", () => {
  const line = (look: Parameters<typeof tabCardVersionLine>[0]["look"], upToDate: boolean) =>
    tabCardVersionLine({ runningVersion: "1.14.0", look, upToDate, language: "en" });
  assert.equal(line("idle", false), "Version 1.14.0");
  assert.equal(line("idle", true), "Wave is up to date");
  assert.equal(line({ downloading: 7 }, true), "Downloading the update, 7%");
  assert.equal(
    tabCardVersionLine({
      runningVersion: "1.14.0",
      look: "idle",
      upToDate: true,
      language: "pt-BR",
    }),
    "O Wave está atualizado",
  );
});

test("Version History's strip is hidden with nothing to show", () => {
  assert.equal(versionHistoryStrip({ look: "idle", language: "en" }), null);
});

test("Version History's strip shows a check and a download as they run, with no button", () => {
  assert.deepEqual(versionHistoryStrip({ look: "checking", language: "en" }), {
    text: "Checking for updates…",
    install: "none",
  });
  assert.deepEqual(versionHistoryStrip({ look: { downloading: 30 }, language: "pt-BR" }), {
    text: "Baixando a atualização, 30%",
    install: "none",
  });
});

test("Version History's strip offers Install Now while an update is ready, held while installing", () => {
  assert.deepEqual(versionHistoryStrip({ look: "installNow", language: "en" }), {
    text: "Update ready",
    install: "enabled",
  });
  assert.deepEqual(versionHistoryStrip({ look: "installing", language: "pt-BR" }), {
    text: "Atualização pronta",
    install: "disabled",
  });
});
