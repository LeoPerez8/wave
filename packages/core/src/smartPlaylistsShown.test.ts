import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  SMART_PLAYLISTS_SHOWN_SETTING,
  madeForYouNeedsYouTubeMusic,
  parseSmartPlaylistsShown,
  sameSmartPlaylistsShown,
  smartPlaylistSwitches,
  smartPlaylistsInPlaylists,
  storedSmartPlaylistsShown,
  switchSmartPlaylist,
} from "./index.ts";

/** A smart playlist as these read it: its id, and its songs (any). */
const playlist = (id: string, songs = 3) => ({ id, songs: Array.from({ length: songs }) });

test("the choice is kept under the key the account syncs", () => {
  assert.equal(SMART_PLAYLISTS_SHOWN_SETTING, "settings.smartPlaylistsShown");
});

test("the stored choice reads back as the ids in the order they were switched on", () => {
  assert.deepEqual(parseSmartPlaylistsShown(null), []);
  assert.deepEqual(parseSmartPlaylistsShown(""), []);
  assert.deepEqual(parseSmartPlaylistsShown('["never-played","just-arrived"]'), [
    "never-played",
    "just-arrived",
  ]);
  const shown = ["just-arrived", "throwback-1y"];
  assert.deepEqual(parseSmartPlaylistsShown(storedSmartPlaylistsShown(shown)), shown);
  // Nothing on stores nothing: the default.
  assert.equal(storedSmartPlaylistsShown([]), null);
});

test("a stored choice that isn't a list of ids reads as none shown", () => {
  assert.deepEqual(parseSmartPlaylistsShown("not json"), []);
  assert.deepEqual(parseSmartPlaylistsShown('{"just-arrived":true}'), []);
  assert.deepEqual(parseSmartPlaylistsShown('["just-arrived", 4, null, "just-arrived"]'), [
    "just-arrived",
  ]);
});

test("switching one on puts it last; switching it off leaves the rest in their order", () => {
  const on = switchSmartPlaylist(
    switchSmartPlaylist([], "never-played", true),
    "just-arrived",
    true,
  );
  assert.deepEqual(on, ["never-played", "just-arrived"]);
  assert.deepEqual(switchSmartPlaylist(on, "never-played", false), ["just-arrived"]);
  // Already on, or already off: nothing moves.
  assert.deepEqual(switchSmartPlaylist(on, "never-played", true), on);
  assert.deepEqual(switchSmartPlaylist(on, "global-top", false), on);
});

test("an id this Wave doesn't know survives every switch and is never shown", () => {
  const stored = parseSmartPlaylistsShown('["mais-tocadas-do-ano","just-arrived"]');
  assert.deepEqual(stored, ["mais-tocadas-do-ano", "just-arrived"]);
  const off = switchSmartPlaylist(stored, "just-arrived", false);
  assert.deepEqual(off, ["mais-tocadas-do-ano"]);
  assert.deepEqual(switchSmartPlaylist(off, "never-played", true), [
    "mais-tocadas-do-ano",
    "never-played",
  ]);
  assert.deepEqual(
    smartPlaylistsInPlaylists([playlist("just-arrived")], stored, true).map(({ id }) => id),
    ["just-arrived"],
  );
});

test("Playlists lists the shown ones in Home's order, not the order they were switched on", () => {
  const today = [playlist("throwback-1y"), playlist("just-arrived"), playlist("never-played")];
  const shown = ["never-played", "throwback-1y"];
  assert.deepEqual(
    smartPlaylistsInPlaylists(today, shown, true).map(({ id }) => id),
    ["throwback-1y", "never-played"],
  );
  assert.deepEqual(smartPlaylistsInPlaylists(today, [], true), []);
});

test("the empty Smart tab points to the switches in the Playlists menu in both languages", () => {
  for (const strings of [en, ptBR]) {
    const message = strings.playlists.noSmartPlaylists;
    assert.ok(message.includes(strings.madeForYou.card.title));
    assert.ok(message.includes(strings.tabs.playlists));
    assert.doesNotMatch(message, /when they have songs|quando têm músicas/i);
  }
});

