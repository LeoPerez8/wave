import { partyCatalogue, type PartyNetwork } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import { WaveNative } from "@/native/waveNative";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";

import { listenForRequests } from "./partySession";
import guestPage, { expiredPage } from "./guest.generated";
import { endParty, partyState } from "./party";

/** The canvas supplies its own networks. The phone never offers a simulated one. */
export const partyNetwork = makeExternalStore<PartyNetwork>({ kind: "none" });

export const usePartyNetwork = (): PartyNetwork => {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    let live = true;
    const refresh = async () => {
      const network = await WaveNative.partyNetwork().catch(() => ({ kind: "none" }) as const);
      if (live) partyNetwork.set(network);
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return useSyncExternalStore(partyNetwork.subscribe, partyNetwork.get);
};

let sessionRequests: ReturnType<typeof listenForRequests> | undefined;
let check: ReturnType<typeof setInterval> | undefined;
const stopChecking = () => {
  sessionRequests?.stop();
  sessionRequests = undefined;
  clearInterval(check);
  check = undefined;
};

export const openPartyServer = async (address: string): Promise<{ code: string; port: number }> => {
  if (Platform.OS === "web") return { code: "m5WQ8sbK3dTq0LxZ7fPa2w", port: 8417 };
  const [tracks, excluded] = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect service lookup outside React.
    LibraryStore.use((store) => Effect.all([store.partyFiles, store.excludedFolders])),
  );
  const tokens = await WaveNative.partyTokens(tracks.length);
  let cursor = 0;
  const catalogue = partyCatalogue(
    tracks.map((song) => ({
      ...song,
      hidden: excluded.some((folder) => song.path?.startsWith(folder + "/")),
    })),
    dontPlayExplicit(),
    () => tokens[cursor++]!,
  );
  const byId = new Map(tracks.map((song) => [song.id, song]));
  const files = catalogue.songs.map(({ id }) => {
    const song = byId.get(catalogue.sourceFor(id)!)!;
    return { id, path: song.path, thumb: song.thumbPath };
  });
  const started = await WaveNative.startPartyServer(
    address,
    guestPage,
    expiredPage,
    JSON.stringify(catalogue.songs),
    JSON.stringify(files),
  );
  stopChecking();
  sessionRequests = listenForRequests(
    catalogue.songs.map((song) => {
      const source = byId.get(catalogue.sourceFor(song.id)!)!;
      return { ...song, trackId: String(source.id), artwork: source.thumbPath };
    }),
  );
  check = setInterval(() => {
    sessionRequests?.expire();
    const session = partyState.get();
    void WaveNative.partyActive()
      .then((active) => {
        if (!active && session === partyState.get()) {
          stopChecking();
          finishParty();
        }
      })
      .catch(() => {});
  }, 5000);
  return started;
};

export const finishParty = (): void => {
  const summary = endParty();
  if (summary)
    void showToast(currentLocalisation().strings.party.ended(summary.requested, summary.played));
};

export const closePartyServer = async (): Promise<void> => {
  stopChecking();
  if (Platform.OS === "android") await WaveNative.endPartyServer();
};
