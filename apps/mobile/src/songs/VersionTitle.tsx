import { keptVersionNote, versionTitleFit } from "@wave/core";
import { useMemo, type ReactNode } from "react";
import { View, type TextStyle } from "react-native";

import { CELL } from "@/catalog/grid";
import { BODY_SIZE } from "@/components/textVariants";

/**
 * What gives way first: beside `LAST`, it takes all the cut until it is at its floor. Steep enough
 * that `LAST` loses less than rounding does, so it draws no ellipsis meanwhile.
 */
const FIRST = 20000;
const LAST: TextStyle = { flexShrink: 1 };
/** A long note, cut before the name but down to about " (Li…" at most while the name has room. */
const LONG_NOTE: TextStyle = { flexShrink: FIRST, minWidth: CELL * 5 };

/**
 * A song row's one-line title that always shows its name, and its version note as far as it can
 * (#2392, #2741): "Oceano no Fim da… (Ao Vivo)", "Comfortably Awake (Live In…". Core's
 * `versionTitleFit` says which of the two is cut first; layout does the rest in its one pass.
 * [line] draws one line of the title in the row's type with the layout [style]; a title with no
 * kept note is that one line as before, and two lines side by side that fit read as one. The
 * row's label reads the whole title.
 */
export function VersionTitle({
  title,
  fontScale,
  line,
}: {
  title: string;
  fontScale: number;
  line: (text: string, style?: TextStyle) => ReactNode;
}) {
  // Split once per title: rows recycle on the scroll path, and the split is pure.
  const split = useMemo(() => {
    const kept = keptVersionNote(title);
    return kept && { ...kept, ...versionTitleFit(kept) };
  }, [title]);
  if (split === null) return line(title);
  return (
    <View className="flex-row">
      {line(
        split.head,
        split.noteYields
          ? LAST
          : { flexShrink: FIRST, minWidth: split.nameFloor * BODY_SIZE * fontScale },
      )}
      {line(split.keptNote, split.noteYields ? LONG_NOTE : LAST)}
    </View>
  );
}
