/**
 * Long-press handlers that only open a menu (a card next to the row), so `Press` may run them
 * early, while the finger rests, with the card prepared hidden until the delay (#1611, #1645).
 * A handler that does anything else at the delay (starts a selection, reads the network) is
 * never marked: it would run on a tap that rests a moment.
 */
const marked = new WeakSet<() => void>();

/**
 * Marks [handler] as a long press that only opens a menu and gives it back. The mark is on the
 * function itself, so pass a function of the row's own, never a shared one.
 */
export const menuLongPress = <T extends () => void>(handler: T): T => {
  marked.add(handler);
  return handler;
};

/** Whether [handler] was marked by `menuLongPress`. */
export const opensOnlyMenu = (handler: unknown): boolean =>
  typeof handler === "function" && marked.has(handler as () => void);
