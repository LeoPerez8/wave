import { librarySoundPage, RejectedCodes } from "@wave/client/db/djLibraryMoodFeatures";
import { AppState } from "react-native";

import { freeTurn, whenFree } from "@/lib/backgroundWork";
import { currentEntry, parseTrackId } from "@wave/core";
import { queueTracks, queuedYtSong } from "@/playback/queueTracks";
import { queueState } from "@/playback/Queue";
import { soundDemand } from "./soundDemand";
import { requestDjMoodFill } from "./djMoodLookup";
import { publishLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { moodOnline, moodRequest } from "./moodRequest";

class Throttled extends Error {}

const RECCOBEATS = "https://api.reccobeats.com/v1";
/** How often the worker looks for songs a scan tagged since its last run. */
const RECHECK_MS = 10 * 60 * 1000;

/** ReccoBeats' rows for [isrcs]: the request carries only the codes. */
const featureRows = async (
  isrcs: readonly string[],
  enabled: () => boolean,
  signal: AbortSignal,
): Promise<readonly unknown[]> => {
  const response = await moodRequest(
    `${RECCOBEATS}/audio-features?ids=${encodeURIComponent(isrcs.join(","))}`,
    enabled,
    signal,
  );
  if (response.status === 400) throw new RejectedCodes();
  if (response.status === 429 || response.status === 503) throw new Throttled();
  if (!response.ok) throw new Error(`ReccoBeats HTTP ${response.status}`);
  const body: unknown = await response.json();
  const content =
    typeof body === "object" && body !== null ? (body as { content?: unknown }).content : null;
  if (!Array.isArray(content)) throw new Error("ReccoBeats returned an invalid feature list");
  return content;
};

/** Each committed page leaves the due set, including after an interrupted pass. */
export const startDjLibraryMoodLookup = (): (() => void) => {
  const controller = new AbortController();
  let running = false;
  let dirty = false;
  const enabled = () => !controller.signal.aborted && moodOnline();
  const run = async (): Promise<void> => {
    if (!enabled()) return;
    if (running) {
      dirty = true;
      return;
    }
    running = true;
    dirty = false;
    let checked = 0;
    let matched = 0;
    try {
      const store = await appRuntime.runPromise(LibraryStore);
      const demand = soundDemand.take();
      if (demand.songs.length && enabled())
        await appRuntime.runPromise(store.rememberSoundStreams(demand.songs));
      if (demand.videos.length && enabled()) requestDjMoodFill(demand.videos);
      while (enabled()) {
        await freeTurn("DJ Library mood lookup");
        if (!enabled()) break;
        const page = await appRuntime.runPromise(
          store.pendingDjLibraryMoodSongs(0, Date.now(), demand),
        );
        if (page.length === 0) break;
        let interrupted = false;
        let throttled = false;
        const writes = await librarySoundPage(page, {
          enabled: () => enabled() && !throttled,
          pace: () => freeTurn("DJ Library mood request"),
          rejected: (error) => {
            if (error instanceof RejectedCodes) return true;
            throttled = error instanceof Throttled;
            interrupted = true;
            return false;
          },
          request: (codes) => featureRows(codes, enabled, controller.signal),
          now: Date.now,
        });
        if (!writes || !enabled()) break;
        await appRuntime.runPromise(store.keepDjLibraryMoodFeatures(writes));
        checked += writes.length;
        const matches = writes.filter(({ features }) => features !== null).length;
        if (matches) publishLibraryChange({ kind: "sound", burst: true });
        matched += matches;
        if (dirty || interrupted) break;
      }
      if (checked > 0)
        console.info(`[wave] DJ Library mood lookup: ${checked} songs checked, ${matched} matched`);
    } catch {
      // The songs not saved stay due for the next run.
      console.warn(
        `[wave] DJ Library mood lookup failed after ${checked} songs checked, ${matched} matched`,
      );
    } finally {
      running = false;
      if (dirty && enabled()) void run();
    }
  };
  const stopDemand = soundDemand.listen(
    (turn) => whenFree(turn, "sound profile demand"),
    () => void run(),
  );
  let lastTrack: string | undefined;
  const playing = () => {
    const trackId = currentEntry(queueState.get())?.trackId;
    if (trackId === lastTrack) return;
    lastTrack = trackId;
    const ref = parseTrackId(trackId ?? "");
    if (ref?.kind !== "yt") return;
    const track = queueTracks.get().get(trackId!);
    const song = track && queuedYtSong(track);
    if (song) soundDemand.streams([song]);
    else soundDemand.videos([ref.videoId]);
  };
  const stopPlaying = queueState.subscribe(playing);
  playing();
  const activity = AppState.addEventListener("change", () => void run());
  const timer = setInterval(() => void run(), RECHECK_MS);
  void run();
  return () => {
    controller.abort();
    stopPlaying();
    stopDemand();
    clearInterval(timer);
    activity.remove();
  };
};
