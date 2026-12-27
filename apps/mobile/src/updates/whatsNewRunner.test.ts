import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PublishedRelease } from "@wave/core";
import * as Effect from "effect/Effect";

import { createWhatsNewRunner, type WhatsNewSurroundings } from "./whatsNewRunner.ts";

const release: PublishedRelease = {
  version: "0.47.0",
  notes: {
    en: { new: ["A"], fixes: [] },
    "pt-BR": { new: ["B"], fixes: [] },
  },
};

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A runner over a stored seen version and a scripted service, standing for one launch of Wave. */
const launch = ({
  seen,
  runningVersion = "0.47.0",
  answer = Effect.succeed([release]),
}: {
  seen: { value: string | null };
  runningVersion?: string;
  answer?: Effect.Effect<readonly PublishedRelease[], unknown>;
}) => {
  const asked: string[] = [];
  const logged: string[] = [];
  const cards: { dismiss: () => void; seeAll: () => void; hidden: boolean }[] = [];
  let versionHistoryOpened = 0;
  const surroundings: { -readonly [K in keyof WhatsNewSurroundings]: WhatsNewSurroundings[K] } = {
    visible: true,
    nowPlayingShown: false,
    cardOpen: false,
    wanted: true,
    channel: "main",
  };
  let now = 1_000_000_000;
  let finished = 0;
  let released = 0;
  let current = answer;
  const runner = createWhatsNewRunner({
    runningVersion,
    seenVersion: {
      get: () => seen.value,
      set: (version) => {
        seen.value = version;
      },
    },
    fetchNotes: (from, to) => {
      asked.push(`${from}..${to}`);
      return current;
    },
    surroundings: () => surroundings,
    show: (_, dismissed, seeAll) => {
      const card = { dismiss: dismissed, seeAll, hidden: false };
      cards.push(card);
      surroundings.cardOpen = true;
      return () => {
        card.hidden = true;
        surroundings.cardOpen = false;
        // As the real card does: closing it tells whoever follows the overlays, at once.
        runner.reconsider();
      };
    },
    now: () => now,
    log: (_, message) => logged.push(message),
    onFinished: () => finished++,
    onReleased: () => released++,
    openVersionHistory: () => versionHistoryOpened++,
  });
  return {
    runner,
    asked,
    logged,
    cards,
    surroundings,
    finishedCount: () => finished,
    releasedCount: () => released,
    answerWith: (next: Effect.Effect<readonly PublishedRelease[], unknown>) => {
      current = next;
    },
    versionHistoryOpened: () => versionHistoryOpened,
    later: (ms: number) => {
      now += ms;
    },
  };
};

