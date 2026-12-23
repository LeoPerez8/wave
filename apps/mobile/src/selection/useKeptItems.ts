import { isSelected } from "@wave/core";
import { useCallback, useLayoutEffect, useState } from "react";

import { currentSelection } from "./selection";

/**
 * The `lookup` of a list that narrows while selecting (`useListSelection`): the checked items
 * that left [items], as the list last showed them. They are noted as they leave, and only while
 * something is checked, so opening the list computes no key.
 */
export function useKeptItems<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): (key: string) => T | undefined {
  const [kept] = useState(() => new Map<string, T>());
  useLayoutEffect(
    () => () => {
      const selection = currentSelection();
      if (selection.keys.size === 0) return;
      for (const item of items) {
        const key = keyOf(item);
        if (isSelected(selection, key)) kept.set(key, item);
      }
    },
    [items, keyOf, kept],
  );
  return useCallback((key: string) => kept.get(key), [kept]);
}
