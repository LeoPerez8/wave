import type { ReactNode } from "react";
import { View } from "react-native";

import { ScreenHeader } from "@/components/ScreenHeader";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { PageTopGradient } from "@/pageGradient/PageGradient";

import { StatsScroll } from "./StatsScroll";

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
  const list = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={title} />
      <StatsScroll list={list}>{children}</StatsScroll>
    </View>
  );
}
