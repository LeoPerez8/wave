import { disabledTone } from "@wave/core";
import type { ReactNode } from "react";
import { View } from "react-native";

import { MotionSwap } from "@/motion/MotionSwap";
import { MotionSlot } from "@/motion/MotionSlot";
import { leavesFrom, type FlightPlaceRef } from "@/motion/flightPlace";
import { grid } from "@/catalog/grid";

import { Text } from "./Text";

type Props = {
  label: string;
  /** Where a flight finds the label, and whether its copy is on its way (`motion/rowPage.tsx`). */
  labelRef?: FlightPlaceRef | undefined;
  labelAway?: boolean | undefined;
  /** Under the label, in the secondary tone; it wraps unless `lineLines` caps it. */
  line?: string | null | undefined;
  lineLines?: number;
  /** Keep the button and title in place while a reading replaces its placeholder. */
  animateLine?: boolean;
  /** Kept from screen readers, for a row that reads its line another way (as a hint). */
  lineHidden?: boolean;
  /** Space between the label and its line. */
  lineGap?: number;
  /** Beside the label, on its baseline: a slider's current value. Wraps under it when long. */
  value?: string;
  /** Fade from one value to the next: a state, never a slider's number under the finger. */
  animateValue?: boolean;
  /** Before the label: a page's glyph, a swipe direction's arrow. */
  leading?: ReactNode;
  /** After the label: a switch, a choice's check. */
  trailing?: ReactNode;
  /** The label in Core's disabled tone: an unavailable row. */
  dimmed?: boolean;
  /** A destructive action label, such as Version History's Crash in a debug build. */
  destructive?: boolean;
  /** In a card: the label at body size and no row height of its own. */
  compact?: boolean;
  /** Top and bottom inset. */
  padding?: number | { top: number; bottom: number };
  /** Space between leading, label and trailing. */
  gap?: number;
};

/**
 * The label row every Settings row is drawn on (#1681): an optional leading mark,
 * the label with its line or value, and an optional trailing control. It is at
 * least a row tall, and large text grows it rather than clipping the label.
 * It draws only; the row around it owns the press and what screen readers hear.
 */
export function SettingsRow({
  label,
  labelRef,
  labelAway = false,
  line,
  lineLines,
  animateLine = false,
  lineHidden = false,
  lineGap = 0,
  value,
  animateValue = false,
  leading,
  trailing,
  dimmed = false,
  destructive = false,
  compact = false,
  padding = 0,
  gap = 0,
}: Props) {
  const inset =
    typeof padding === "number"
      ? { paddingVertical: padding }
      : { paddingTop: padding.top, paddingBottom: padding.bottom };
  const tone = dimmed ? disabledTone("text") : destructive ? "destructive" : "foreground";
  const title = (
    <Text
      variant="body"
      weight={400}
      tone={tone}
      className={value === undefined ? undefined : "max-w-full"}
    >
      {label}
    </Text>
  );
  const detail =
    line == null ? null : (
      <Text
        variant="footnote"
        tone="secondary"
        numberOfLines={lineLines}
        importantForAccessibility={lineHidden ? "no" : undefined}
        style={lineGap === 0 ? undefined : { paddingTop: lineGap }}
      >
        {line}
      </Text>
    );
  const state = value !== undefined && (
    <Text variant="body" weight={400} tone="secondary" tabular className="max-w-full">
      {value}
    </Text>
  );
  return (
    <View
      className="flex-row items-center"
      style={{ minHeight: compact || value !== undefined ? undefined : grid.row, gap, ...inset }}
    >
      {leading}
      <View className="flex-1 justify-center">
        {value === undefined ? (
          leavesFrom(
            labelRef,
            labelAway,
            <MotionSwap swapKey={tone} wraps>
              {title}
            </MotionSwap>,
          )
        ) : (
          <View className="flex-row flex-wrap items-baseline justify-between gap-x-2">
            {title}
            {animateValue ? (
              <MotionSwap swapKey={value} align="end" style={{ maxWidth: "100%" }}>
                {state}
              </MotionSwap>
            ) : (
              state
            )}
          </View>
        )}
        {animateLine ? <MotionSlot swapKey={line ?? undefined}>{detail}</MotionSlot> : detail}
      </View>
      {trailing}
    </View>
  );
}
