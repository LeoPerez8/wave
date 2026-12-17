import { keptVersionNote } from "@wave/core";
import { useMemo, type ReactNode } from "react";
import { View, type TextStyle } from "react-native";

/** The head alone gives way, ellipsising at its end. */
const HEAD: TextStyle = { flexShrink: 1 };
/**
 * The note never shrinks while the head has room to give. Its cap is the whole line, so it can't
 * bite while the title fits; only a note wider than the line (a long one at a large font)
 * ellipsises at its own end instead of clipping.
 */
const NOTE: TextStyle = { flexShrink: 0, maxWidth: "100%" };

/**
 * A song row's one-line title that keeps its version note in sight (#2392, Core's
 * `keptVersionNote`): "Oceano (Ao Vivo no Rio… – Acústico)". [line] draws one line of the title in
 * the row's type with the layout [style]; a title with no kept note is that one line as before,
 * and two lines side by side that fit read as one. The row's label reads the whole title.
 */
export function VersionTitle({
  title,
  line,
}: {
  title: string;
  line: (text: string, style?: TextStyle) => ReactNode;
}) {
  // Split once per title: rows recycle on the scroll path, and the split is pure.
  const kept = useMemo(() => keptVersionNote(title), [title]);
  if (kept === null) return line(title);
  return (
    <View className="flex-row">
      {line(kept.head, HEAD)}
      {line(kept.keptNote, NOTE)}
    </View>
  );
}
