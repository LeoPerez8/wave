import { StoragePreview } from "@/library/StoragePreview";
import { EntryRow } from "@/catalog/EntryRow";
import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";

export default function LibraryScreen() {
  const { entries } = useLibraryEntries();
  if (process.env.EXPO_OS === "web" && process.env.EXPO_PUBLIC_STORAGE_PREVIEW)
    return <StoragePreview />;
  return (
    <LibraryShell>
      {entries.map(({ id, ...props }) => (
        <EntryRow key={id} {...props} />
      ))}
    </LibraryShell>
  );
}
