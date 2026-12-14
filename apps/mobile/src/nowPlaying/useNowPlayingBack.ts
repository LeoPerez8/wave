import type { NowPlayingScreensEvent } from "@wave/core";
import { useEffect, useEffectEvent } from "react";

import { addScreenBackHandler } from "@/overlay/back";
import { closeNowPlaying } from "./sheet";

export function useNowPlayingBack(
  shown: boolean,
  send: (event: NowPlayingScreensEvent) => boolean,
) {
  // Keep the sheet below handlers installed later (for example, picking lyric lines).
  // Page changes replace send, but must not move the sheet up the Back stack.
  const onBack = useEffectEvent(() => {
    if (send({ type: "back" })) closeNowPlaying(undefined, "Back");
    return true;
  });
  useEffect(() => {
    if (!shown) return;
    return addScreenBackHandler(() => onBack());
  }, [shown]);
}
