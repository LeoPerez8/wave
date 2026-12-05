/**
 * [read]'s first value that is neither null nor undefined, asked every 50 ms for up to 15 s;
 * after that, fails visibly with [who] (the canvas scenario or screen) instead of going on.
 */
export const waitForControl = async <T>(
  read: () => T | null | undefined,
  who: string,
): Promise<T> => {
  const until = performance.now() + 15000;
  while (performance.now() < until) {
    const value = read();
    if (value != null) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${who} could not find its rendered control`);
};
