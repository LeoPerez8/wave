import { EntryRow } from "@/catalog/EntryRow";
import { libraryEntryIcon } from "@/library/libraryEntryIcon";
import { MotionRow } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";

export default function LibraryScreen() {
  const { entries } = useLibraryEntries();
  return (
    <LibraryShell>
      <MotionSlot>
        {entries.map(({ id, ...props }) => (
          <MotionRow key={id}>
            <EntryRow {...props} icon={libraryEntryIcon(id)} />
          </MotionRow>
        ))}
      </MotionSlot>
    </LibraryShell>
  );
}
