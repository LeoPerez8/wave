import type { OverlayRect } from "@wave/core";

/** The `Press` whose handler is running: which one, and where it sits in the window. */
export interface PressedElement {
  /** Tells this `Press` apart from every other, for as long as it is mounted. */
  readonly key: number;
  /** Where it sits at rest; undefined when it couldn't be measured. */
  readonly rect: OverlayRect | undefined;
  /** It sits on the floating chrome (the selection bar), so the chrome never hides it. */
  readonly onChrome: boolean;
  /**
   * Corner radius of its highlight, in dp: a pill's half height for the
   * Library | Online toggle. Undefined for the usual corners, square like the row.
   */
  readonly radius: number | undefined;
  /** A long-press menu's read may complete only while its originating gesture still permits it. */
  readonly menuAllowed?: (() => boolean) | undefined;
  /** Its long press is running its handler during the hold: a card it opens is prepared (#1611). */
  readonly hold?: PreparedHold | undefined;
  /**
   * Its handler's async work (`followUp`) is over, failed or not, and no card came of it (#2612).
   * A function of this one press, which tells it from another press of the same `Press`.
   */
  readonly nothingOpened?: (() => void) | undefined;
}

/**
 * A long press preparing its menu while the finger rests (#1611): the card it opens stays hidden
 * until the delay, which the UI thread counts from the finger down.
 */
export interface PreparedHold {
  /** The finger down, on the touch's clock (a touch event's `timestamp`, the frame clock's). */
  readonly touchAt: number;
  /** The long-press delay. */
  readonly delayMs: number;
  /** Whether a card opening now stays hidden: the delay hasn't elapsed on JS's side. */
  readonly hidden: () => boolean;
  /**
   * The UI thread showed the card's veil in the frame at [atMs], and the card too when [card];
   * called again when it shows the card in a later frame.
   */
  readonly shown: (atMs: number, card: boolean) => void;
}

/**
 * Where on screen the `Press` that is running its handler sits, so a card it
 * opens can float next to it, and highlight it, without every row passing its
 * position along. Set only while a long-press handler (or the press handler of
 * a `Press` with `opensMenu`) runs.
 */
let current: PressedElement | undefined;
/** Whether the running handler asked for the rect, i.e. opened a menu. */
let read = false;

/** The `Press` whose handler is running, if one is (and notes that it opened a card). */
export const pressedElement = (): PressedElement | undefined => {
  read = true;
  return current;
};

/** Which `Press`'s handler is running, for what opens no card itself. */
export const pressedKey = (): number | undefined => current?.key;

/** The window rect of the `Press` whose handler is running, if one is. */
export const pressedRect = (): OverlayRect | undefined => pressedElement()?.rect;

/** Capture before an async menu read; taps and canvas requests always remain allowed. */
export const pressedMenuAllowed = (): (() => boolean) =>
  pressedElement()?.menuAllowed ?? (() => true);

let readCardOrigin = (): OverlayRect | undefined => undefined;
/** Where the element whose press opened the top card sits, if a card is open. */
export const cardOriginRect = (): OverlayRect | undefined => readCardOrigin();
/** The overlay says how: what asks for it needn't load the cards. */
export const readCardOriginWith = (read: () => OverlayRect | undefined): void => {
  readCardOrigin = read;
};

/**
 * Runs a press handler with `rect` as the pressed rect (of the `Press` known as
 * `key`, on the floating chrome or not, its highlight's corners rounded by
 * `radius` when given). Returns whether the handler opened a menu next to it
 * (asked for it).
 */
export const runPressedAt = (
  rect: OverlayRect | undefined,
  handler: () => void,
  {
    key = 0,
    onChrome = false,
    radius,
    menuAllowed,
    hold,
    nothingOpened,
  }: {
    key?: number;
    onChrome?: boolean;
    radius?: number | undefined;
    menuAllowed?: () => boolean;
    hold?: PreparedHold | undefined;
    nothingOpened?: (() => void) | undefined;
  } = {},
): boolean => {
  current = {
    key,
    rect,
    onChrome,
    radius,
    ...(menuAllowed ? { menuAllowed } : {}),
    ...(hold ? { hold } : {}),
    ...(nothingOpened ? { nothingOpened } : {}),
  };
  read = false;
  try {
    handler();
    return read;
  } finally {
    current = undefined;
    read = false;
  }
};
