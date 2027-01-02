import {
  homeFollowCards,
  sameHomeFollowCards,
  showProvider,
  type HomeFollowSnapshot,
} from "@wave/core";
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
import { showStates } from "@/settings/showStates";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { appRuntime } from "@/library/runtime";
import { LibraryStore } from "@/library/LibraryStore";

import { followsSaved } from "@/library/followsSaved";
import { appLog } from "@/log/appLog";
import { knownHomeFollow, readHomeFollowForVisit, readHomeShows } from "./knownHomeFollow";
import { hiddenTickets } from "./hiddenTickets";
import { ticketsToDraw } from "./showTicket.ts";
import { checkFollowReleases } from "./followReleases";
import { keepSeenTickets } from "./seenTickets";
import { checkWeeklyShows } from "./weeklyShows";

const empty: HomeFollowSnapshot = { follows: [], releases: [], shows: [], country: "" };

/** The opening snapshot can be empty, including the artists needed to draw new tickets. */
const admitCalendar = (before: HomeFollowSnapshot, fresh: HomeFollowSnapshot) => {
  const knownIds = new Set(before.shows.map((show) => show.id));
  const shows = fresh.shows.filter(
    (show) => showProvider(show.id) === "weekly" || knownIds.has(show.id),
  );
  const performers = new Set(shows.map((show) => show.artistKey));
  const artists = new Map(before.follows.map((f) => [f.key, f]));
  for (const artist of fresh.follows) {
    if (performers.has(artist.key)) artists.set(artist.key, artist);
  }
  return { ...before, country: fresh.country, shows, follows: [...artists.values()] };
};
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
  const states = showStates.useValue();
  const [now, setNow] = useState(() => Date.now());
  const [visit, setVisit] = useState(() => {
    const known = knownHomeFollow.get() ?? empty;
    return { admitted: known, latest: known };
  });
  const admitted = useRef(visit.admitted);
  const entering = useRef(false);
  const entered = useRef(false);
  const manual = useRef<(() => void) | undefined>(undefined);
  const pull = useCallback(() => manual.current?.(), []);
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
  // Even with no ticket section on Home, so adding it later still stamps what came since.
  useEffect(keepSeenTickets, []);
  useEffect(() => {
    if (!reading) return;
    let active = true;
    let controller: AbortController | undefined;
    let stopHistory = () => {};
    let entry = 0;
    // Order ticket admissions after the initial read, including a pull during opening.
    let admission = Promise.resolve();
    const finishRead = () => {
      entering.current = false;
      if (pendingRefresh.current) {
        pendingRefresh.current = false;
        refresh();
      }
    };
    const admitSaved = async (turn: number, ticketsOnly = false) => {
      if (!active || turn !== entry || !sight.visible()) return;
      entering.current = true;
      try {
        const fresh = ticketsOnly
          ? await readHomeShows()
          : await readHomeFollowForVisit().catch(() => {
              appLog("warn", "WaveShows", "Calendar snapshot failed, reading tickets only");
              return readHomeShows();
            });
        if (!active || turn !== entry || !sight.visible()) return;
        const next = admitCalendar(admitted.current, fresh);
        admitted.current = next;
        setVisit((current) => ({
          admitted: next,
          latest: { ...next, releases: current.latest.releases },
        }));
        appLog(
          "info",
          "WaveShows",
          `Saved shows=${fresh.shows.length} admitted=${next.shows.length}`,
        );
      } catch {
        appLog("warn", "WaveShows", "Saved tickets read failed");
      } finally {
        if (active && turn === entry) finishRead();
      }
    };
    const queueTickets = (turn: number, ticketsOnly = false) => {
      if (active && turn === entry) admission = admission.then(() => admitSaved(turn, ticketsOnly));
    };
    manual.current = () => {
      const turn = entry;
      if (!sight.visible()) return;
      // Re-read even when another check already saved these tickets.
      void checkWeeklyShows(true).then(() => queueTickets(turn, true));
    };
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
      admission = readHomeFollowForVisit(opening ? undefined : previous)
        .then((known) => {
          if (!active || !sight.visible() || entry !== turn) return;
          if (opening) admitted.current = known;
          setVisit({ admitted: opening ? known : previous, latest: known });
          finishRead();
          void calendar?.then((changed) => {
            if (changed) queueTickets(turn);
          });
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
          if (!active || entry !== turn) return;
          appLog("warn", "WaveShows", "Opening snapshot failed, reading tickets only");
          finishRead();
          if (calendar) void calendar.then(() => queueTickets(turn, true));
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
      manual.current = undefined;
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
    states,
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
  const pullCalendar = enabled && currentFollowCountry() === "BR" ? pull : undefined;
  return useMemo(() => ({ ...kept, refresh, pullCalendar }), [kept, refresh, pullCalendar]);
};

const HomeFollowPresence = createContext(false);
/**
 * How many tickets Home had kept to draw as it opened, for its opening's estimate (#3443). It stays
 * as it was: tickets read later open their own room, and never render what reads this.
 */
const OpeningTickets = createContext(0);
export const useOpeningTickets = () => useContext(OpeningTickets);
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
  const [opening] = useState(
    () =>
      ticketsToDraw(
        value.showCards,
        new Map(value.follows.map((follow) => [follow.key, follow])),
        hiddenTickets.get(),
      ).length,
  );
  return createElement(
    HomeFollowPresence.Provider,
    { value: true },
    createElement(
      OpeningTickets.Provider,
      { value: opening },
      createElement(HomeFollowContext.Provider, { value }, children),
    ),
  );
}
export const useHomeFollowContext = () => useContext(HomeFollowContext);
export const useHomeFollow = () => {
  const value = useHomeFollowContext();
  if (value === null) throw new Error("Home follow cards need their provider");
  return value;
};
