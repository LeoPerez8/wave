import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";

import { playHistoryChanged, playHistoryEdited } from "./PlayHistory";

/**
 * Plays changed in the database with no play here (the Wave account sent some, songs merged):
 * Favorites' Last played reads the history again, then the screens over plays re-read, at once
 * when plays were removed or came back ([edited]).
 */
export const rereadPlays = (edited: boolean): Promise<void> =>
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.playsWrittenElsewhere))
    .catch(() => {})
    .then(() => (edited ? playHistoryEdited("any") : playHistoryChanged()));
