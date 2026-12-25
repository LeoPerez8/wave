import { findGeniusHit } from "@wave/client/geniusHitMenu";
import {
  playableGeniusHits,
  splitCredit,
  type GeniusHitFound,
  type GeniusLyricsHit,
  type PlayableGeniusHits,
} from "@wave/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useYtMusicEnabled } from "@/settings/ytMusic";
import type { FindInLibrary } from "@/ytmusic/libraryFinder";

import { geniusHitLookup } from "./GeniusHitActions";

/** What a lookup said, and the query it was made for: a failure counts only for that one. */
interface Answer {
  readonly state: GeniusHitFound;
  readonly query: string;
}

const NO_ANSWERS: ReadonlyMap<number, Answer> = new Map();

/**
 * The Genius [candidates] for [query] whose song Wave can play (#2882), so no row leads nowhere:
 * the Library's at once, the others once found on YT Music in the background while it may be asked
 * on its own ([mayAsk]). It looks for the first five that play, or [all]. A lookup goes on while
 * others answer, and stops when its hit is no longer wanted.
 */
export const usePlayableGeniusHits = (
  query: string,
  candidates: readonly GeniusLyricsHit[],
  {
    find,
    all,
    mayAsk,
  }: { readonly find: FindInLibrary | null; readonly all: boolean; readonly mayAsk: boolean },
): PlayableGeniusHits & { readonly retry: () => void } => {
  const ytMusic = useYtMusicEnabled();
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const playable = useMemo(
    () =>
      playableGeniusHits(candidates, {
        found: ({ id }) => {
          const answer = answers.get(id);
          return answer?.state === "failed" && answer.query !== query ? undefined : answer?.state;
        },
        all,
        inLibrary: ({ title, artist }) =>
          find !== null && find({ title, artists: splitCredit(artist), durationMs: null }) !== null,
        mayAsk: ytMusic && mayAsk,
      }),
    [query, candidates, answers, all, find, ytMusic, mayAsk],
  );
  const { wanted } = playable;
  const running = useRef(new Map<number, AbortController>());
  useEffect(() => {
    const lookups = running.current;
    for (const [id, controller] of lookups) {
      if (wanted.some((hit) => hit.id === id)) continue;
      lookups.delete(id);
      controller.abort();
    }
    for (const hit of wanted) {
      if (lookups.has(hit.id)) continue;
      const controller = new AbortController();
      lookups.set(hit.id, controller);
      void findGeniusHit(geniusHitLookup, hit, controller.signal).then((state) => {
        if (lookups.get(hit.id) !== controller) return;
        lookups.delete(hit.id);
        setAnswers((current) => new Map(current).set(hit.id, { state, query }));
      });
    }
  }, [wanted, query]);
  useEffect(() => {
    const lookups = running.current;
    return () => {
      for (const controller of lookups.values()) controller.abort();
      lookups.clear();
    };
  }, []);
  const retry = useCallback(
    () =>
      setAnswers((current) => new Map([...current].filter(([, { state }]) => state !== "failed"))),
    [],
  );
  return { ...playable, retry };
};
