import { listActionsForms } from "@wave/core";
import { useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";

import { CELL, widthOf } from "@/catalog/grid";
import type { LineToggle } from "@/catalog/PlayShuffle";
import { OnlineToggle, OnlineToggleFaces } from "@/ytmusic/OnlineToggle";

import { searchToggleLine } from "./searchToggleLine";

/** The least the search field keeps beside a labelled toggle; below it, the toggle shows icons. */
const FIELD_MIN = CELL * 30;
const GAP = CELL * 2;

interface Widths {
  readonly line: number | undefined;
  readonly labelled: number | undefined;
  readonly icons: number | undefined;
}

const NOTHING_MEASURED: Widths = { line: undefined, labelled: undefined, icons: undefined };

/**
 * The search field's row: the field, then, while YT Music is on, the Library
 * | Online toggle. It sits at the field's end when the field keeps room enough
 * beside its labels (Core's `listActionsForms`), and otherwise on its own line
 * under the field, spanning it (`searchToggleLine`); it's measured ahead,
 * unseen, so it lands in its place at once.
 */
export function SearchFieldRow({ field, toggle }: { field: ReactNode; toggle: LineToggle | null }) {
  const [widths, setWidths] = useState<Widths>(NOTHING_MEASURED);
  const measured = (key: keyof Widths) => (width: number) =>
    setWidths((current) => (current[key] === width ? current : { ...current, [key]: width }));
  const form = listActionsForms(
    {
      line: widths.line,
      gap: GAP,
      before: [FIELD_MIN],
      last: {},
      toggle: { labelled: widths.labelled, icons: widths.icons },
    },
    null,
  ).toggle;
  const place = toggle === null ? null : searchToggleLine(form);
  const shown = toggle !== null && place !== null && (
    <OnlineToggle
      selected={toggle.selected}
      onPick={toggle.onPick}
      onLongPress={toggle.onLongPress}
      form="labelled"
      fill={place === "below"}
    />
  );
  return (
    <View onLayout={(event: LayoutChangeEvent) => measured("line")(widthOf(event))}>
      <View className="flex-row items-center" style={{ columnGap: GAP }}>
        <View className="flex-1">{field}</View>
        {place === "beside" && shown}
      </View>
      {place === "below" && <View style={{ marginTop: GAP }}>{shown}</View>}
      {toggle !== null && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute top-0 left-0 items-start opacity-0"
        >
          <OnlineToggleFaces onLabelled={measured("labelled")} onIcons={measured("icons")} />
        </View>
      )}
    </View>
  );
}
