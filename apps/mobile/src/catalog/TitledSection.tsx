import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { ICON } from "@wave/core";
import type { ComponentRef, ReactNode, Ref } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { TextButton } from "@/components/TextButton";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { CatalogLine } from "./CatalogLine";
import { CELL } from "./grid";

function SectionNote({ note }: { note: string }) {
  return (
    <Text variant="footnote" tone="secondary" numberOfLines={1}>
      {note}
    </Text>
  );
}

/** A section of a scrolling screen (Home, Stats, a playlist): its Title 3 title (or, with `label`, its catalog line), an optional action, then its content. */
export function TitledSection({
  title,
  titleLines,
  action,
  open,
  titleSwap,
  titlePlace,
  titleAway = false,
  note,
  control,
  selecting = false,
  status,
  first = false,
  top,
  label = false,
  children,
}: {
  title: string;
  /** Keep enough room for changing dates while inspecting a chart. */
  titleLines?: number;
  action?: { label: string; onPress: () => void };
  /**
   * The whole page the section is part of: its title line is one button with a chevron at its
   * end, and screen readers hear [hint] ("Opens Habits").
   */
  open?: { readonly hint: string; readonly onPress: () => void } | undefined;
  /**
   * An [open] section's title fades to its next one as this changes. Titles that follow a finger
   * keep it the same, and change plainly.
   */
  titleSwap?: string | undefined;
  /** Where a copy of an [open] section's title leaves from as its page opens. */
  titlePlace?: Ref<ComponentRef<typeof View>> | undefined;
  /** Whether that copy is away, so the title leaves its place to it. */
  titleAway?: boolean;
  /** A quiet line after the title that qualifies it, such as the period it covers. */
  note?: string;
  /** A control of its own in the action's place (Discover's settings icon), when it has no action. */
  control?: ReactNode;
  /** Home hides section controls while its items are being selected. */
  selecting?: boolean;
  /**
   * A quiet line after the title for what the section is doing ("Updating…"
   * while mixes rebuild), read out as it changes; absent for none.
   */
  status?: string | undefined;
  /** The first section sits closer to the large title. */
  first?: boolean;
  /** Space above the section in place of the usual (the Library's compact shelf's). */
  top?: number | undefined;
  /**
   * A label (the catalog line, 8dp over its group) instead of a title, for a section on a
   * screen the owner opens to find a row: a playlist's Recommended songs (#1956).
   */
  label?: boolean;
  children: ReactNode;
}) {
  const { fontScale } = useWindowDimensions();
  const secondary = useThemeColor("secondary");
  const actionLineHeight = (label ? CELL * 2 : 26) * Math.max(1, fontScale);
  const shownAction = selecting ? undefined : action;
  const shownControl = selecting || action !== undefined ? undefined : control;
  const above = top ?? (first ? CELL : CELL * 5);
  const gap = label ? CELL : CELL * 1.5;
  if (open !== undefined) {
    // The button fills a target's height out of the room around the title, which stays in place.
    const reach = Math.min(gap, Math.max(0, (CELL * 6 - actionLineHeight) / 2));
    const line = (
      <MotionSwap swapKey={titleSwap} style={{ flexShrink: 1 }}>
        <Text
          variant="title3"
          weight={500}
          numberOfLines={titleLines ? undefined : 1}
          className="shrink"
        >
          {title}
        </Text>
      </MotionSwap>
    );
    return (
      <View style={{ marginTop: above - reach, gap: gap - reach }}>
        <Press
          accessibilityRole="button"
          accessibilityLabel={note === undefined ? title : `${title}, ${note}`}
          accessibilityHint={open.hint}
          onPress={open.onPress}
          haptic="selection"
          depth={0.015}
        >
          <View
            className="flex-row items-center"
            style={{ minHeight: actionLineHeight * (titleLines ?? 1) + 2 * reach, gap: CELL }}
          >
            {/* A period too long to stand beside the title at large text goes under it. */}
            <View className="flex-1 flex-row flex-wrap items-baseline" style={{ columnGap: CELL }}>
              {titlePlace === undefined ? (
                line
              ) : (
                <View
                  ref={titlePlace}
                  collapsable={false}
                  className="shrink"
                  style={{ opacity: titleAway ? 0 : 1 }}
                >
                  {line}
                </View>
              )}
              {note !== undefined && <SectionNote note={note} />}
            </View>
            <IconChevronRight
              size={ICON.menu.size}
              color={secondary}
              strokeWidth={ICON.menu.stroke}
            />
          </View>
        </Press>
        {children}
      </View>
    );
  }
  return (
    <View style={{ marginTop: above, gap }}>
      {/* A button beside the title centres on its line, so a ▷ taller than the line doesn't rise above it. */}
      <View className="flex-row items-center justify-between" style={{ minHeight: CELL * 2 }}>
        <View className="flex-1 flex-row items-end" style={{ gap: CELL }}>
          {label ? (
            <CatalogLine header className="shrink">
              {title}
            </CatalogLine>
          ) : (
            <Text
              variant="title3"
              weight={500}
              numberOfLines={1}
              accessibilityRole="header"
              className="shrink"
            >
              {title}
            </Text>
          )}
          {note !== undefined && <SectionNote note={note} />}
          <MotionSwap swapKey={status}>
            {status !== undefined && (
              <Text
                variant="footnote"
                tone="secondary"
                numberOfLines={1}
                accessibilityLiveRegion="polite"
              >
                {status}
              </Text>
            )}
          </MotionSwap>
        </View>
        <MotionSwap
          swapKey={shownAction ? "action" : shownControl == null ? undefined : "control"}
          align="end"
        >
          {shownAction !== undefined ? (
            <TextButton
              label={shownAction.label}
              tone="secondary"
              onPress={shownAction.onPress}
              hitSlop={{ top: CELL * 2, bottom: CELL * 2 }}
              labelProps={{ style: { lineHeight: actionLineHeight } }}
              style={{ minHeight: actionLineHeight, height: actionLineHeight, minWidth: CELL * 6 }}
            />
          ) : (
            shownControl
          )}
        </MotionSwap>
      </View>
      {children}
    </View>
  );
}
