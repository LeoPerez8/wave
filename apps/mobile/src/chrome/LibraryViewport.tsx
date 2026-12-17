import {
  acceptsNativeMenuCommand,
  formatNumber,
  nativeMenuPlan,
  type AppLanguage,
  type NativeMenuPlan,
  type OverlayRect,
} from "@wave/core";
import { requireNativeView } from "expo";
import { useLayoutEffect, useRef, useState } from "react";
import { processColor, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { grid } from "@/catalog/grid";
import type { LibrarySection } from "@/catalog/sections";
import { useCurrentPath } from "@/library/routes";
import { runPressedAt } from "@/motion/pressedRect";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { useThemeColor } from "@/theme/useThemeColor";

type Entry = {
  id: string;
  label: string;
  count?: number | undefined;
  changed?: string | undefined;
  /** The Library entry it opens: its hold opens the native menu under the perf switch. */
  section?: LibrarySection | undefined;
  onPress: () => void;
  onLongPress?: () => void;
};
type Action = OverlayRect & {
  revision: number;
  requestId: number;
  id: string;
  action: string;
  /** A native menu row's tap (`action` "menu"): Core's `NativeMenuCommand`. */
  menuAction?: string;
  item?: string;
  menuRevision?: number;
  gesture?: number;
};

const NO_PLANS: ReadonlyMap<string, NativeMenuPlan> = new Map();

/** The Activity-window native menu (#2251), only in perf builds with the switch on. */
const nativeMenus =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_MENUS === "1"
    ? (require("./libraryMenus") as typeof import("./libraryMenus"))
    : null;
/** The Favorites entry's menu state, followed only where the native menus are on. */
const useFavoritesMenu = nativeMenus?.useFavoritesMenuState ?? (() => undefined);
const Entries = requireNativeView<
  ViewProps & {
    snapshot: string;
    onAction: (event: NativeSyntheticEvent<Action>) => void;
    onContentHeight: (event: NativeSyntheticEvent<{ height: number }>) => void;
  }
>("WaveNative", "LibraryViewportView");

/** One bounded column inside the existing scrolling title, refresh control and shelf. */
export function LibraryViewport({
  language,
  entries,
}: {
  language: AppLanguage;
  entries: readonly Entry[];
}) {
  const [ink, secondary, accent, divider, surface, danger, scrim] = useThemeColor([
    "foreground",
    "secondary",
    "accent",
    "separator",
    "surface",
    "destructive",
    "scrim",
  ] as const);
  const delay = useLongPressDelayMs();
  const here = useCurrentPath();
  const favorites = useFavoritesMenu();
  // Each entry's whole menu, published with the column ahead of any hold.
  const [plans, setPlans] = useState<ReadonlyMap<string, NativeMenuPlan>>(NO_PLANS);
  const menus = new Map<string, { plan: NativeMenuPlan; run: (action: string) => void }>();
  const rows = entries.map(({ id, label, count, changed, section, onLongPress }) => {
    const detail = count === undefined ? "" : formatNumber(language, count);
    const menu =
      nativeMenus && section && onLongPress
        ? nativeMenus.librarySectionMenu(section, here, favorites)
        : null;
    const plan = menu
      ? nativeMenuPlan(plans.get(id), {
          item: "library:" + id,
          title: label,
          entries: menu.entries,
          language,
        })
      : undefined;
    if (menu && plan) menus.set(id, { plan, run: menu.run });
    return {
      id,
      label,
      detail,
      changed: changed !== undefined,
      hold: !!onLongPress,
      description: [label, detail, changed].filter(Boolean).join(", "),
      ...(plan ? { menu: plan } : {}),
    };
  });
  const content = {
    rows,
    row: grid.libraryEntry,
    delay,
    ink: processColor(ink),
    secondary: processColor(secondary),
    accent: processColor(accent),
    divider: processColor(divider),
    ...(nativeMenus
      ? { surface: processColor(surface), danger: processColor(danger), scrim: processColor(scrim) }
      : {}),
  };
  // The plans this column published last: an unchanged menu keeps its plan and revision.
  if (menus.size !== plans.size || [...menus].some(([id, { plan }]) => plans.get(id) !== plan))
    setPlans(new Map([...menus].map(([id, { plan }]) => [id, plan])));
  const snapshot = JSON.stringify(content);
  const [height, setHeight] = useState(grid.libraryEntry * rows.length);
  const currentEntries = useRef(entries);
  const currentSnapshot = useRef(snapshot);
  const currentRevision = useRef(1);
  const lastRequest = useRef(0);
  const lastMenu = useRef(0);
  // The menus the committed column drew, for a native menu row tapped after a re-render.
  const shownMenus = useRef(menus);
  useLayoutEffect(() => {
    shownMenus.current = menus;
  });
  useLayoutEffect(() => {
    currentEntries.current = entries;
  }, [entries]);
  useLayoutEffect(() => {
    if (currentSnapshot.current !== snapshot) currentRevision.current++;
    currentSnapshot.current = snapshot;
    return () => {
      if (currentSnapshot.current === snapshot) currentSnapshot.current = "";
    };
  }, [snapshot]);
  return (
    <Entries
      snapshot={snapshot}
      style={{ height }}
      onContentHeight={({ nativeEvent }) => setHeight(nativeEvent.height)}
      onAction={({ nativeEvent: event }) => {
        if (event.action === "menu") {
          // A native menu row: Core's plan for the entry decides, whatever the column's revision.
          const menu =
            currentSnapshot.current === "" ? undefined : shownMenus.current.get(event.id);
          const command = {
            item: event.item ?? "",
            revision: event.menuRevision ?? -1,
            action: event.menuAction ?? "",
            gesture: event.gesture ?? -1,
          };
          if (!menu || !acceptsNativeMenuCommand(menu.plan, lastMenu.current, command)) return;
          lastMenu.current = command.gesture;
          menu.run(command.action);
          return;
        }
        if (
          currentSnapshot.current !== snapshot ||
          event.revision !== currentRevision.current ||
          event.requestId <= lastRequest.current
        )
          return;
        lastRequest.current = event.requestId;
        const entry = currentEntries.current.find(({ id }) => id === event.id);
        if (!entry) return;
        if (event.action === "press") entry.onPress();
        if (event.action === "hold" && entry.onLongPress) {
          const { left, top, right, bottom } = event;
          runPressedAt({ left, top, right, bottom }, entry.onLongPress, {
            menuAllowed: () =>
              currentSnapshot.current === snapshot &&
              currentEntries.current.some(({ id }) => id === event.id),
          });
        }
      }}
    />
  );
}
