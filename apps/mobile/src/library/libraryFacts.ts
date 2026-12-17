import type { LibraryChange } from "@wave/core";
import { useEffect, useState } from "react";

import { onLibraryChange } from "@/library/libraryChanges";

/**
 * What [read] answers, read once and again whenever the Library announces a change of one of
 * [kinds] (one read per change, never one per hold). Undefined until read, or while not [active].
 * [read] and [kinds] are module constants: a new one starts the reads over.
 */
export const useLibraryFacts = <Facts>(
  read: () => Promise<Facts>,
  kinds: readonly LibraryChange["kind"][],
  active = true,
): Facts | undefined => {
  const [facts, setFacts] = useState<Facts>();
  useEffect(() => {
    if (!active) return;
    let live = true;
    const refresh = () =>
      void read().then(
        (next) => live && setFacts(next),
        () => {},
      );
    refresh();
    const stop = onLibraryChange(({ kind }) => {
      if (kinds.includes(kind)) refresh();
    });
    return () => {
      live = false;
      stop();
    };
  }, [active, read, kinds]);
  return active ? facts : undefined;
};
