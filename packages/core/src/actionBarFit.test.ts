import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { actionBarLabel, CAPTION_INSET, fitActionBar, type ItemAction } from "./index.ts";
import { linesOf } from "./textFit.ts";

const SONGS: readonly ItemAction[] = [
  "playNext",
  "addToQueue",
  "addToPlaylist",
  "favorite",
  "goToAlbum",
  "goToArtist",
  "fixSongs",
  "delete",
];
/** What each list's selection offers, the most buttons first. */
const LISTS: Readonly<Record<string, readonly ItemAction[]>> = {
  playlist: [
    "playNext",
    "addToQueue",
    "addToPlaylist",
    "unfavorite",
    "removeFromPlaylist",
    "goToArtist",
    "delete",
  ],
  missingInPlaylist: [
    "playNext",
    "addToQueue",
    "addToPlaylist",
    "favorite",
    "removeFromPlaylist",
    "download",
    "removeFromLibrary",
  ],
  queue: [
    "removeFromQueue",
    "playNext",
    "addToQueue",
    "addToPlaylist",
    "favorite",
    "delete",
    "share",
  ],
  history: [
    "removeFromHistory",
    "playNext",
    "addToQueue",
    "addToPlaylist",
    "favorite",
    "goToArtist",
  ],
  songs: SONGS,
  recognized: ["playNext", "addToQueue", "addToPlaylist", "favorite", "download", "goToArtist"],
  albums: [
    "playNext",
    "addToQueue",
    "addToPlaylist",
    "downloadMissingSongs",
    "goToArtist",
    "fixSongs",
  ],
  playlists: ["playNext", "addToQueue", "addToPlaylist", "fixSongs", "deletePlaylists"],
  mixed: ["playNext", "addToQueue", "addToPlaylist"],
};

const fit = (
  actions: readonly ItemAction[],
  screen: number,
  fontScale: number,
  language: "en" | "pt-BR",
) => {
  const { bar, more, captionScale } = fitActionBar(
    actions.map((action) => ({ action })),
    { slots: 5, width: screen - 48, fontScale, language },
  );
  return {
    actions: bar.map(({ entry }) => entry.action),
    captions: bar.map(({ caption }) => caption),
    more: more.map(({ action }) => action),
    captionScale,
  };
};

describe("fitActionBar", () => {
  test("no caption breaks inside a word or goes under its size at font 1, on any list", () => {
    for (const [name, actions] of Object.entries(LISTS))
      for (const language of ["en", "pt-BR"] as const)
        for (const screen of [360, 384, 412])
          for (const fontScale of [1, 1.15, 1.3, 2]) {
            const { captions, more, captionScale } = fit(actions, screen, fontScale, language);
            const at = `${name} ${language} ${screen} ${fontScale}`;
            const buttons = captions.length + (more.length > 0 ? 1 : 0);
            const room = (screen - 48) / buttons - CAPTION_INSET * 2;
            assert.ok(captionScale >= 1 && captionScale <= fontScale, at);
            for (const caption of captions)
              assert.ok(linesOf(caption, room, 12 * captionScale) <= 2, `${at}: ${caption}`);
          }
  });

  test("captions on two lines grow no taller than the bar, one line's grow with the font", () => {
    for (const [name, actions] of Object.entries(LISTS))
      for (const language of ["en", "pt-BR"] as const)
        for (const screen of [360, 384, 412]) {
          const { captions, more, captionScale } = fit(actions, screen, 1.3, language);
          const room = (screen - 48) / (captions.length + (more.length > 0 ? 1 : 0));
          const wraps = captions.some(
            (caption) => linesOf(caption, room - CAPTION_INSET * 2, 12 * captionScale) > 1,
          );
          assert.ok(!wraps || captionScale <= 1.2, `${name} ${language} ${screen}`);
        }
    assert.equal(fit(LISTS.mixed!, 412, 1.3, "en").captionScale, 1.3);
  });

  test("captions that fit are the full ones, at the font's scale", () => {
    const { captions, captionScale } = fit(LISTS.playlist!, 412, 1, "en");
    assert.deepEqual(
      captions,
      LISTS.playlist!.filter((action) => action !== "goToArtist").map((a) => actionBarLabel(a)),
    );
    assert.equal(captionScale, 1);
    assert.equal(fit(LISTS.mixed!, 360, 1.3, "pt-BR").captions[0], "Reproduzir a seguir");
    assert.equal(fit(LISTS.mixed!, 360, 1.3, "pt-BR").captionScale, 1.2);
  });

  test("with no room for them every caption shortens, before any action leaves the bar", () => {
    const { captions, actions, more, captionScale } = fit(LISTS.playlists!, 360, 1, "pt-BR");
    assert.deepEqual(captions.slice(0, 3), ["A seguir", "Fila", "Play\u00adlist"]);
    assert.deepEqual(actions, LISTS.playlists);
    assert.deepEqual(more, []);
    assert.equal(captionScale, 1);
  });

  test("then what isn't primary moves to More, before the text gives up any size", () => {
    const { actions, more, captionScale } = fit(LISTS.playlists!, 360, 1.3, "pt-BR");
    assert.deepEqual(actions, ["playNext", "addToQueue", "addToPlaylist"]);
    assert.deepEqual(more, ["fixSongs", "deletePlaylists"]);
    assert.equal(captionScale, 1.3);
  });

  test("the primary actions stay on the bar and their text grows less", () => {
    const { actions, captionScale } = fit(LISTS.playlist!, 360, 1.3, "pt-BR");
    assert.deepEqual(
      actions,
      LISTS.playlist!.filter((action) => action !== "goToArtist"),
    );
    assert.ok(captionScale >= 1 && captionScale < 1.3);
  });

  test("a font smaller than the standard one keeps its size", () => {
    assert.equal(fit(LISTS.songs!, 360, 0.85, "en").captionScale, 0.85);
  });
});
