import { EntryRow } from "@/catalog/EntryRow";
import { libraryEntryIcon } from "@/library/libraryEntryIcon";
import { MotionRow } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { PartingRow } from "@/motion/PartingRows";
import { LibraryShell, useLibraryEntries } from "@/library/LibraryShell";

export default function LibraryScreen() {
  const { entries } = useLibraryEntries();
  return (
    <LibraryShell>
      <MotionSlot>
        {entries.map(({ id, ...props }, index) => (
          <MotionRow key={id}>
            <PartingRow index={index}>
              <EntryRow {...props} icon={libraryEntryIcon(id)} />
            </PartingRow>
          </MotionRow>
        ))}
      </MotionSlot>
    </LibraryShell>
  );
}
