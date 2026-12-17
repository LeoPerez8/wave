/**
 * The party's native edge (docs/spec.md, Party requests): the phone's network as the server can
 * listen on it, and the local server itself, in `PlaybackService` (own Kotlin server, LAN only).
 * Not wired yet in this proposal: the network reading is a store the canvas seeds, and opening
 * the server answers a fixed code and port.
 */
import type { PartyNetwork } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { useSyncExternalStore } from "react";

/** What the phone is connected to right now. */
export const partyNetwork = makeExternalStore<PartyNetwork>({
  kind: "wifi",
  name: "Casa",
  address: "192.168.0.12",
});

export const usePartyNetwork = (): PartyNetwork =>
  useSyncExternalStore(partyNetwork.subscribe, partyNetwork.get);

/** Opens the server on the network's address: a new 128-bit code and a random port each party. */
export const openPartyServer = async (): Promise<{ code: string; port: number }> => ({
  code: "m5WQ8sbK3dTq0LxZ7fPa2w",
  port: 8417,
});

/** Closes the server; the page answers "ended" for two more minutes first. */
export const closePartyServer = async (): Promise<void> => {};
