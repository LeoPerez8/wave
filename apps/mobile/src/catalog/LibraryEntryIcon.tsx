import type { LibrarySectionSlug } from "@wave/core";
import Svg, { Path } from "react-native-svg";

import { libraryIconPaths } from "@/library/libraryEntryIcon";

/** The six thin category marks from the approved Library design. */
export function LibraryEntryIcon({
  section,
  size = 22,
  color,
}: {
  section: LibrarySectionSlug;
  size?: number;
  color: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={libraryIconPaths[section]}
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
