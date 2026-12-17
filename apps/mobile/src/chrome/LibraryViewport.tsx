import { formatNumber, type AppLanguage, type OverlayRect } from "@wave/core";
import { requireNativeView } from "expo";
import { useLayoutEffect, useRef, useState } from "react";
import { processColor, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { grid } from "@/catalog/grid";
import { runPressedAt } from "@/motion/pressedRect";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { useThemeColor } from "@/theme/useThemeColor";

type Entry = {
  id: string;
  label: string;
  count?: number | undefined;
  changed?: string | undefined;
  onPress: () => void;
  onLongPress?: () => void;
};
type Action = OverlayRect & {
  revision: number;
  requestId: number;
  id: string;
  action: string;
};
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
  const [ink, secondary, accent, divider] = useThemeColor([
    "foreground",
    "secondary",
    "accent",
    "separator",
  ] as const);
  const delay = useLongPressDelayMs();
  const rows = entries.map(({ id, label, count, changed, onLongPress }) => {
    const detail = count === undefined ? "" : formatNumber(language, count);
    return {
      id,
      label,
      detail,
      changed: changed !== undefined,
      hold: !!onLongPress,
      description: [label, detail, changed].filter(Boolean).join(", "),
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
  };
  const data = JSON.stringify(content);
  const [published, publish] = useState({ data, revision: 1 });
  const revision = published.data === data ? published.revision : published.revision + 1;
  if (published.data !== data) publish({ data, revision });
  const [height, setHeight] = useState(grid.libraryEntry * rows.length);
  const current = useRef(0);
  const last = useRef(0);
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
