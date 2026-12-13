import { useSyncExternalStore } from "react";

import { releaseAnswers } from "./releaseAnswers";
import { onTypedReleaseDatesChanged, typedReleaseDates } from "./typedReleaseDates";

const skip = () => () => {};
const hidden = () => undefined;

/** Sorting and row decoration only need date changes while showing release years. */
export function usePlaylistDates(enabled: boolean) {
  const dates = useSyncExternalStore(
    enabled ? releaseAnswers.subscribe : skip,
    enabled ? releaseAnswers.get : hidden,
  );
  const typed = useSyncExternalStore(
    enabled ? onTypedReleaseDatesChanged : skip,
    enabled ? typedReleaseDates.get : hidden,
  );
  return { dates, typed };
}
