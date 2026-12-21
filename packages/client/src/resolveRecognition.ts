import {
  resolveRecognizedSong,
  type RecognizedSong,
  type RecognizeResolution,
  type RecognizeTrack,
  type SearchAsker,
  type YtSong,
  type YtSongSearch,
  type SpotifySong,
  splitCredit,
} from "@wave/core";

/** Library and network boundaries; the Songs search is the shared allowance's adapter. */
export interface RecognitionLookup<L extends RecognizeTrack, S extends YtSong> {
  readonly timing?: (stage: "library" | "online", ms: number) => void;
  readonly library: () => Promise<readonly L[]>;
  readonly ytMusic: () => boolean;
  readonly search: (
    asker: SearchAsker,
    query: string,
    signal: AbortSignal,
    song: SpotifySong,
  ) => Promise<YtSongSearch<S> | null>;
}

export const resolveRecognition = async <L extends RecognizeTrack, S extends YtSong>(
  ports: RecognitionLookup<L, S>,
  song: RecognizedSong,
  signal: AbortSignal,
): Promise<RecognizeResolution<L, S>> => {
  const started = performance.now();
  const library = await ports.library();
  if (signal.aborted) throw new Error("Recognition closed");
  const first = resolveRecognizedSong<L, S>(
    song,
    library,
    ports.ytMusic() ? undefined : "disabled",
  );
  ports.timing?.("library", Math.round(performance.now() - started));
  if (first.kind === "resolved") return first;
  // Songs and its video fallback share a deadline, including time queued for a turn.
  const online = performance.now();
  const controller = new AbortController();
  let cancel!: () => void;
  const stopped = new Promise<null>((resolve) => {
    cancel = () => {
      resolve(null);
      controller.abort();
    };
  });
  const timer = setTimeout(cancel, 8_000);
  signal.addEventListener("abort", cancel);
  let answer: YtSongSearch<S> | null;
  try {
    answer = await Promise.race([
      stopped,
      ports.search("search", first.query, controller.signal, {
        title: song.title,
        artists: splitCredit(song.artist),
        album: song.album,
        durationMs: null,
      }),
    ]);
  } catch {
    answer = null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    ports.timing?.("online", Math.round(performance.now() - online));
  }
  if (signal.aborted) throw new Error("Recognition closed");
  // The same Library snapshot already missed. Do not rebuild its title index.
  const result = resolveRecognizedSong<L, S>(song, [], answer ?? { ok: false, reason: "failed" });
  if (result.kind !== "resolved") throw new Error("Recognition search has no answer");
  return result;
};
