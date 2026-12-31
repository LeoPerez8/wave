import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type RefObject,
} from "react";
import type { View } from "react-native";

import { endLook, flights } from "./flight";
import { usePartRows } from "./PartingRows";

type Place = RefObject<ComponentRef<typeof View> | null>;

const unheard = (): (() => void) => () => {};

/**
 * What a row or card keeps of the flight its tap sent to the page of item [opens]
 * (`startPageFlight`). It listens to nothing until it's tapped, and a recycled one, showing
 * another item, neither hides nor calls home the first one's parts.
 */
export function useFlightSource(opens: number | string | undefined) {
  const partRows = usePartRows();
  const [flown, setFlown] = useState<{ readonly opens: number | string; readonly key: string }>();
  const showing = useRef(opens);
  useLayoutEffect(() => {
    showing.current = opens;
  }, [opens]);
  return {
    /** The flight this item left on. */
    key: flown !== undefined && flown.opens === opens ? flown.key : undefined,
    /** Where a part leaves from and comes back to. */
    from: (place: Place) => () => (showing.current === opens ? place.current : null),
    /** It left on [key], if anything flew: the rows around it step aside. */
    left: (key: string | undefined): void => {
      if (key === undefined || opens === undefined) return;
      setFlown({ opens, key });
      partRows(key);
    },
  };
}

/** Whether [part] of the row is away on flight [key], of `useFlightSource`. */
export const usePartAway = (key: string | undefined, part: string): boolean =>
  useSyncExternalStore(
    key === undefined ? unheard : flights.subscribe,
    () => key !== undefined && endLook(flights.get().get(key), part, "from") === "away",
  );
