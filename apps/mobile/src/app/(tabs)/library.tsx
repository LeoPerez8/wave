import { EntryRow } from "@/catalog/EntryRow";
import { findSection } from "@/catalog/sections";
import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";

export default function LibraryScreen() {
  const { entries } = useLibraryEntries();
  return (
    <LibraryShell>
      {entries.map(({ id, ...props }) => {
        const section = findSection(id);
        return <EntryRow key={id} {...props} icon={section?.slug} />;
      })}
    </LibraryShell>
  );
}
