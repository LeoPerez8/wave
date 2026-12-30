import { homeFollowCards, sameHomeFollowCards, type HomeFollowSnapshot } from "@wave/core";
import {
  createContext,
  createElement,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { useDrawnScreenSight } from "@/lib/screenSight";
import { everyWhileInSight } from "@/lib/sight";
import { useFollowedArtistsEnabled } from "@/settings/followedArtists";
import { useDontPlayExplicit } from "@/settings/dontPlayExplicit";
import { currentFollowCountry, followCountry } from "@/settings/followCountry";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { appRuntime } from "@/library/runtime";
import { LibraryStore } from "@/library/LibraryStore";

import { followsSaved } from "@/library/followsSaved";
import { knownHomeFollow, readHomeFollowForVisit } from "./knownHomeFollow";
import { checkFollowReleases } from "./followReleases";
import { checkWeeklyShows } from "./weeklyShows";

const empty: HomeFollowSnapshot = { follows: [], releases: [], shows: [], country: "" };
/**
 * Each visible visit admits only releases already known when it began. A return
 * to Home reads the follows and checks for releases once Home's first frame is
 * drawn, not inside the switch (#1554).
 */
const useHomeFollowState = (reading: boolean) => {
  const sight = useDrawnScreenSight();
  const enabled = useFollowedArtistsEnabled();
  const explicit = useDontPlayExplicit();
  const yt = useYtMusicEnabled();
  followCountry.useValue();
  const [now, setNow] = useState(() => Date.now());
  const [visit, setVisit] = useState(() => {
    const known = knownHomeFollow.get() ?? empty;
    return { admitted: known, latest: known };
  });
  const admitted = useRef(visit.admitted);
  const entering = useRef(false);
  const entered = useRef(false);
  const pendingRefresh = useRef(false);
  const refresh = useCallback(() => {
    if (entering.current) {
      pendingRefresh.current = true;
      return;
    }
    const opening = admitted.current;
    void readHomeFollowForVisit(opening)
      .then((latest) => {
        if (sight.visible() && admitted.current === opening)
          setVisit((current) => ({ ...current, latest }));
      })
      .catch(() => {});
  }, [sight]);
  useEffect(() => {
    if (!reading) return;
    let active = true;
    let controller: AbortController | undefined;
    let stopHistory = () => {};
    let entry = 0;
    const enter = (opening: boolean) => {
      const turn = ++entry;
      controller?.abort();
      if (!sight.visible()) return;
      entered.current = true;
      entering.current = true;
      setNow(Date.now());
      // Join the calendar before reading so a save during that read cannot be missed.
      const calendar = enabled ? checkWeeklyShows() : undefined;
      // Read saved follows/levels/country before admitting this visit or checking providers.
      const previous = admitted.current;
      void readHomeFollowForVisit(opening ? undefined : previous)
        .then((known) => {
          if (!active || !sight.visible() || entry !== turn) return;
          if (opening) admitted.current = known;
          entering.current = false;
          setVisit({ admitted: opening ? known : previous, latest: known });
          void calendar
            ?.then(async (changed) => {
              if (!changed || !active || entry !== turn) return;
              // An empty opening has no artists either. Read without its admission filter
              // and admit the new tickets and artists, keeping this visit's releases.
              const fresh = await readHomeFollowForVisit();
              if (!active || entry !== turn || !sight.visible()) return;
              const before = admitted.current;
              const artists = new Map(before.follows.map((f) => [f.key, f]));
              for (const artist of fresh.follows) artists.set(artist.key, artist);
              const next = { ...fresh, follows: [...artists.values()], releases: before.releases };
              admitted.current = next;
              setVisit((current) => ({
                admitted: next,
                latest: { ...next, releases: current.latest.releases },
              }));
            })
            .catch(() => {});
          if (pendingRefresh.current) {
            pendingRefresh.current = false;
            refresh();
          }
          controller = new AbortController();
          if (enabled)
            void appRuntime
              .runPromise(checkFollowReleases(yt, "home", false), { signal: controller.signal })
              .then((changed) => {
                if (changed && entry === turn) refresh();
              })
              .catch(() => {});
        })
        .catch(() => {
          if (entry === turn) entering.current = false;
        });
    };
    enter(!entered.current);
    const stopSight = sight.subscribe(() => enter(true));
    const stopSaved = followsSaved.subscribe(() => {
      if (sight.visible()) refresh();
    });
    void appRuntime
      .runPromise(LibraryStore)
      .then((store) => {
        if (active)
          stopHistory = store.listeningHistoryVersion.subscribe(() => {
            if (sight.visible()) refresh();
          });
      })
      .catch(() => {});
    const stopTimer = everyWhileInSight(sight, 60_000, () => {
      setNow(Date.now());
    });
    return () => {
      active = false;
      ++entry;
      entering.current = false;
      controller?.abort();
      stopHistory();
      stopSight();
      stopSaved();
      stopTimer();
    };
  }, [sight, enabled, yt, refresh, reading]);
  const cards = homeFollowCards(visit.latest, {
    now,
    enabled,
    ytMusic: yt,
    blockExplicit: explicit,
    country: currentFollowCountry(),
    admitted: visit.admitted,
  });
  const latest = { ...cards, follows: visit.latest.follows };
  // Each return to Home reads the cards again and ticks the clock: the
  // sections drawing them keep the value they had while they draw the same
  // cards (#1439).
  const [shown, setShown] = useState(latest);
  const same = sameHomeFollowCards(shown, latest);
  if (!same) setShown(latest);
  const kept = same ? shown : latest;
  return useMemo(() => ({ ...kept, refresh }), [kept, refresh]);
};

const HomeFollowPresence = createContext(false);
export const useHomeFollowPresence = () => useContext(HomeFollowPresence);
const HomeFollowContext = createContext<ReturnType<typeof useHomeFollowState> | null>(null);
export function HomeFollowProvider({
  children,
  reading = true,
}: {
  children: ReactNode;
  reading?: boolean;
}) {
  const value = useHomeFollowState(reading);
  return createElement(
    HomeFollowPresence.Provider,
    { value: true },
    createElement(HomeFollowContext.Provider, { value }, children),
  );
}
export const useHomeFollowContext = () => useContext(HomeFollowContext);
export const useHomeFollow = () => {
  const value = useHomeFollowContext();
  if (value === null) throw new Error("Home follow cards need their provider");
  return value;
};
