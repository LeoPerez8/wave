import { ICON, type LibrarySectionSlug } from "@wave/core";
import Svg, { Path } from "react-native-svg";

import { libraryIconPaths } from "@/library/libraryEntryIcon";

/** The six thin category marks from the approved Library design. */
export function LibraryEntryIcon({
  section,
  color,
}: {
  section: LibrarySectionSlug;
  color: string;
}) {
  const { size, stroke } = ICON.libraryEntry;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={libraryIconPaths[section]}
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
