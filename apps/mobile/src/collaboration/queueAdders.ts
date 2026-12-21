/**
 * Who added each Up Next song (docs/spec.md, Collaborative playlists; Core's `queueEntryAdder`): only while the queue
 * plays a collaborative playlist, for the entries it knows the playlist place of. Songs added
 * with Play Next or Add to Queue carry none and show no one. Over a DJ Jam the same cell shows
 * whose orbit each song came from (Core's `jamEntryAdder`), a shared song's people stacked.
 */
import {
  jamEntryAdder,
  MAGIC_QUEUE_CONTEXT,
  magicSessionIsJam,
  queueEntryAdder,
  queueReservesAdderCell,
  type EntryAdder,
  type JamOwnerLook,
  type MagicSession,
  type QueueContext,
  type QueueEntry,
} from "@wave/core";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { useLocalisation } from "@/localisation/localisation";
import { magicSession } from "@/playback/magicSessionStore";
import { useParty } from "@/party/party";
import { useOwnAccount } from "@/sync/ownAccount";

/** Up Next's adder cells: whether every row keeps one, and who added each entry, by its key. */
export interface QueueAdders {
  readonly reserved: boolean;
  readonly byKey: ReadonlyMap<string, EntryAdder>;
}

const NONE: QueueAdders = { reserved: false, byKey: new Map() };
const NO_ADDERS: ReadonlyMap<number, string> = new Map();

/** The Jam [context] plays, if it's one: its Magic Queue session. */
const useJamSession = (context: QueueContext | null): MagicSession | null => {
  const session = useSyncExternalStore(magicSession.subscribe, magicSession.get);
  return context?.kind === MAGIC_QUEUE_CONTEXT &&
    session !== null &&
    session.id === context.id &&
    magicSessionIsJam(session)
    ? session
    : null;
};

/** Up Next's cells over a Jam: every row keeps one, and each song shows whose orbit it's from. */
const useJamAdders = (
  jam: MagicSession | null,
  entries: readonly QueueEntry[],
): QueueAdders | null => {
  const { strings } = useLocalisation();
  const account = useOwnAccount(jam !== null);
  return useMemo(() => {
    if (jam === null) return null;
    const owner: JamOwnerLook = {
      name: account?.name?.trim() || strings.dj.you,
      photoUrl: account?.photoUrl ?? null,
    };
    const byKey = new Map<string, EntryAdder>();
    for (const entry of entries) {
      const adder = jamEntryAdder(jam, entry.trackId, owner);
      if (adder !== null) byKey.set(entry.key, adder);
    }
    return { reserved: true, byKey };
  }, [jam, entries, account, strings]);
};

/**
 * Every adder read so far, by playlist item: each read adds to it, so the player's one-song read
 * never shrinks what Up Next read. A reopened Queue's rows show who added each song from its
 * first frame, and a read whose items are all known here is skipped (the player and the Queue's
 * header ask for the same song). An item's adder never changes, and the lookup is by item, so
 * ids a queue doesn't hold do no harm.
 */
let known: ReadonlyMap<number, string> = NO_ADDERS;

const remember = (read: ReadonlyMap<number, string>): ReadonlyMap<number, string> => {
  if (read.size === 0) return known;
  known = new Map([...known, ...read]);
  return known;
};

/** Up Next's adder cells; none outside a collaborative playlist or a Jam. */
export const useQueueAdders = (
  context: QueueContext | null,
  entries: readonly QueueEntry[],
): QueueAdders => {
  const jam = useJamAdders(useJamSession(context), entries);
  const collaboration = useCollaborationAdders(context, entries);
  return usePartyAdders(jam ?? collaboration, entries);
};

/**
 * During a party, the songs guests requested and the owner approved show the guest's initial in
 * the same cell (#48); every row keeps the cell while any shows one.
 */
const usePartyAdders = (adders: QueueAdders, entries: readonly QueueEntry[]): QueueAdders => {
  const party = useParty();
  return useMemo(() => {
    if (party === null || party.approved.size === 0) return adders;
    const byKey = new Map(adders.byKey);
    for (const entry of entries) {
      const guest = party.approved.get(entry.key);
      if (guest === undefined) continue;
      byKey.set(entry.key, {
        initial: [...guest.guest.trim()][0]?.toUpperCase() ?? "?",
        name: guest.guest,
        requested: true,
        photoUrl: null,
      });
    }
    return { reserved: true, byKey };
  }, [adders, entries, party]);
};

/** Up Next's adder cells over a collaborative playlist; none outside one. */
const useCollaborationAdders = (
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
  const wanted = itemIds.join(",");
  const [adders, setAdders] = useState(() => (itemIds.length === 0 ? NO_ADDERS : known));
  useEffect(() => {
    if (itemIds.length === 0) return setAdders(NO_ADDERS);
    if (itemIds.every((id) => known.has(id))) return setAdders(known);
    let live = true;
    void appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      .runPromise(LibraryStore.use((store) => store.shuffleAdders(itemIds)))
      .then((read) => {
        const all = remember(read);
        if (live) setAdders(all);
      })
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
