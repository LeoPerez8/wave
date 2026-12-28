import * as Effect from "effect/Effect";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { WaveNative } from "@/native/waveNative";

export const readPhoneStorage = async () => WaveNative.phoneStorage?.() ?? null;

export const readLocalStorage = (signal: AbortSignal) =>
  appRuntime.runPromise(
    Effect.flatMap(LibraryStore, (store) => store.localStorageUsage),
    {
      signal,
    },
  );
