/**
 * The rules of Wave's one segmented control (`SegmentedControl.tsx`), kept free
 * of React Native so they're tested: what TalkBack hears, which press selects,
 * and how a segment looks.
 */

import type { ThemeColor } from "../theme/useThemeColor.ts";
import type { TextTone } from "./textVariants.ts";

/** Radio buttons choose a view (Library | Online, a source); tabs choose a page (Stats' periods). */
export type SegmentRole = "radio" | "tab";

export function segmentAccessibility(
  role: SegmentRole,
  on: boolean,
): {
  group: "radiogroup" | "tablist";
  segment: SegmentRole;
  state: { checked?: boolean; selected: boolean };
} {
  return role === "radio"
    ? { group: "radiogroup", segment: "radio", state: { checked: on, selected: on } }
    : { group: "tablist", segment: "tab", state: { selected: on } };
}

/** Whether a press on [pressed] selects it: the selected one only where the control repeats. */
export function segmentSelects({
  pressed,
  selected,
  repeat = false,
}: {
  pressed: string;
  selected: string | null;
  repeat?: boolean;
}): boolean {
  return pressed !== selected || repeat;
}

/** The neutral switch uses a translucent foreground pill under the foreground label. */
export function segmentLook(
  on: boolean,
  neutral?: "screen" | "card",
): {
  pill: 0 | 0.1 | 0.2 | 1;
  ink: ThemeColor;
  tone: TextTone;
} {
  if (neutral && on)
    return { pill: neutral === "screen" ? 0.1 : 0.2, ink: "foreground", tone: "foreground" };
  return on
    ? { pill: 1, ink: "on-accent", tone: "onAccent" }
    : { pill: 0, ink: "secondary", tone: "secondary" };
}
