import type { NamedRows } from "@wave/client/db/links";

import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

/** The Library's artists of [names] and the albums credited to them, for a tap to read (`pageOpening.ts`). */
export const readNamedRows = (names: readonly string[]): Promise<NamedRows> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.namedRows(names)));