test("a shown one with no songs today still lists, and opens its empty page", () => {
  const today = [playlist("throwback-1m", 2), playlist("just-arrived", 0)];
  assert.deepEqual(
    smartPlaylistsInPlaylists(today, ["just-arrived", "throwback-1m"], true).map(({ id }) => id),
    ["throwback-1m", "just-arrived"],
  );
});

test("a shown one that isn't here today (a Throwbacks step that left) stays chosen, unlisted", () => {
  const shown = ["throwback-6m", "just-arrived"];
  assert.deepEqual(
    smartPlaylistsInPlaylists([playlist("just-arrived")], shown, true).map(({ id }) => id),
    ["just-arrived"],
  );
  assert.deepEqual(switchSmartPlaylist(shown, "just-arrived", false), ["throwback-6m"]);
});

test("the switches card has a row per smart playlist today, in Home's order, all off at first", () => {
  const today = [playlist("throwback-1y"), playlist("just-arrived", 0), playlist("never-played")];
  assert.deepEqual(smartPlaylistSwitches(today, [], true), [
    { id: "throwback-1y", on: false, needsYouTubeMusic: false },
    { id: "just-arrived", on: false, needsYouTubeMusic: false },
    { id: "never-played", on: false, needsYouTubeMusic: false },
  ]);
  assert.deepEqual(
    smartPlaylistSwitches(today, ["never-played", "unknown"], true).map(({ on }) => on),
    [false, false, true],
  );
});

test("only Global top needs YouTube Music: with it off, its row is greyed and it leaves Playlists", () => {
  assert.equal(madeForYouNeedsYouTubeMusic("global-top"), true);
  assert.equal(madeForYouNeedsYouTubeMusic("releases-for-you"), false);
  assert.equal(madeForYouNeedsYouTubeMusic("just-arrived"), false);
  const today = [playlist("global-top"), playlist("just-arrived")];
  const shown = ["global-top", "just-arrived"];
  assert.deepEqual(smartPlaylistSwitches(today, shown, false), [
    { id: "global-top", on: false, needsYouTubeMusic: true },
    { id: "just-arrived", on: true, needsYouTubeMusic: false },
  ]);
  assert.deepEqual(
    smartPlaylistsInPlaylists(today, shown, false).map(({ id }) => id),
    ["just-arrived"],
  );
  // The choice itself is kept: YT Music back on shows it again.
  assert.deepEqual(
    smartPlaylistsInPlaylists(today, shown, true).map(({ id }) => id),
    ["global-top", "just-arrived"],
  );
});

test("two choices are the same when they hold the same ids in the same order", () => {
  assert.equal(sameSmartPlaylistsShown(["a", "b"], ["a", "b"]), true);
  assert.equal(sameSmartPlaylistsShown(["a", "b"], ["b", "a"]), false);
  assert.equal(sameSmartPlaylistsShown(["a"], ["a", "b"]), false);
});

test("the menu action, the card's row and its lead read in both languages", () => {
  assert.equal(en.madeForYou.showInPlaylists, "Show in Playlists");
  assert.equal(en.madeForYou.removeFromPlaylists, "Remove from Playlists");
  assert.equal(ptBR.madeForYou.showInPlaylists, "Mostrar em Playlists");
  assert.equal(ptBR.madeForYou.removeFromPlaylists, "Tirar de Playlists");
  assert.equal(en.madeForYou.card.title, "Smart playlists");
  assert.equal(ptBR.madeForYou.card.title, "Playlists inteligentes");
  assert.equal(en.madeForYou.card.row(2), "2 in Playlists");
  assert.equal(ptBR.madeForYou.card.row(2), "2 em Playlists");
  assert.equal(ptBR.madeForYou.card.lead, "Escolha quais aparecem em Playlists e no Android Auto.");
  assert.equal(ptBR.madeForYou.card.needsYtMusic, "Precisa do YouTube Music");
});
