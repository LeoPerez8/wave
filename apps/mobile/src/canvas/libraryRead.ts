import * as Effect from "effect/Effect";
import { LibraryStore, type LibraryStoreError } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";

/** One read from the canvas's Library, as the app's own runtime runs it. */
export const readLibrary = <A>(
  select: (store: LibraryStore["Service"]) => Effect.Effect<A, LibraryStoreError>,
): Promise<A> => appRuntime.runPromise(Effect.flatMap(LibraryStore, select));
