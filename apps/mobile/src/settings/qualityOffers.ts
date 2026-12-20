import {
  qualityDowngradeOffer,
  qualityDowngradeSongs,
  youTubeCopyKbps,
  type AppLanguage,
  type QualityFile,
  type QualityMemory,
  type QualityOffer,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { LibraryStore } from "@/library/LibraryStore";

import { appRuntime } from "@/library/runtime";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { equalToDepth, useStoreSelector } from "@/lib/storeSelector";
import { onMobileData } from "@/native/waveNative";
import type { NativeDownloadJob } from "@/native/waveDownloads";
import { confirmAction } from "@/overlay/alert";
import { downloadJournal, onNoBetterCopies, runQualityReplacements } from "@/ytmusic/YtDownloads";
import { journal } from "@/ytmusic/downloadJournal";

import { ytMusicEnabled, useYtMusicEnabled } from "./ytMusic";

const readNoBetterCopy = (): Promise<ReadonlySet<number>> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      return new Set(yield* store.noBetterCopies("downgrade"));
    }),
  );

const noBetterCopy = makeExternalStore<ReadonlySet<number> | null>(null);
const reloadNoBetterCopy = (): void => {
  void readNoBetterCopy().then(noBetterCopy.set, () => undefined);
};
onNoBetterCopies(reloadNoBetterCopy);

const readQualityFiles = Effect.gen(function* () {
  const store = yield* LibraryStore;
  return yield* store.qualityFiles;
});

const qualityFiles = libraryQuery("qualityFiles", { tracks: true }, readQualityFiles);

const offerFor = (
  files: readonly QualityFile[],
  memory: QualityMemory,
  mobileData: boolean,
  language: AppLanguage,
): QualityOffer | null =>
  qualityDowngradeOffer(
    qualityDowngradeSongs(files, memory),
    { onMobileData: mobileData, youTubeKbps: youTubeCopyKbps(files) },
    language,
  );

/** Recheck eligible files and estimated savings before asking for confirmation. */
export const offerQualityReplacement = async (): Promise<void> => {
  if (!ytMusicEnabled()) return;
  const [files, remembered] = await Promise.all([
    appRuntime.runPromise(readQualityFiles),
    readNoBetterCopy(),
  ]);
  const memory = { noBetterCopy: remembered, jobs: downloadJournal() };
  const offer = offerFor(files, memory, onMobileData(), currentLocalisation().language);
  if (offer === null) return;
  if ((await confirmAction(offer.alert)) && ytMusicEnabled())
    await runQualityReplacements("downgrade", offer.trackIds);
};

const NO_FILES: readonly QualityFile[] | null = null;

export const useQualityOffer = (): QualityOffer | null => {
  const ytMusicOn = useYtMusicEnabled();
  const files = useLibraryQuery(ytMusicOn ? qualityFiles : null, NO_FILES);
  const remembered = useSyncExternalStore(noBetterCopy.subscribe, noBetterCopy.get);
  useEffect(() => {
    if (ytMusicOn) reloadNoBetterCopy();
  }, [ytMusicOn]);
  const { language } = useLocalisation();
  // Followed through the offer it makes: a download's progress leaves it the same (#1441).
  const select = useCallback(
    (jobs: readonly NativeDownloadJob[]) =>
      !ytMusicOn || files === null || remembered === null
        ? null
        : offerFor(files, { noBetterCopy: remembered, jobs }, false, language),
    [ytMusicOn, files, remembered, language],
  );
  return useStoreSelector(journal, select, sameOffer);
};

/** Two offers say the same: the offer, its card and its songs, compared by value. */
const sameOffer = equalToDepth(3) as (a: QualityOffer | null, b: QualityOffer | null) => boolean;
