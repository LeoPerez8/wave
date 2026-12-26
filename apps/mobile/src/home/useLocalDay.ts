import { localDay } from "@wave/core";
import { useEffect, useState } from "react";

import { onLocalDay } from "@/lib/localDay";

/**
 * The local calendar day (Core's `localDay`) and a time in it, changing while the
 * caller stays mounted (`onLocalDay`). Home's 14-day lists put the day in their
 * query key, so they are read again when it changes and at no other time.
 */
export const useLocalDay = (): { readonly day: string; readonly time: number } => {
  const [time, setTime] = useState(() => Date.now());

  useEffect(() => onLocalDay(time, setTime), [time]);

  return { day: localDay(time), time };
};

/**
 * [value], or the last one that wasn't undefined while it is: a list read
 * again under a new day's key stays on screen until that read ends.
 */
export const useLastDefined = <A>(value: A | undefined): A | undefined => {
  const [last, setLast] = useState(value);
  if (value !== undefined && value !== last) setLast(value);
  return value ?? last;
};
