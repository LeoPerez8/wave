import { MOTION_MS } from "@wave/core";
import type { ComponentRef } from "react";
import { findNodeHandle, type View } from "react-native";

import { WaveNative } from "@/native/waveNative";
import { hostCards, onOverlaysChange } from "@/overlay/overlay";

import { motionDuration } from "./motionDuration";

/** The longest a list waits for its picture, in ms; without it the change is a plain one. */
const TAKEN_WITHIN = 500;
/** The longest its fade is waited for, in ms. */
const FADED_WITHIN = 2000;

const within = <T>(ms: number, work: Promise<T>, late: NoInfer<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<T>((done) => {
    timer = setTimeout(done, ms, late);
  });
  return Promise.race([work.catch(() => late), limit]).finally(() => clearTimeout(timer));
};

/** Once no card stands over the screen: it would be in the picture, which outlives it. */
const cardsGone = (): Promise<void> => {
  if (hostCards().entries.length === 0) return Promise.resolve();
  return new Promise((done) => {
    const stop = onOverlaysChange(() => {
      if (hostCards().entries.length > 0) return;
      stop();
      done();
    });
  });
};

/** A picture of a list, over it: see `ListPicture.kt`. */
export type ListPicture = {
  /** Puts it there, once one that fades has gone; false when it couldn't be taken in time. */
  readonly cover: () => Promise<boolean>;
  /** Fades it away over what the list shows by then; answers once it's gone. */
  readonly fade: () => Promise<void>;
  /** Takes it away at once. */
  readonly drop: () => void;
};

/** The picture of what [view] holds. Every call answers, whatever Android does. */
export const listPicture = (view: () => ComponentRef<typeof View> | null): ListPicture => {
  const tag = () => findNodeHandle(view());
  /** The fade under way, or the last one. */
  let fading: Promise<unknown> = Promise.resolve();
  /** Goes up as the picture is to go: one asked for before that is no longer wanted. */
  let ended = 0;
  return {
    // One that is fading goes first: held half gone, both orders would show until the next one's
    // rows are drawn (#3358).
    cover: async () => {
      const asked = ended;
      await fading;
      let late = false;
      const taken = cardsGone().then(() => {
        const list = late || asked !== ended ? null : tag();
        return list == null ? false : (WaveNative.coverList?.(list) ?? false);
      });
      return within(TAKEN_WITHIN, taken, false).finally(() => {
        late = true;
      });
    },
    fade: async () => {
      ended++;
      const fade = within(
        FADED_WITHIN,
        Promise.resolve(WaveNative.uncoverList?.(motionDuration(MOTION_MS.tabSwitch))),
        undefined,
      );
      fading = fade;
      await fade;
    },
    drop: () => {
      ended++;
      fading = Promise.resolve();
      void WaveNative.uncoverList?.(0).catch(() => {});
    },
  };
};
