import assert from "node:assert/strict";
import { test } from "node:test";

import { createRecapMusicLoan } from "./recapMusicLoan.ts";

test("a silent slide pauses Recap music while keeping the same queue loan", async () => {
  const events: string[] = [];
  let borrows = 0;
  const music = createRecapMusicLoan<string>({
    muted: true,
    borrow: async () => {
      borrows++;
      return {
        play: async (track) => void events.push(`play:${track}`),
        giveBack: async () => void events.push("giveBack"),
      };
    },
    setMuted: async (muted) => void events.push(`mute:${muted}`),
    pause: async () => void events.push("pause"),
    resume: async () => void events.push("resume"),
  });

  await music.setMuted(true);
  assert.deepEqual(
    events,
    [],
    "changing the preference before borrowing leaves owner playback alone",
  );
  await music.play("first", false);
  await music.silent();
  await music.hold(false);
  assert.deepEqual(
    events,
    ["mute:true", "play:first", "pause"],
    "releasing a hold on a silent slide must not resume the Recap song",
  );
  await music.play("second", false);

  assert.equal(borrows, 1);
  assert.deepEqual(events, ["mute:true", "play:first", "pause", "play:second"]);
});

test("closing pauses and restores the queue before clearing mute", async () => {
  const events: string[] = [];
  const music = createRecapMusicLoan<string>({
    muted: false,
    borrow: async () => ({
      play: async () => {},
      giveBack: async () => void events.push("giveBack"),
    }),
    setMuted: async (muted) => void events.push(`mute:${muted}`),
    pause: async () => {},
    resume: async () => {},
  });

  await music.play("recap song", false);
  await music.setMuted(true);
  await music.close();

  assert.deepEqual(events, ["mute:false", "mute:true", "giveBack", "mute:false"]);
});

/** A loan whose borrow waits, and what reached the player. */
const slowLoan = () => {
  const events: string[] = [];
  const borrowed = Promise.withResolvers<void>();
  const music = createRecapMusicLoan<string>({
    muted: false,
    borrow: async () => {
      events.push("borrow");
      await borrowed.promise;
      return {
        play: async (track) => void events.push(`play:${track}`),
        giveBack: async () => void events.push("giveBack"),
      };
    },
    setMuted: async (muted) => void events.push(`mute:${muted}`),
    pause: async () => void events.push("pause"),
    resume: async () => void events.push("resume"),
  });
  return { music, events, borrowed };
};

test("a step still waiting when the Recap is left does nothing, so what plays next keeps playing", async () => {
  const { music, events } = slowLoan();
  music.leave();
  await music.play("recap song", false);
  await music.setMuted(true);
  await music.silent();
  await music.close();
  assert.deepEqual(events, []);
});

test("a Recap left while its song borrows the queue gives it back unplayed", async () => {
  const { music, events, borrowed } = slowLoan();
  const playing = music.play("recap song", false);
  music.leave();
  borrowed.resolve();
  await playing;
  await music.hold(true);
  await music.silent();
  await music.close();
  assert.deepEqual(events, ["borrow", "mute:false", "giveBack", "mute:false"]);
});
