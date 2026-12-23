import {
  editLibraryEntries,
  hiddenLibraryEntries,
  libraryEntryHolds,
  type LibraryEntriesEdit,
  type LibraryEntryId,
  type OverlayRect,
} from "@wave/core";
import { useCallback, useState } from "react";

import { ArrangementEditor } from "@/components/ArrangementEditor";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { openOverlay } from "@/overlay/overlay";

import { useLibraryCounts } from "./hooks";
import { libraryEntries } from "./libraryEntriesSetting";
import { libraryEntryLabel } from "./libraryEntryLabel";
import { useRecognizedSongs } from "./recognizedSongs";

/**
 * Edit Library: the entries the Library shows (drag a handle to reorder, a
 * button hides one), then the hidden ones (a button brings one back at the
 * bottom). A shown entry holding nothing says it appears once it does. The edits
 * stay in the card until Done hands them to [done].
 */
function LibraryEditorCard({ done }: { done: (shown: readonly LibraryEntryId[]) => void }) {
  const { strings } = useLocalisation();
  const counts = useLibraryCounts();
  const recognized = useRecognizedSongs()?.length ?? 0;
  const [shown, setShown] = useState(libraryEntries.get);
  const edit = useCallback(
    (change: LibraryEntriesEdit) => setShown((current) => editLibraryEntries(current, change)),
    [],
  );
  return (
    <ArrangementEditor
      shown={shown}
      hidden={hiddenLibraryEntries(shown)}
      title={(id) => libraryEntryLabel(id, strings)}
      detail={(id) =>
        shown.includes(id) && !libraryEntryHolds(id, { counts, recognized })
          ? strings.library.entryEmpty
          : null
      }
      place={strings.arrangement.library}
      hiddenHeading={strings.library.hiddenEntries}
      edit={edit}
      onDone={() => done(shown)}
    />
  );
}

/** Opens Edit Library at [anchor], the title's card's. Back or a tap outside changes nothing. */
export const openLibraryEditor = (anchor: OverlayRect | undefined): void => {
  openOverlay({
    label: currentLocalisation().strings.library.edit,
    anchor,
    render: (close) => (
      <LibraryEditorCard
        done={(shown) => {
          close();
          libraryEntries.set(shown);
        }}
      />
    ),
  });
};
