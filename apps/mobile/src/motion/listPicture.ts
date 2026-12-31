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
  /** Puts it there; false when it couldn't be taken in time. */
  readonly cover: () => Promise<boolean>;
  /** Fades it away over what the list shows by then; answers once it's gone. */
  readonly fade: () => Promise<void>;
  /** Takes it away at once. */
  readonly drop: () => void;
};

/** The picture of what [view] holds. Every call answers, whatever Android does. */
export const listPicture = (view: () => ComponentRef<typeof View> | null): ListPicture => {
  const tag = () => findNodeHandle(view());
  return {
    cover: () => {
      let late = false;
      const taken = cardsGone().then(() => {
        const list = late ? null : tag();
        return list == null ? false : (WaveNative.coverList?.(list) ?? false);
      });
      return within(TAKEN_WITHIN, taken, false).finally(() => {
        late = true;
      });
    },
    fade: () =>
      within(
        FADED_WITHIN,
        Promise.resolve(WaveNative.uncoverList?.(motionDuration(MOTION_MS.tabSwitch))),
        undefined,
      ),
    drop: () => void WaveNative.uncoverList?.(0).catch(() => {}),
  };
};
