import { useWindowDimensions } from "react-native";

import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";
import { LibraryViewport } from "./LibraryViewport";

function SectionColumn() {
  const { fontScale, scale } = useWindowDimensions();
  // Android sizes the native rows' texts once, as they are made: a new text or display size makes
  // them again.
  return <LibraryViewport key={`${fontScale}/${scale}`} {...useLibraryEntries()} />;
}

export function LibrarySurface() {
  return (
    <LibraryShell>
      <SectionColumn />
    </LibraryShell>
  );
}
