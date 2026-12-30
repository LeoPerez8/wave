import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import {
  createContext,
  use,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { useFlightProgress } from "./FlightLayer";
import { partedRow } from "./partedRow";

interface Parted {
  readonly flight: string;
  readonly index: number;
}

type Style = ComponentProps<typeof Animated.View>["style"];

interface List {
  readonly parted: ExternalStore<Parted | undefined>;
  readonly above: Style;
  readonly below: Style;
}

const ListContext = createContext<List | null>(null);
const IndexContext = createContext(-1);

/**
 * Round a list whose rows step aside, above and below, as the one tapped flies to its page, and
 * close up again as it comes home. Its rows go in a `PartingRow` each. The list itself never
 * renders for it: the two moves are made once, here.
 */
export function PartingRows({ children }: { children: ReactNode }) {
  const [parted] = useState(() => makeExternalStore<Parted | undefined>(undefined));
  const flight = useSyncExternalStore(parted.subscribe, () => parted.get()?.flight ?? "");
  const progress = useFlightProgress(flight, 0);
  const above = useAnimatedStyle(() => partedRow(progress.get(), -1));
  const below = useAnimatedStyle(() => partedRow(progress.get(), 1));
  const list = useMemo(() => ({ parted, above, below }), [parted, above, below]);
  return <ListContext value={list}>{children}</ListContext>;
}

/** A row of `PartingRows`, at [index] of its list. */
export function PartingRow({
  index,
  style,
  children,
}: {
  index: number;
  style?: Style;
  children: ReactNode;
}) {
  const list = use(ListContext);
  if (list === null) throw new Error("PartingRow needs a PartingRows");
  const side = useSyncExternalStore(list.parted.subscribe, () => {
    const at = list.parted.get()?.index;
    return at === undefined || at === index ? undefined : index < at ? "above" : "below";
  });
  return (
    <IndexContext value={index}>
      <Animated.View style={[style, side && list[side]]}>{children}</Animated.View>
    </IndexContext>
  );
}

/** Makes way for the row it's called in, along [flight]. Does nothing outside `PartingRows`. */
export const usePartRows = (): ((flight: string) => void) => {
  const list = use(ListContext);
  const index = use(IndexContext);
  return (flight) => list?.parted.set({ flight, index });
};
