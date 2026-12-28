import type { LibrarySectionSlug } from "@wave/core";
import Svg, { Path } from "react-native-svg";

const paths: Readonly<Record<LibrarySectionSlug, string>> = {
  songs:
    "M9 18V5l11-2v13M9 9l11-2M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  playlists: "M3 6h12M3 11h12M3 16h7M18 17V9l4 1M18 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  albums: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  artists: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2q0-5 8-5t8 5v2",
  favorites: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  genres: "M4 10v4m4-9v14m4-16v18m4-14v10m4-7v4",
};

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
        d={paths[section]}
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
