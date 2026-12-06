import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { RefreshControl, type RefreshControlProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { appLog } from "@/log/appLog";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  homePullable,
  offerHomeRefresh,
  pullHome,
  subscribeHomePullable,
  type HomeRefresh,
} from "./homePull";

type Props = Omit<RefreshControlProps, "refreshing" | "onRefresh" | "enabled">;

/** Pulls Home and logs what each row did, so a pull that changed nothing can be told apart. */
const pullAndLog = (): void => {
  const outcomes = pullHome();
  appLog(
    "info",
    "WaveHome",
    `Home pulled: ${
      outcomes
        .map(
          ({ id, outcome, copies, error }) =>
            `${id} ${outcome}${copies === 1 ? "" : ` (${copies} copies)`}${error === undefined ? "" : `: ${error}`}`,
        )
        .join(", ") || "no row offered"
    }`,
  );
};

/**
 * Home's pull to refresh, Android's own spinner as in the Library and
 * Settings. A pull refreshes every row Home shows that can get new picks
 * (`pullHome`); the spinner goes as the finger lifts, each row showing its
 * own "Updating…". Off while no row offers a refresh (YouTube Music off, or
 * tiles selected). Pass it as the scroll view's `refreshControl`.
 */
export function HomeRefreshControl(props: Props) {
  const insets = useSafeAreaInsets();
  const accent = useThemeColor("accent");
  const surface = useThemeColor("surface");
  const pullable = useSyncExternalStore(subscribeHomePullable, homePullable);
  return (
    <RefreshControl
      {...props}
      enabled={pullable}
      // Never held: RefreshControl puts the native spinner back to this as soon as it fires.
      refreshing={false}
      onRefresh={pullAndLog}
      colors={[accent]}
      tintColor={accent}
      progressBackgroundColor={surface}
      progressViewOffset={insets.top}
    />
  );
}

/**
 * Offers a Home row's refresh to Home's pull while the row is drawn with
 * [refresh] (undefined: nothing to offer, as while selecting). The offer
 * reads the row's latest refresh, so drawing the row again doesn't touch it.
 */
export function useHomeRefresh(id: string, refresh: HomeRefresh | undefined) {
  const latest = useRef(refresh);
  useLayoutEffect(() => {
    latest.current = refresh;
  });
  const offering = refresh !== undefined;
  useEffect(() => {
    if (!offering) return;
    return offerHomeRefresh(id, {
      run: () => latest.current?.run(),
      get busy() {
        return latest.current?.busy ?? true;
      },
      get follows() {
        return latest.current?.follows;
      },
    });
  }, [id, offering]);
}