describe("What's New", () => {
  it("skips ti notes with Beta tester off, including when switched off during a fetch", async () => {
    for (const startOnBeta of [false, true]) {
      const seen = { value: "0.46.2" };
      const app = launch({ seen, runningVersion: "0.47.0-ti" });
      app.surroundings.channel = startOnBeta ? "ti" : "main";
      app.runner.reconsider();
      app.surroundings.channel = "main";
      app.runner.reconsider();
      await settle();
      assert.equal(app.asked.length, startOnBeta ? 1 : 0);
      assert.equal(app.cards.length, 0);
      assert.equal(seen.value, "0.47.0-ti");
    }
  });

  it("shows nothing on a fresh install, and remembers the version", async () => {
    const seen = { value: null };
    const app = launch({ seen });
    app.runner.reconsider();
    await settle();
    assert.equal(seen.value, "0.47.0");
    assert.deepEqual(app.asked, []);
    assert.equal(app.cards.length, 0);
    assert.equal(app.finishedCount(), 1);
  });

  it("turned off, remembers the new version without asking for its notes", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen });
    app.surroundings.wanted = false;
    app.runner.reconsider();
    await settle();
    assert.equal(seen.value, "0.47.0");
    assert.deepEqual(app.asked, []);
    assert.equal(app.cards.length, 0);
    assert.equal(app.finishedCount(), 1);
    assert.equal(app.releasedCount(), 1);
  });

  it("asks for what came after the seen version and opens one card", async () => {
    const app = launch({ seen: { value: "0.46.2" } });
    app.runner.reconsider();
    await settle();
    app.runner.reconsider();
    await settle();
    assert.deepEqual(app.asked, ["0.46.2..0.47.0"]);
    assert.equal(app.cards.length, 1);
  });

  it("doesn't return after being dismissed, in this launch or the next", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen });
    app.runner.reconsider();
    await settle();
    app.cards[0]?.dismiss();
    assert.equal(seen.value, "0.47.0");
    assert.equal(app.finishedCount(), 1);
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 1);

    const next = launch({ seen });
    next.runner.reconsider();
    await settle();
    assert.deepEqual(next.asked, []);
    assert.equal(next.cards.length, 0);
  });

  it("See All counts as dismissing the card and opens Version History", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen });
    app.runner.reconsider();
    await settle();
    app.cards[0]?.seeAll();
    assert.equal(seen.value, "0.47.0");
    assert.equal(app.versionHistoryOpened(), 1);
    assert.equal(app.finishedCount(), 1);
    // Back from Version History: the card was dealt with, so it doesn't come back.
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 1);
    assert.equal(app.versionHistoryOpened(), 1);
  });

  it("comes back after a JS reload that came before the dismissal", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen });
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 1);
    assert.equal(seen.value, "0.46.2");

    const reloaded = launch({ seen });
    reloaded.runner.reconsider();
    await settle();
    assert.equal(reloaded.cards.length, 1);
  });

  it("waits for Wave to be visible, as after a reload in the background", async () => {
    const app = launch({ seen: { value: "0.46.2" } });
    app.surroundings.visible = false;
    app.runner.reconsider();
    await settle();
    assert.deepEqual(app.asked, []);
    app.surroundings.visible = true;
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 1);
  });

  it("holds the card while Now Playing is up, and opens it once it's gone", async () => {
    const app = launch({ seen: { value: "0.46.2" } });
    app.surroundings.nowPlayingShown = true;
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 0);
    app.surroundings.nowPlayingShown = false;
    app.runner.reconsider();
    assert.equal(app.cards.length, 1);
  });

  it("takes an open card down when Now Playing comes up, and brings it back unseen", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen });
    app.runner.reconsider();
    await settle();
    app.surroundings.nowPlayingShown = true;
    app.runner.reconsider();
    assert.equal(app.cards[0]?.hidden, true);
    assert.equal(seen.value, "0.46.2");
    app.surroundings.nowPlayingShown = false;
    app.runner.reconsider();
    assert.equal(app.cards.length, 2);
    assert.deepEqual(app.asked, ["0.46.2..0.47.0"]);
  });

  it("shows nothing and raises nothing when the fetch fails, then asks again later", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen, answer: Effect.fail(new Error("offline")) });
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 0);
    assert.equal(seen.value, "0.46.2");
    assert.match(app.logged.join("\n"), /offline/);
    app.runner.reconsider();
    await settle();
    assert.equal(app.asked.length, 1);
    app.later(15 * 60_000);
    app.runner.reconsider();
    await settle();
    assert.equal(app.asked.length, 2);
  });

  it("names why the fetch failed, past Effect's wrapper", async () => {
    const app = launch({
      seen: { value: "0.46.2" },
      answer: Effect.tryPromise(() => Promise.reject(new TypeError("Network request failed"))),
    });
    app.runner.reconsider();
    await settle();
    assert.deepEqual(app.logged, [
      "The release notes fetch failed: TypeError: Network request failed",
    ]);
  });

  it("stops holding back what waits for it once a fetch fails, and still shows a later retry's notes", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen, answer: Effect.fail(new Error("offline")) });
    app.runner.reconsider();
    await settle();
    assert.equal(app.releasedCount(), 1);
    assert.equal(app.finishedCount(), 0);
    app.answerWith(Effect.succeed([release]));
    app.later(15 * 60_000);
    app.runner.reconsider();
    await settle();
    assert.equal(app.cards.length, 1);
    app.cards[0]!.dismiss();
    assert.equal(app.releasedCount(), 1, "released once");
    assert.equal(seen.value, "0.47.0");
  });

  it("releases what waits for it when it finishes", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen });
    app.runner.reconsider();
    await settle();
    assert.equal(app.releasedCount(), 0, "not while the card is still to come");
    app.cards[0]!.dismiss();
    assert.equal(app.releasedCount(), 1);
  });

  it("moves on with nothing to show when the notes have nothing to say", async () => {
    const seen = { value: "0.46.2" };
    const app = launch({ seen, answer: Effect.succeed([]) });
    app.runner.reconsider();
    await settle();
    assert.equal(seen.value, "0.47.0");
    assert.equal(app.cards.length, 0);
    assert.equal(app.finishedCount(), 1);
  });
});
