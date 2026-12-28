import { EntryRow } from "@/catalog/EntryRow";
import { libraryEntryIcon } from "@/library/libraryEntryIcon";
import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";

export default function LibraryScreen() {
  const { entries } = useLibraryEntries();
  return (
    <LibraryShell>
      {entries.map(({ id, ...props }) => (
        <EntryRow key={id} {...props} icon={libraryEntryIcon(id)} />
      ))}
    </LibraryShell>
  );
}
