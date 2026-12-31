import { restingRect, type OverlayRect } from "@wave/core";

/** A laid-out native view (a `View`'s ref). */
export interface Measurable {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

/** Where a view sits in the app window, in dp; undefined when it isn't laid out (or has no size). */
export const measureRect = (
  node: Measurable | null | undefined,
): Promise<OverlayRect | undefined> =>
  node == null || typeof node.measureInWindow !== "function"
    ? Promise.resolve(undefined)
    : new Promise((resolve) =>
        node.measureInWindow((x, y, width, height) =>
          resolve(
            width > 0 && height > 0
              ? { left: x, top: y, right: x + width, bottom: y + height }
              : undefined,
          ),
        ),
      );

/**
 * Where a view sits in the app window now, in dp, read in this call: Fabric answers
 * `measureInWindow` from the shadow tree before it returns, so nothing waits on a native round
 * trip (#1651). Undefined when it isn't laid out, has no size, or would only answer later.
 */
export const measureRectNow = (node: Measurable | null | undefined): OverlayRect | undefined => {
  if (node == null || typeof node.measureInWindow !== "function") return undefined;
  let rect: OverlayRect | undefined;
  let answered = false;
  node.measureInWindow((x, y, width, height) => {
    if (answered) return;
    answered = true;
    rect =
      width > 0 && height > 0
        ? { left: x, top: y, right: x + width, bottom: y + height }
        : undefined;
  });
  // A late answer is dropped: its place may no longer be the row's.
  answered = true;
  return rect;
};

/**
 * For a `FlightEnd`'s `place`: where an end is while its top shows. A page scrolled past its head
 * has it above the window, and what flies home then leaves from where it landed.
 */
export const headInSight = (view: Measurable | null): OverlayRect | undefined => {
  const rect = measureRectNow(view);
  return rect !== undefined && rect.top >= 0 ? rect : undefined;
};

/** Whether any of [rect] shows in a window [width] by [height]; one not measured counts as shown. */
export const inWindow = (rect: OverlayRect | undefined, width: number, height: number): boolean =>
  rect === undefined ||
  (rect.bottom > 0 && rect.top < height && rect.right > 0 && rect.left < width);

/** A view a `Press` highlights in its place, with the highlight's corner radius. */
interface PressHighlight {
  readonly view: Measurable | null | undefined;
  /** Corner radius of the highlight and the veil's hole around it, in dp. */
  readonly radius: number;
}

/** Where a pressed element's card anchors and its highlight sits, and the highlight's corners. */
export interface PressedPlace {
  readonly rect: OverlayRect | undefined;
  /** Undefined for the usual corners, square like the row. */
  readonly radius: number | undefined;
}

/**
 * Where a press's card anchors and its highlight sits: [highlight]'s view
 * with its radius when given (the Library | Online toggle's whole pill for
 * either segment), else [press] itself at rest, grown back from the [scale]
 * its press feedback shrank it to, with the row's corners. Read in this call
 * (`measureRectNow`), so a long press runs its menu's handler at once (#1651).
 */
export const measurePressed = (
  press: Measurable | null | undefined,
  { scale, highlight }: { scale: number; highlight?: PressHighlight | undefined },
): PressedPlace => {
  if (highlight !== undefined) {
    return { rect: measureRectNow(highlight.view), radius: highlight.radius };
  }
  const rect = measureRectNow(press);
  return { rect: rect && restingRect(rect, scale), radius: undefined };
};
