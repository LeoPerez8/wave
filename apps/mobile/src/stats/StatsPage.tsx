import type { ReactNode } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** A page opened from Stats or a song's card: its [title] over sections that scroll. */
export function StatsPage({
  title,
  ready,
  children,
}: {
  title: string;
  /** Whether its plays were read. */
  ready: boolean;
  children: ReactNode;
}) {
  useScreenContent(ready);
  const bottomInset = useChromeInset();
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={title} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        {children}
      </HeldAnimatedScrollView>
    </View>
  );
}
