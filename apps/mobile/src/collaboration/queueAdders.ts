/**
 * Who added each Up Next song (docs/spec.md, Collaborative playlists; Core's `queueEntryAdder`): only while the queue
 * plays a collaborative playlist, for the entries it knows the playlist place of. Songs added
 * with Play Next or Add to Queue carry none and show no one.
 */
import {
  queueEntryAdder,
  queueReservesAdderCell,
  type EntryAdder,
  type QueueContext,
  type QueueEntry,
} from "@wave/core";
import { useEffect, useMemo, useState } from "react";

import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";

/** Up Next's adder cells: whether every row keeps one, and who added each entry, by its key. */
export interface QueueAdders {
  readonly reserved: boolean;
  readonly byKey: ReadonlyMap<string, EntryAdder>;
}

const NONE: QueueAdders = { reserved: false, byKey: new Map() };
const NO_ADDERS: ReadonlyMap<number, string> = new Map();

/** Up Next's adder cells; none outside a collaborative playlist. */
export const useQueueAdders = (
  context: QueueContext | null,
  entries: readonly QueueEntry[],
): QueueAdders => {
  const playlistId = context?.kind === "playlist" ? Number(context.id) : null;
  const shown = useShownCollaborations();
  const collaboration = playlistId === null ? undefined : shown.get(playlistId);
  const itemIds = useMemo(
    () => (collaboration === undefined ? [] : entries.flatMap((entry) => entry.itemId ?? [])),
    [collaboration, entries],
  );
  const [adders, setAdders] = useState(NO_ADDERS);
  const wanted = itemIds.join(",");
  useEffect(() => {
    if (itemIds.length === 0) return setAdders(NO_ADDERS);
    let live = true;
    void appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      .runPromise(LibraryStore.use((store) => store.shuffleAdders(itemIds)))
      .then((read) => live && setAdders(read))
      .catch(() => {});
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ids as a string, so a new array of the same ids reads nothing again.
  }, [wanted]);
  return useMemo(() => {
    const lookup = {
      membersOf: () => collaboration?.members,
      adderOf: (itemId: number) => adders.get(itemId),
    };
    if (!queueReservesAdderCell(context, lookup.membersOf)) return NONE;
    const byKey = new Map<string, EntryAdder>();
    for (const entry of entries) {
      const adder = queueEntryAdder(context, entry.itemId, lookup);
      if (adder !== null) byKey.set(entry.key, adder);
    }
    return { reserved: true, byKey };
  }, [context, collaboration, adders, entries]);
};
