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
  // Each entry's whole menu, published with the column ahead of any hold.
  const [plans, setPlans] = useState<ReadonlyMap<string, NativeMenuPlan>>(NO_PLANS);
  const menus = new Map<string, { plan: NativeMenuPlan; run: (action: string) => void }>();
  const rows = entries.map(({ id, label, count, changed, section, onLongPress }) => {
    const detail = count === undefined ? "" : formatNumber(language, count);
    const menu =
      nativeMenus && section && onLongPress ? nativeMenus.librarySectionMenu(section, here) : null;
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
  // The plans published last: an unchanged entry keeps its plan's revision.
  if (menus.size !== plans.size || [...menus].some(([id, { plan }]) => plans.get(id) !== plan))
    setPlans(new Map([...menus].map(([id, { plan }]) => [id, plan])));
  const content = {
    rows,
    delay,
    ink: processColor(ink),
    secondary: processColor(secondary),
    accent: processColor(accent),
    divider: processColor(divider),
    ...(nativeMenus
      ? { surface: processColor(surface), danger: processColor(danger), scrim: processColor(scrim) }
      : {}),
  };
  const data = JSON.stringify(content);
  const [published, publish] = useState({ data, revision: 1 });
  const revision = published.data === data ? published.revision : published.revision + 1;
  if (published.data !== data) publish({ data, revision });
  const [height, setHeight] = useState(grid.row * rows.length);
  const current = useRef(0);
  const last = useRef(0);
  const lastMenu = useRef(0);
  const shownMenus = useRef(menus);
  useLayoutEffect(() => {
    shownMenus.current = menus;
  });
  useLayoutEffect(() => {
    current.current = revision;
    return () => {
      current.current = 0;
    };
  }, [revision]);
  return (
    <Entries
      snapshot={JSON.stringify({ revision, ...content })}
      style={{ height }}
      onContentHeight={({ nativeEvent }) => setHeight(nativeEvent.height)}
      onAction={({ nativeEvent: event }) => {
        if (event.action === "menu") {
          // A native menu row: Core's plan for the entry decides, whatever the column's revision.
          const menu = current.current === 0 ? undefined : shownMenus.current.get(event.id);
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
          current.current !== revision ||
          event.revision !== revision ||
          event.requestId <= last.current
        )
          return;
        last.current = event.requestId;
        const entry = entries.find(({ id }) => id === event.id);
        if (!entry) return;
        if (event.action === "press") entry.onPress();
        if (event.action === "hold" && entry.onLongPress) {
          const { left, top, right, bottom } = event;
          runPressedAt({ left, top, right, bottom }, entry.onLongPress, {
            menuAllowed: () => current.current === revision,
          });
        }
      }}
    />
  );
}
