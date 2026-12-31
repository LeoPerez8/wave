import { createContext, useMemo, type ReactNode } from "react";
import {
  useAnimatedScrollHandler,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import { grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import type { useListScroll } from "@/lib/useListScroll";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";

type PageList = Pick<ReturnType<typeof useListScroll>, "scrollRef" | "scroll">;

/** The page's scroll, for what opens in it to bring itself into view. */
export interface StatsPageScroll extends PageList {
  /** Whether a finger has the page: nothing else moves it from then on. */
  readonly held: SharedValue<boolean>;
}

export const StatsScrollContext = createContext<StatsPageScroll | null>(null);

/** What scrolls in Stats and in its pages. */
export function StatsScroll({ list, children }: { list: PageList; children: ReactNode }) {
  const { scrollRef, scroll } = list;
  const bottomInset = useChromeInset();
  const held = useSharedValue(false);
  // The touch is heard in JavaScript, which may be busy: the drag it becomes is heard on the UI thread.
  const onScroll = useAnimatedScrollHandler({ onBeginDrag: () => held.set(true) }, [held]);
  const page = useMemo(() => ({ scrollRef, scroll, held }), [scrollRef, scroll, held]);
  return (
    <StatsScrollContext value={page}>
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onTouchStart={() => held.set(true)}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        {children}
      </HeldAnimatedScrollView>
    </StatsScrollContext>
  );
}
