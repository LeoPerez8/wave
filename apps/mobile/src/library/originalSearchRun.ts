import {
  entryMusicVideos,
  entrySwapsDue,
  originalAmong,
  originalSearchesDue,
  type EntrySwapWrite,
  type MusicVideo,
  type OriginalRun,
  type OriginalSearch,
  type SwappableEntry,
  type YtAlbumSong,
} from "@wave/core";

/** What one run for music videos' originals reads, searches and writes through. */
export interface OriginalRunDeps {
  /** Whether this phone ran the one-time pass over every playlist. */
  readonly passDone: () => boolean;
  readonly markPassDone: () => void;
  /** Whether it may search now (YT Music on); asked before each search. */
  readonly allowed: () => boolean;
  readonly searches: () => Promise<ReadonlyMap<string, OriginalSearch>>;
  /** The live entries holding a music video, and the Library files that are one. */
  readonly videos: () => Promise<{
    readonly entries: readonly SwappableEntry[];
    readonly library: readonly MusicVideo[];
  }>;
  /** A Songs search for [video]'s original in its turn; null when it failed. */
  readonly search: (video: MusicVideo) => Promise<readonly YtAlbumSong[] | null>;
  readonly keep: (videoId: string, at: number, found: YtAlbumSong | null) => Promise<void>;
  /** Writes the swaps; how many entries it rewrote. */
  readonly swap: (writes: readonly EntrySwapWrite[]) => Promise<number>;
  readonly now: () => number;
}

/**
 * One run for music videos' originals (docs/spec.md, Library Health › Swapped for You): the
 * entries whose video has an original found swap, then each video due a search (never
 * searched, or a miss 30 days old; Core's `originalSearchesDue`), entries' first, then the
 * Library's, is searched in turn, its answer kept, and the entries holding it swap as soon as
 * it's found. A failed search or YT Music turned off ends the run; the next one goes on. The
 * first run that ends with nothing left is the one-time pass, recorded on this phone.
 */
export const runOriginalSearch = async (deps: OriginalRunDeps): Promise<OriginalRun> => {
  const pass = !deps.passDone();
  const searches = new Map(await deps.searches());
  const { entries, library } = await deps.videos();
  let swapped = await swapDue(deps, entries, searches);
  const due = originalSearchesDue([...entryMusicVideos(entries), ...library], searches, deps.now());
  let asked = 0;
  let found = 0;
  let notFound = 0;
  let ended = true;
  for (const video of due) {
    if (!deps.allowed()) {
      ended = false;
      break;
    }
    const results = await deps.search(video);
    if (results === null) {
      ended = false;
      break;
    }
    asked += 1;
    const original = originalAmong(video, results);
    const at = deps.now();
    await deps.keep(video.videoId, at, original);
    searches.set(video.videoId, { at, found: original });
    if (original === null) {
      notFound += 1;
      continue;
    }
    found += 1;
    swapped += await swapDue(deps, entries, new Map([[video.videoId, { at, found: original }]]));
  }
  if (pass && ended) deps.markPassDone();
  return { pass, asked, found, notFound, swapped };
};

/** Swaps the entries of [entries] whose original [searches] holds; how many it rewrote. */
const swapDue = async (
  deps: OriginalRunDeps,
  entries: readonly SwappableEntry[],
  searches: ReadonlyMap<string, OriginalSearch>,
): Promise<number> => {
  const writes = entrySwapsDue(entries, searches, deps.now());
  return writes.length === 0 ? 0 : deps.swap(writes);
};
