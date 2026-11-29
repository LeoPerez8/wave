/**
 * A press is two views since #1610: a native box that sinks and dims on touch down, around the
 * `Pressable` that holds the content. The press's one style is split between them: the box takes
 * where the press sits in its parent (position, insets, margins, size, flex), the content takes
 * what it looks like and how it lays out its children, and fills the box.
 */

type Style = Readonly<Record<string, unknown>>;

export interface PressStyles {
  readonly box: Style;
  readonly content: Style;
}

const BOX_KEYS: ReadonlySet<string> = new Set([
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "start",
  "end",
  "inset",
  "insetBlock",
  "insetBlockStart",
  "insetBlockEnd",
  "insetInline",
  "insetInlineStart",
  "insetInlineEnd",
  "margin",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "marginStart",
  "marginEnd",
  "marginHorizontal",
  "marginVertical",
  "marginBlock",
  "marginBlockStart",
  "marginBlockEnd",
  "marginInline",
  "marginInlineStart",
  "marginInlineEnd",
  "flex",
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "alignSelf",
  "width",
  "height",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "aspectRatio",
  "zIndex",
  "display",
]);

const FILL: Style = { flexGrow: 1 };
const UNSTYLED: PressStyles = { box: {}, content: FILL };

/** Splits a press's flattened style between its native box and its content. */
export const splitPressStyle = (style: Style | null | undefined): PressStyles => {
  if (style == null) return UNSTYLED;
  const box: Record<string, unknown> = {};
  const content: Record<string, unknown> = { flexGrow: 1 };
  for (const key in style) {
    const value = style[key];
    if (value === undefined) continue;
    if (BOX_KEYS.has(key)) box[key] = value;
    else content[key] = value;
  }
  return { box, content };
};
