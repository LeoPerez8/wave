/** Free-turn ReccoBeats fill for the candidate catalog's local mood cache. */
import { deezerTrackSearchUrl, songLookup } from "@wave/core";
import type { DjMoodLookupSong } from "@wave/client/db/djMoodFeatures";
import { AppState } from "react-native";

import { freeTurnAlone, inSlice } from "@/lib/backgroundWork";
import { publishLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { moodOnline, moodRequest } from "./moodRequest";

import { uniqueDeezerCode, uniqueFallback, djMoodPageWrites, saveMoodPage } from "./djMoodPage";
import { prioritizeSound } from "./soundDemand";

const RECCOBEATS = "https://api.reccobeats.com/v1";
let notify: ((videos?: readonly string[]) => void) | null = null;

/** Called as radios and artist pages feed the candidate catalog. */
export const requestDjMoodFill = (videos?: readonly string[]): void => notify?.(videos);

/**
 * The lookup's turns keep no window in the block log (#1449): each continuation after a request
 * names itself here, so the log blames the lookup for the time it held and no more.
 */
const STEP = "DJ mood lookup";
const turn = (step: string) => freeTurnAlone(`${STEP}: ${step}`);

/** [response]'s body, parsed and read by [read] as a slice of the lookup's [step]. */
const readBody = async <A>(
  response: Response,
  step: string,
  read: (body: unknown) => A,
): Promise<A> => {
  const text = await response.text();
  return inSlice(`${STEP}: ${step}`, () => read(JSON.parse(text) as unknown));
};

const featureRows = async (
  ids: readonly string[],
  enabled: () => boolean,
): Promise<readonly Record<string, unknown>[]> => {
  if (ids.length === 0) return [];
  const response = await moodRequest(
    `${RECCOBEATS}/audio-features?ids=${encodeURIComponent(ids.join(","))}`,
    enabled,
  );
  if (!response.ok) throw new Error(`ReccoBeats HTTP ${response.status}`);
  return readBody(response, "features", (body) => {
    if (
      typeof body !== "object" ||
      body === null ||
      !Array.isArray((body as { content?: unknown }).content)
    )
      throw new Error("ReccoBeats returned an invalid feature list");
    return (body as { content: Record<string, unknown>[] }).content;
  });
};

/**
 * The exact Deezer track Wave's title, artist and duration matcher selects, including its ISRC.
 * A song Deezer is never asked about (no title, or an artist like "Various Artists") has none, so
 * it goes on to the ReccoBeats search.
 */
const deezerIsrc = async (
  song: DjMoodLookupSong,
  enabled: () => boolean,
): Promise<string | null> => {
  const lookup = songLookup({
    title: song.title,
    artist: song.artists.join(", "),
    album: "",
    durationMs: song.durationMs ?? 0,
  });
  if (lookup === null) return null;
  const response = await moodRequest(deezerTrackSearchUrl(lookup), enabled);
  if (!response.ok) throw new Error(`Deezer HTTP ${response.status}`);
  return readBody(response, "ISRCs", (body) => uniqueDeezerCode(song, body));
};

const searchFallback = async (song: DjMoodLookupSong, enabled: () => boolean) => {
  const query = new URLSearchParams({ searchText: song.title, artist: song.artists.join(", ") });
  const response = await moodRequest(`${RECCOBEATS}/track/search?${query}`, enabled);
  if (!response.ok) throw new Error(`ReccoBeats search HTTP ${response.status}`);
  return readBody(response, "search fallback", (body) => uniqueFallback(song, body));
};

/** Starts a cancellable worker. Each turn handles at most 40 catalog entries. */
export const startDjMoodLookup = (): (() => void) => {
  let stopped = false;
  let running = false;
  let dirty = true;
  const requested = new Set<string>();
  const enabled = () => !stopped && moodOnline();
  const run = async (): Promise<void> => {
    dirty = true;
    if (running || !enabled()) return;
    running = true;
    try {
      const store = await appRuntime.runPromise(LibraryStore);
      let totalChecked = 0;
      let totalMatched = 0;
      while (dirty && enabled()) {
        dirty = false;
        let after = "";
        let ordinary = false;
        while (enabled()) {
          await turn("pending songs");
          if (!enabled()) break;
          // Alternate demand with cursor pages so bursts cannot starve old entries.
          const priority: string[] | undefined =
            !ordinary && requested.size ? [...requested].slice(0, 40) : undefined;
          if (priority) for (const id of priority) requested.delete(id);
          ordinary = !!priority;
          const pending = await appRuntime.runPromise(
            store.pendingDjMoodSongs(priority ? "" : after, Date.now(), priority),
          );
          if (pending.last === null) {
            if (priority || requested.size) continue;
            break;
          }
          if (!priority) after = pending.last;
          // Every song of the page is saved, a failure too (#1437): left unsaved, every pass the
          // catalog started asked about it again. Null: the lookup stopped mid-page.
          const writes = await djMoodPageWrites(pending, {
            enabled,
            turn,
            deezerIsrc: (song) => deezerIsrc(song, enabled),
            searchFallback: (song) => searchFallback(song, enabled),
            featureRows: (ids) => featureRows(ids, enabled),
            now: () => Date.now(),
          });
          if (writes === null) break;
          const saved = await saveMoodPage(writes, {
            enabled,
            turn,
            save: (batch) =>
              inSlice(`${STEP}: save`, () =>
                appRuntime.runPromise(store.keepDjMoodFeatures(batch)),
              ),
          });
          totalChecked += saved;
          const matches = writes.slice(0, saved).filter(({ features }) => features !== null).length;
          if (matches) publishLibraryChange({ kind: "sound", burst: true });
          totalMatched += matches;
          if (saved < writes.length) break;
        }
      }
      if (totalChecked > 0)
        console.info(
          `[wave] DJ mood lookup: ${totalChecked} songs checked, ${totalMatched} matched`,
        );
    } catch {
      // A failed read or save leaves the page due for the next pass.
      console.warn("[wave] DJ mood lookup failed");
    } finally {
      running = false;
    }
  };
  notify = (videos) => {
    if (videos) for (const id of videos) prioritizeSound(requested, id);
    dirty = true;
    void run();
  };
  const activity = AppState.addEventListener("change", () => void run());
  void run();
  return () => {
    stopped = true;
    notify = null;
    activity.remove();
  };
};
