import type { ComponentRef, ReactNode, RefObject } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

const AWAY = { opacity: 0 } as const;

/** Where a flight finds what a row holds: `useRowPage`'s refs. */
export type FlightPlaceRef = RefObject<ComponentRef<typeof View> | null>;

/**
 * [part] of a row, which a flight takes to the page the row opens, hidden while its copy is [away].
 * A row that opens no page has no [place], and mounts nothing for it.
 */
export const leavesFrom = (
  place: FlightPlaceRef | undefined,
  away: boolean,
  part: ReactNode,
  style?: StyleProp<ViewStyle>,
): ReactNode =>
  place === undefined ? (
    part
  ) : (
    <View ref={place} collapsable={false} style={[style, away && AWAY]}>
      {part}
    </View>
  );
