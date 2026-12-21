import {
  duplicateCheckOpened,
  duplicateCheckStep,
  replacementDuplicateLinesSteps,
  replacementsUnderway,
  type DuplicateCheck,
  type DuplicateCheckEvent,
  type DuplicateCheckWhen,
  type DuplicateKind,
  type YtDownloadJournalJob,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { Storage } from "expo-sqlite/kv-store";

import { startupTurn, startupTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { checkDuplicateFiles } from "./startupJobs";

import { appLog } from "@/log/appLog";
import { WaveNative } from "@/native/waveNative";
import { WaveDownloads } from "@/native/waveDownloads";

import { finishFileDeletions } from "./fileDeletions";
import { libraryEdited, onFilesAdded } from "./LibraryScan";
import { LibraryStore } from "./LibraryStore";
import { fixVideoAlbums } from "./videoAlbums";

import { appRuntime } from "./runtime";

/**
 * The check for songs an interrupted quality replacement left twice, for songs downloaded again
 * though the Library had them, and for music videos the Library has on an album (docs/spec.md,
 * "YT Music" › Download quality › Left twice, Downloaded again, On an album): due once after the
 * update that brings it, again after a replacement run that was interrupted, and at the launch
 * after new files came (a download, a scan), kept on this phone. When it runs is Core's (`duplicateCheckStep`); this
 * module only keeps the phone's copy and runs it. The key changes whenever the check learns a kind
 * of pair (the downloaded-again pairs, then the album versions), so every phone runs it once more.
 */
const KEY = "downloads.duplicatesCheck.albumVersions";

/** The check's log lines go with the download service's own. */
const TAG = "WaveDownloads";

/**
 * Finds the pairs a replacement left (Core's `replacementDuplicates`), reads how long both files
 * play, and puts each pair back to one song as Core decides (`replacementDuplicateFix`): the
 * second Track hands its history to the kept one and goes, and the other file is deleted through
 * the recorded deletion (`finishFileDeletions`). Writes what it did (tag `WaveDownloads`, as the
 * download service's own lines).
 */
const checkReplacementDuplicates = (when: DuplicateCheckWhen) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const { outcomes, downloads, albumVersions, changed } = yield* checkDuplicateFiles(
      store,
      startupTurnEffect,
      (paths) => Effect.tryPromise(() => WaveNative.readAudioLengths(paths)),
    );
    if (changed.length > 0) {
      yield* finishFileDeletions("duplicateCheck", { between: startupTurnEffect });
      libraryEdited(changed);
    }
    yield* writeLines(when, outcomes, "replacement");
    yield* writeLines(when, downloads, "download");
    yield* writeLines(when, albumVersions, "albumVersion");
    // The music videos left without their album get it from Deezer, quietly (#1952).
    yield* fixVideoAlbums.pipe(
      Effect.catch((error) =>
        Effect.sync(() =>
          appLog("warn", "WaveLookup", `Couldn't look up music videos' albums: ${String(error)}`),
        ),
      ),
    );
  });

/** One block of the check's log: its summary, then a line per song it changed or left. */
const writeLines = (
  when: DuplicateCheckWhen,
  outcomes: Parameters<typeof replacementDuplicateLinesSteps>[1],
  kind: DuplicateKind,
) =>
  Effect.gen(function* () {
    yield* startupTurnEffect;
    const lines = yield* runSteps(
      replacementDuplicateLinesSteps(when, outcomes, kind),
      startupTurnEffect,
    );
    const summary = lines[0];
    if (summary !== undefined) appLog("info", TAG, summary);
    for (let i = 0; i < outcomes.length; i++) {
      const line = lines[i + 1]!;
      yield* startupTurnEffect;
      appLog(outcomes[i]?.outcome.kind === "fix" ? "info" : "warn", TAG, line);
    }
  });

let check: DuplicateCheck | undefined;

/** Tells the check [event] (Core's `duplicateCheckStep`) and does what it asks. */
const tell = (event: DuplicateCheckEvent): void => {
  const step = duplicateCheckStep(
    (check ??= duplicateCheckOpened(Storage.getItemSync(KEY))),
    event,
  );
  check = step.check;
  if (step.store !== null) Storage.setItemSync(KEY, step.store);
  if (step.readJournal)
    void startupTurn("replacement duplicates")
      .then(() => WaveDownloads.jobsSnapshot())
      .then(replacementJournalRead)
      .catch(() => undefined);
  if (step.run !== null) void run(step.run);
};

const run = async (when: DuplicateCheckWhen): Promise<void> => {
  try {
    await appRuntime.runPromise(
      checkReplacementDuplicates(when).pipe(namedWork("Replacement duplicates")),
    );
    tell({ kind: "ran", ok: true });
  } catch (error: unknown) {
    // Due still: the next launch tries again.
    appLog("warn", TAG, `Couldn't check for songs left twice: ${String(error)}`);
    tell({ kind: "ran", ok: false });
  }
};

/**
 * New files came into the Library (a download landed, a scan saved files): the check is due at
 * the next launch (Core's `duplicateCheckStep`), so a music video the Library has on an album, or
 * its album's song, goes back to one song (Core's `albumVersionDuplicates`).
 */
onFilesAdded(() => tell({ kind: "filesAdded" }));

/** The launch scan finished: the check runs now if it's due. */
export const launchScanDone = (): void => tell({ kind: "scanDone" });

/**
 * The journal's [jobs] as the downloads read them: whether quality replacements are on their way
 * (Core's `replacementsUnderway`), which at the launch's first read means the last run was
 * interrupted, and otherwise lets a due check run.
 */
export const replacementJournalRead = (jobs: readonly YtDownloadJournalJob[]): void =>
  tell({ kind: "journalRead", underway: replacementsUnderway(jobs) });
