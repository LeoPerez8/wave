import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  fitMenuCards,
  playShuffleScale,
  tabNameScale,
  type MenuCard,
  type TabBarTab,
} from "./index.ts";

const LANGUAGES = ["en", "pt-BR"] as const;
const FONT_SCALES = [1, 1.3, 2] as const;

describe("fitMenuCards", () => {
  /** Each caption's widest unbroken piece in Inter Regular, in em, measured from the font. */
  const WHOLE: Readonly<Record<string, number>> = {
    Reproduzir: 5.158,
    Favoritar: 4.153,
    Desfavoritar: 5.774,
    Playlist: 3.334,
    Favorite: 3.784,
    Unfavorite: 4.907,
    Queue: 3.113,
  };
  const COLLECTION: readonly MenuCard[] = ["play", "playNext", "addToQueue", "addToPlaylist"];
  /** The text's room in each of [count] cards across a sheet on a [screen] wide phone. */
  const roomOf = (screen: number, count: number) => (screen - 48 - 8 * (count - 1)) / count - 8;
  const fit = (
    cards: readonly MenuCard[],
    screen: number,
    fontScale: number,
    language: "en" | "pt-BR",
  ) => fitMenuCards(cards, { room: roomOf(screen, cards.length), fontScale, language });

  test("a playlist's Play keeps its word whole on a 360 dp phone in Portuguese, a little smaller", () => {
    const { captions, captionScale } = fit(COLLECTION, 360, 1, "pt-BR");
    assert.deepEqual(captions, ["Reproduzir", "A seguir", "Fila", "Playlist"]);
    assert.ok(WHOLE.Reproduzir! * 13 * captionScale <= roomOf(360, 4));
    assert.ok(captionScale >= 0.85 && captionScale < 1);
  });

  test("captions that fit keep the font's size", () => {
    for (const screen of [384, 412])
      assert.equal(fit(COLLECTION, screen, 1, "pt-BR").captionScale, 1);
    for (const fontScale of FONT_SCALES)
      assert.equal(fit(["playNext", "addToQueue"], 360, fontScale, "en").captionScale, fontScale);
    assert.equal(fit(COLLECTION, 360, 0.85, "pt-BR").captionScale, 0.85);
  });

  test("a word too long for 15% less breaks at a syllable, at the font's size", () => {
    const { captions, captionScale } = fit([...COLLECTION, "unfavorite"], 360, 1, "pt-BR");
    assert.equal(captions[0], "Re\u00adpro\u00addu\u00adzir");
    assert.equal(captions[4], "Des\u00adfa\u00advo\u00adri\u00adtar");
    assert.equal(captionScale, 1);
  });

  test("no word is wider than its card unless it has a syllable to break at, on any menu", () => {
    for (const language of LANGUAGES)
      for (const screen of [360, 412])
        for (const fontScale of FONT_SCALES)
          for (const cards of [
            COLLECTION,
            [...COLLECTION, "favorite"],
            [...COLLECTION, "unfavorite"],
            ["playNext", "addToQueue", "addToPlaylist", "unfavorite"],
          ] as const) {
            const { captions, captionScale } = fit(cards, screen, fontScale, language);
            assert.ok(captionScale >= 0.85 && captionScale <= fontScale);
            for (const caption of captions) {
              const em = WHOLE[caption];
              if (em === undefined) continue;
              assert.ok(
                em * 13 * captionScale <= roomOf(screen, cards.length),
                `${language} ${screen} ${fontScale}: ${caption}`,
              );
            }
          }
  });
});

describe("playShuffleScale", () => {
  const LABELS = ["Reproduzir", "Aleatório"];
  // In Inter Medium, measured from the font: 5.229 and 4.311 em.
  const drawn = (scale: number) => (5.229 + 4.311) * 16 * scale;

  test("the pair grows as far as its line holds, and no further", () => {
    // An artist's pills on a 360 dp phone: 312 less the icons, gaps and padding.
    for (const fontScale of [1.3, 2]) {
      const scale = playShuffleScale(LABELS, { room: 192, fontScale });
      assert.ok(scale > 1.2 && drawn(scale) <= 192, String(scale));
    }
  });

  test("labels that fit keep the font's scale", () => {
    assert.equal(playShuffleScale(LABELS, { room: 192, fontScale: 1 }), 1);
    assert.equal(playShuffleScale(["Play", "Shuffle"], { room: 192, fontScale: 2 }), 2);
  });

  test("they never get smaller than at font scale 1", () => {
    assert.equal(playShuffleScale(LABELS, { room: 100, fontScale: 1.3 }), 1);
    assert.equal(playShuffleScale(LABELS, { room: 100, fontScale: 0.85 }), 0.85);
  });
});

describe("tabNameScale", () => {
  const names = (language: "en" | "pt-BR", tabs: readonly TabBarTab[]) =>
    tabs.map((tab) => catalogueOf(language).tabs[tab]);

  test("tab names grow together until the longest fills its tab", () => {
    // Home, Library and Playlists beside Search on a 360 dp phone: 80 each, 8 of them kept clear.
    const portuguese = names("pt-BR", ["index", "library", "playlists"]);
    const scale = tabNameScale(portuguese, { room: 72, fontScale: 2 });
    // "Biblioteca" is 4.778 em in Inter SemiBold, measured from the font.
    assert.ok(scale > 1.2 && 4.778 * 12 * scale <= 72, String(scale));
    assert.equal(tabNameScale(portuguese, { room: 72, fontScale: 1 }), 1);
  });

  test("on a crowded bar they keep their size at font scale 1", () => {
    const portuguese = names("pt-BR", ["index", "library", "favorites", "playlists"]);
    for (const fontScale of FONT_SCALES)
      assert.equal(tabNameScale(portuguese, { room: 52, fontScale }), 1);
  });
});
