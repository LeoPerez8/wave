import { drawnTextSize, keptVersionNote, versionTitleFit } from "@wave/core";
import { use, useMemo, type ReactNode } from "react";
import { View, type TextStyle } from "react-native";

import { SUBHEADLINE_SIZE } from "@/components/textVariants";
import { drawnTextSizes } from "@/native/drawnTextSizes";

import { RowInsetContext } from "./rowInset";

/**
 * What gives way first: beside `LAST`, it takes all the cut until it is at its floor. Steep enough
 * that `LAST` loses less than rounding does, so it draws no ellipsis meanwhile.
 */
const FIRST = 20000;
const LAST: TextStyle = { flexShrink: 1 };

/**
 * A song row's one-line title that always shows its name, and its version note as far as it can
 * (#2392, #2741): "Oceano no Fim da… (Ao Vivo)", "Comfortably Awake (Live In…". Core's
 * `versionTitleFit` says which of the two is cut first; layout does the rest in its one pass.
 * [room] is the title's width in a row that ends at the page's margin, judged from the window; its
 * list says how far short of it the row ends (`RowInsetContext`). Where a note couldn't show even
 * its first letters (" (Liv…"), it is left out and the name takes the line.
 * [line] draws one line of the title in the row's type with the layout [style]; a title with no
 * kept note is that one line as before, and two lines side by side that fit read as one. The
 * row's label reads the whole title.
 */
export function VersionTitle({
  title,
  fontScale,
  room,
  line,
}: {
  title: string;
  fontScale: number;
  room: number;
  line: (text: string, style?: TextStyle) => ReactNode;
}) {
  // Split once per title: rows recycle on the scroll path, and the split is pure.
  const split = useMemo(() => {
    const kept = keptVersionNote(title);
    return kept && { ...kept, ...versionTitleFit(kept) };
  }, [title]);
  if (split === null) return line(title);
  // As the phone draws it: a floor from the font scale alone holds a short name wide of its note.
  const em = drawnTextSize(drawnTextSizes(fontScale), SUBHEADLINE_SIZE);
  if ((split.nameFloor + split.noteFloor) * em > room - use(RowInsetContext))
    return line(`${split.head}…`);
  return (
    <View className="flex-row">
      {line(
        split.head,
        split.noteYields ? LAST : { flexShrink: FIRST, minWidth: split.nameFloor * em },
      )}
      {line(
        split.keptNote,
        split.noteYields ? { flexShrink: FIRST, minWidth: split.noteFloor * em } : LAST,
      )}
    </View>
  );
}
