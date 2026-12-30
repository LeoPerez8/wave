import type { ComponentProps } from "react";
import { ScrollView, View } from "react-native";

import { useChromeInset } from "@/chrome/chrome";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { EmptyState } from "./EmptyState";
import { ScreenHeader } from "./ScreenHeader";

/** A mix page with nothing to list: its message stays reachable in a short window and above the floating player. */
export function EmptyMixPage(message: ComponentProps<typeof EmptyState>) {
  const bottomInset = useChromeInset();
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: bottomInset }}>
        <EmptyState {...message} />
      </ScrollView>
    </View>
  );
}
