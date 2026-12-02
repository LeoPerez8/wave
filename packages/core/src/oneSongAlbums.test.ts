import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { homeCardsShown, type HomeCardShape } from "./index.ts";

/** A test card: an album (its song count and song, when read), a song, or something else. */
type Card =
  | { readonly album: string; readonly songCount?: number; readonly song?: string }
  | { readonly song: string }
  | { readonly playlist: string };

const shape = (card: Card): HomeCardShape<string> =>
  "album" in card
    ? { kind: "album", songCount: card.songCount, song: card.song }
    : "song" in card
      ? { kind: "song", song: card.song }
      : { kind: "other" };

const shown = (cards: readonly Card[]) =>
  homeCardsShown(cards, shape, (song) => song).map((entry) =>
    entry.kind === "song" ? `song ${entry.song} (from ${JSON.stringify(entry.card)})` : entry.card,
  );

describe("homeCardsShown", () => {
  test("an album with one song shows as that song, in the album's place", () => {
    const cards: Card[] = [
      { playlist: "Mix" },
      { album: "Single", songCount: 1, song: "Only" },
      { album: "LP", songCount: 9 },
    ];
    assert.deepEqual(shown(cards), [
      { playlist: "Mix" },
      `song Only (from ${JSON.stringify(cards[1])})`,
      { album: "LP", songCount: 9 },
    ]);
  });

  test("an album stays one while its song count or its song is unknown", () => {
    const cards: Card[] = [
      { album: "Unread" },
      { album: "Counted", songCount: 1 },
      { album: "Two", songCount: 2, song: "First" },
      { album: "Empty", songCount: 0 },
    ];
    assert.deepEqual(shown(cards), cards);
  });

  test("a song shown twice shows once, in the higher place", () => {
    const single = { album: "Single", songCount: 1, song: "Only" } as const;
    assert.deepEqual(shown([{ song: "Only" }, single, { album: "LP" }]), [
      { song: "Only" },
      { album: "LP" },
    ]);
    assert.deepEqual(shown([single, { album: "LP" }, { song: "Only" }]), [
      `song Only (from ${JSON.stringify(single)})`,
      { album: "LP" },
    ]);
  });

  test("songs that aren't one-song albums are left as they are", () => {
    const cards: Card[] = [{ song: "A" }, { song: "B" }, { album: "LP", songCount: 3 }];
    assert.deepEqual(shown(cards), cards);
  });
});
