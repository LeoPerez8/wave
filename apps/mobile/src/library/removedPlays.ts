/**
 * Removing plays from Listening History and Undo (#2632), for the screens: the store writes it,
 * then every screen over plays reads again and the change goes to the Wave account.
 */
import { playsEdited } from "@/playback/PlayHistory";

import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

/**
 * Removes the plays [ids] (their ids in Listening History) and returns those removed, which
 * `restorePlays` brings back.
 */
export const removePlays = async (ids: readonly number[]): Promise<readonly number[]> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const removed = await appRuntime.runPromise(LibraryStore.use((store) => store.removePlays(ids)));
  if (removed.length > 0) playsEdited();
  return removed;
};

/** Undo: brings the removed plays [ids] back at their time, with everything they counted in. */
export const restorePlays = async (ids: readonly number[]): Promise<void> => {
  if (ids.length === 0) return;
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  await appRuntime.runPromise(LibraryStore.use((store) => store.restorePlays(ids)));
  playsEdited();
};
