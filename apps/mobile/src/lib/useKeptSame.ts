import { keepSame } from "@wave/core";
import { useMemo, useState } from "react";

/**
 * [value], short plain data, made of the objects this component last had wherever they read the
 * same (Core's `keepSame`): equal data from another source, such as Home's first read after its
 * cold-start snapshot, draws nothing again (#2705).
 */
export const useKeptSame = <V>(value: V): V => {
  const [kept, setKept] = useState(() => value);
  const next = useMemo(() => keepSame(kept, value), [kept, value]);
  if (next !== kept) setKept(() => next);
  return next;
};
