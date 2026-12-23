import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { favoriteToast } from "./index.ts";

describe("favoriteToast", () => {
  test("a swipe, menu or selection confirms favoriting one song", () => {
    for (const source of ["swipe", "menu", "selection"] as const)
      assert.equal(favoriteToast(source, true, 1), "Added to Favorites");
  });

  test("favoriting from Now Playing and empty selections have no toast", () => {
    for (const source of ["swipe", "menu", "selection", "nowPlaying"] as const) {
      assert.equal(favoriteToast(source, true, 0), null);
      assert.equal(favoriteToast(source, false, 0), null);
    }
    assert.equal(favoriteToast("nowPlaying", true, 1), null);
  });

  test("unfavoriting has a toast wherever it's done in the app", () => {
    for (const source of ["swipe", "menu", "selection", "nowPlaying", "recognize"] as const)
      assert.equal(favoriteToast(source, false, 1), "Removed from Favorites");
    assert.equal(favoriteToast("selection", false, 12), "12 songs removed from Favorites");
  });

  test("Recognize's star and the match notification's button confirm favoriting themselves", () => {
    assert.equal(favoriteToast("recognize", true, 1), null);
    assert.equal(favoriteToast("notification", true, 1), null);
  });

  test("the match notification's button, with no screen, and a dislike, with its own toast, have none", () => {
    for (const source of ["notification", "dislike"] as const) {
      assert.equal(favoriteToast(source, false, 1), null);
      assert.equal(favoriteToast(source, true, 1), null);
    }
  });

  test("a selection of several songs says how many were added", () => {
    assert.equal(favoriteToast("selection", true, 2), "Added 2 songs to Favorites");
    assert.equal(favoriteToast("selection", true, 12), "Added 12 songs to Favorites");
  });
});

describe("favoriteToast in Portuguese", () => {
  test("one song and several", () => {
    assert.equal(favoriteToast("menu", true, 1, "pt-BR"), "Adicionada às Favoritas");
    assert.equal(
      favoriteToast("selection", true, 3, "pt-BR"),
      "3 músicas adicionadas às Favoritas",
    );
    assert.equal(favoriteToast("menu", false, 1, "pt-BR"), "Removida das Favoritas");
    assert.equal(
      favoriteToast("selection", false, 3, "pt-BR"),
      "3 músicas removidas das Favoritas",
    );
  });
});
