import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import type { MixSliders } from "@wave/core";

import { createMixReranker, type MixRerankOutcome } from "./mixRerank.ts";

type Row = "artist-mixes" | "genre-mixes";

/** A phone whose mix rows were saved at [ranked] sliders, the sliders now [sliders]. */
const phoneWith = (
  options: {
    readonly sliders?: MixSliders;
    readonly ranked?: MixSliders | null;
    /** A re-rank's outcome; absent: it ranks at the sliders now. */
    readonly outcome?: (row: Row) => MixRerankOutcome<string> | undefined;
  } = {},
) => {
  let sliders: MixSliders = options.sliders ?? { faithfulness: 3, popularity: 3 };
  const saved = new Map<Row, string | null>([
    ["artist-mixes", "artist mixes"],
    ["genre-mixes", "genre mixes"],
  ]);
  const rankedWith = new Map<Row, MixSliders | null>([
    ["artist-mixes", options.ranked === undefined ? sliders : options.ranked],
    ["genre-mixes", options.ranked === undefined ? sliders : options.ranked],
  ]);
  const building = new Set<Row>();
  const ranks: Row[] = [];
  /** While held, a re-rank waits for `release`. */
  let held: Promise<void> | null = null;
  let release = (): void => {};
  const reranker = createMixReranker<Row, string>({
    buildable: () => true,
    slidersNow: () => sliders,
    saved: (row) => saved.get(row) ?? null,
    building: (row) => building.has(row),
    rankedWith: {
      get: (row) => rankedWith.get(row) ?? null,
      set: (row, value) => rankedWith.set(row, value),
    },
    rank: async (row, mixes) => {
      ranks.push(row);
      await held;
      return (
        options.outcome?.(row) ?? {
          ranked: true,
          mixes: `${mixes} reranked`,
          sliders: sliders,
        }
      );
    },
    save: (row, mixes) => saved.set(row, mixes),
  });
  /** Home coming into focus: every row asked to re-rank, then whatever that started settles. */
  const focus = async () => {
    reranker.rerank("artist-mixes");
    reranker.rerank("genre-mixes");
    await setImmediate();
  };
  return {
    reranker,
    hold: () => {
      held = new Promise((resolve) => {
        release = resolve;
      });
    },
    release: async () => {
      held = null;
      release();
      await setImmediate();
    },
    ranks,
    saved,
    rankedWith,
    focus,
    moveSliders: async (next: MixSliders) => {
      sliders = next;
      reranker.rerank("artist-mixes");
      reranker.rerank("genre-mixes");
      await setImmediate();
    },
  };
};

test("a Home focus with the sliders the saved mixes were ranked at re-ranks nothing", async () => {
  // Mixes loaded at startup, kept with the sliders they were ranked at.
  const phone = phoneWith({ ranked: { faithfulness: 3, popularity: 3 } });
  await phone.focus();
  await phone.focus();
  assert.deepEqual(phone.ranks, []);
});

test("a failed re-rank isn't tried again on every Home focus, but a slider move tries again", async () => {
  let fails = true;
  const phone = phoneWith({
    ranked: { faithfulness: 1, popularity: 3 },
    outcome: () => (fails ? { ranked: false } : undefined),
  });
  await phone.focus();
  await phone.focus();
  await phone.focus();
  assert.deepEqual(phone.ranks, ["artist-mixes", "genre-mixes"]);
  fails = false;
  await phone.moveSliders({ faithfulness: 2, popularity: 3 });
  assert.deepEqual(phone.ranks.slice(2), ["artist-mixes", "genre-mixes"]);
  assert.deepEqual(phone.rankedWith.get("genre-mixes"), { faithfulness: 2, popularity: 3 });
});

test("a slider move re-ranks each row once, however often Home comes into focus meanwhile", async () => {
  const phone = phoneWith();
  phone.hold();
  await phone.moveSliders({ faithfulness: 3, popularity: 5 });
  await phone.focus();
  await phone.focus();
  await phone.release();
  await phone.focus();
  assert.deepEqual(phone.ranks, ["artist-mixes", "genre-mixes"]);
  assert.equal(phone.saved.get("artist-mixes"), "artist mixes reranked");
  assert.deepEqual(phone.rankedWith.get("artist-mixes"), { faithfulness: 3, popularity: 5 });
});

test("mixes saved without the sliders they were ranked at re-rank once, then no more", async () => {
  const phone = phoneWith({ ranked: null });
  await phone.focus();
  await phone.focus();
  assert.deepEqual(phone.ranks, ["artist-mixes", "genre-mixes"]);
  assert.deepEqual(phone.rankedWith.get("artist-mixes"), { faithfulness: 3, popularity: 3 });
});
