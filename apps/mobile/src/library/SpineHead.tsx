import type { ReactNode } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";

import type { Spine } from "./useSpine";

/**
 * The head of a list with an A–Z [spine] (find, count line, sort, Play/Shuffle): it reaches
 * past the list's right padding to the page margin, so showing the spine or not moves only the
 * rows (#2384), and it tells the spine its height, so the spine keeps clear of it.
 */
export function SpineHead({ spine, children }: { spine: Spine; children: ReactNode }) {
  return (
    <View style={{ marginRight: grid.margin - spine.paddingRight }} onLayout={spine.onHeadLayout}>
      {children}
    </View>
  );
}
