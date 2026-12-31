import type { ExternalStore } from "@wave/client/externalStore";
import { useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import Animated from "react-native-reanimated";

type ViewProps = ComponentProps<typeof Animated.View>;

/** The order a list's rows are drawn in, as their touches follow it (`useOrderFade`). */
export interface OrderInSight {
  /** The reorder that brought them; 0 for rows that were simply there. */
  readonly order: number;
  /** The last one whose rows can be seen. */
  readonly seen: Pick<ExternalStore<number>, "get" | "subscribe">;
}

/**
 * A cell's row in a list that reorders. What the cell shows mounts anew only in another order
 * ([turned]) or as a song that has just come in ([comes]) takes it, and so plays [entering]; any
 * other song takes the row as it is, and an entrance over leaves it alone. The view around it stays
 * and leaves by [exiting], so a cell never shows two songs.
 *
 * Until its order can be seen the row takes no touch: it stands over the old one, still in sight,
 * and a tap on that one would act on this one's song (#3358). A finger on the old row does nothing
 * from then on either, since that row is gone.
 *
 * It is also at no opacity by its own style until then, which React then takes to full. Android loses
 * the frames of an entrance whose view it hasn't mounted yet, the last one too, and a row that only
 * [entering] brought in could stay out of sight for good.
 */
export function OrderRow({
  inSight,
  song,
  turned,
  comes,
  entering,
  exiting,
  style,
  children,
}: {
  /** Left out, the row always takes touches. */
  inSight: OrderInSight | undefined;
  /** Which song the cell shows. */
  song: string;
  turned: boolean;
  comes: boolean;
  entering: ViewProps["entering"];
  exiting: ViewProps["exiting"];
  style?: ViewProps["style"];
  children: ReactNode;
}) {
  const [shown, setShown] = useState({
    song,
    turned,
    mount: 0,
    order: orderOf(inSight, entering),
  });
  let { mount, order } = shown;
  if (shown.song !== song || shown.turned !== turned) {
    if (shown.turned !== turned || comes) {
      mount++;
      order = orderOf(inSight, entering);
    }
    setShown({ song, turned, mount, order });
  }
  const unseen = useSyncExternalStore(
    inSight?.seen.subscribe ?? never,
    () => inSight !== undefined && order > inSight.seen.get(),
  );
  return (
    <Animated.View style={style} exiting={exiting} pointerEvents={unseen ? "none" : "auto"}>
      <Animated.View key={mount} entering={entering} style={unseen ? styles.unseen : styles.seen}>
        {children}
      </Animated.View>
    </Animated.View>
  );
}

/** Which order a row mounts with; 0 for one that is simply there. */
const orderOf = (inSight: OrderInSight | undefined, entering: ViewProps["entering"]) =>
  entering === undefined ? 0 : (inSight?.order ?? 0);
const never = () => () => {};
const styles = { unseen: { opacity: 0 }, seen: { opacity: 1 } };
