import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";
import { LibraryViewport } from "./LibraryViewport";

function SectionColumn() {
  return <LibraryViewport {...useLibraryEntries()} />;
}

export function LibrarySurface() {
  return (
    <LibraryShell>
      <SectionColumn />
    </LibraryShell>
  );
}
