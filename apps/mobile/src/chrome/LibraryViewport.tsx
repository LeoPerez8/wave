import { formatNumber, type AppLanguage, type LibraryEntryId } from "@wave/core";
import { requireNativeView } from "expo";
import { useLayoutEffect, useRef, useState } from "react";
import { processColor, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { grid } from "@/catalog/grid";
import { useThemeColor } from "@/theme/useThemeColor";
import { libraryEntryIcon, libraryIconPaths } from "@/library/libraryEntryIcon";

type Entry = {
  id: LibraryEntryId;
  label: string;
  count?: number | undefined;
  changed?: string | undefined;
  onPress: () => void;
};
type Action = { revision: number; requestId: number; id: string };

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
  const rows = entries.map(({ id, label, count, changed }) => {
    const detail = count === undefined ? "" : formatNumber(language, count);
    return {
      id,
      iconPath: libraryIconPaths[libraryEntryIcon(id)],
      label,
      detail,
      changed: changed !== undefined,
      description: [label, detail, changed].filter(Boolean).join(", "),
    };
  });
  const content = {
    rows,
    row: grid.libraryEntry,
    ink: processColor(ink),
    secondary: processColor(secondary),
    accent: processColor(accent),
    divider: processColor(divider),
  };
  const snapshot = JSON.stringify(content);
  const [height, setHeight] = useState(grid.libraryEntry * rows.length);
  const currentEntries = useRef(entries);
  const currentSnapshot = useRef(snapshot);
  const currentRevision = useRef(1);
  const lastRequest = useRef(0);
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
        if (
          currentSnapshot.current !== snapshot ||
          event.revision !== currentRevision.current ||
          event.requestId <= lastRequest.current
        )
          return;
        lastRequest.current = event.requestId;
        currentEntries.current.find(({ id }) => id === event.id)?.onPress();
      }}
    />
  );
}
