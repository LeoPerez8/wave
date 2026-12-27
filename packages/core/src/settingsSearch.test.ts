import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  SETTING_NEEDS,
  SETTINGS_PAGES,
  catalogueOf,
  createFindableList,
  findNoMatch,
  findPlaceholder,
  settingFindText,
  settingsIndex,
  type AppLanguage,
  type SettingNeed,
} from "./index.ts";

/** What a search for [query] shows in [language]: each setting, then its page. */
const found = (query: string, language: AppLanguage = "en") =>
  createFindableList(settingsIndex(catalogueOf(language)), settingFindText, true)
    .show(query)
    .songs.map(({ title, pageTitle }) => [title, pageTitle]);
const first = (query: string, language: AppLanguage = "en") => found(query, language)[0];

describe("Search in Settings", () => {
  test("a setting is found by the start of its words, with the page it is on", () => {
    for (const query of [
      "cross",
      "crossfade",
      "smart crossfade",
      "crossfade inteligente",
      "gapless",
    ]) {
      assert.deepEqual(found(query), [["Crossfade", "Playback"]]);
      assert.deepEqual(found(query, "pt-BR"), [["Crossfade", "Reprodução"]]);
    }
  });

  test("the song shortcut editor is findable in Layout", () => {
    assert.deepEqual(first("song shortcuts"), ["Song menu", "Layout"]);
    assert.deepEqual(first("atalhos musica", "pt-BR"), ["Menu da música", "Layout"]);
  });

  test("case and accents don't matter", () => {
    assert.deepEqual(first("DURACAO DO TOQUE", "pt-BR"), [
      "Duração do toque longo",
      "Toque e movimento",
    ]);
    assert.deepEqual(first("recomendações", "pt-BR"), ["Ajustar recomendações", "Reprodução"]);
    assert.deepEqual(first("RECOMENDACOES", "pt-BR"), ["Ajustar recomendações", "Reprodução"]);
  });

  test("a name in the other language finds the setting, shown in the app's", () => {
    assert.deepEqual(first("normalize volume", "pt-BR"), ["Normalizar volume", "Reprodução"]);
    assert.deepEqual(first("pastas de musica", "en"), ["Music folders", "Library"]);
  });

  test("a few words that aren't in its name find it too", () => {
    assert.deepEqual(first("dark mode"), ["Appearance", null]);
    assert.deepEqual(first("loudness"), ["Normalize Volume", "Playback"]);
    assert.deepEqual(first("modo escuro", "pt-BR"), ["Aparência", null]);
  });

  test("a setting whose row its page hides isn't found", () => {
    const titles = (...has: readonly SettingNeed[]) =>
      new Set(
        settingsIndex(catalogueOf("en"), (need) => has.includes(need)).map(({ title }) => title),
      );
    const hidden = (...has: readonly SettingNeed[]) => {
      const shown = titles(...has);
      return settingsIndex()
        .map(({ title }) => title)
        .filter((title) => !shown.has(title));
    };
    assert.deepEqual(hidden(...SETTING_NEEDS), []);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "ytMusic")), [
      "Adjust recommendations",
      "Use mobile data for YT Music",
      "Export to YT Music",
    ]);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "ytAccount")), [
      "Export to YT Music",
    ]);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "waveAccount")), [
      "Public profile",
      "Missing songs",
      "Sign Out on All Phones",
      "Delete Account",
    ]);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "waveService")), [
      "Community Looks",
      "Country",
    ]);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "songLinks")), [
      "Open song links in Wave",
      "Offer copied links",
    ]);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "copiedLinks")), [
      "Offer copied links",
    ]);
    assert.deepEqual(hidden(...SETTING_NEEDS.filter((need) => need !== "smartCrossfade")), [
      "Next Song Enters",
    ]);
  });

  test("a page is found by its own name, with no second line, and opens itself", () => {
    const index = settingsIndex();
    for (const { page, title, route, icon } of SETTINGS_PAGES) {
      const entry = index.find((setting) => setting.key === page);
      assert.deepEqual(entry && [entry.title, entry.pageTitle, entry.route, entry.icon], [
        title,
        null,
        route,
        icon,
      ]);
    }
  });

  test("a setting opens its page, and one with a page of its own opens that", () => {
    const route = (query: string) =>
      createFindableList(settingsIndex(), settingFindText, true).show(query).songs[0]?.route;
    assert.equal(route("Crossfade"), "/settings/playback");
    assert.equal(route("Send logs"), "/settings/version-history");
    assert.equal(route("Library Health"), "/settings/library-health");
    assert.equal(route("Swipe left"), "/settings/swipe-actions/left");
    assert.equal(route("Music folders"), "/music-folders");
  });

  test("no two settings share a key, and none repeats a name on one page", () => {
    for (const language of ["en", "pt-BR"] as const) {
      const index = settingsIndex(catalogueOf(language));
      assert.equal(new Set(index.map(({ key }) => key)).size, index.length);
      const lines = index.map(({ title, pageTitle }) => `${title} / ${pageTitle}`);
      assert.equal(new Set(lines).size, lines.length);
    }
  });

  test("the field and its no-match line read in both languages", () => {
    assert.equal(findPlaceholder("settings"), "Search Settings");
    assert.equal(findPlaceholder("settings", "pt-BR"), "Buscar nos Ajustes");
    assert.equal(findNoMatch("settings"), "No settings match");
    assert.equal(findNoMatch("settings", "pt-BR"), "Nenhum ajuste encontrado");
  });
});
