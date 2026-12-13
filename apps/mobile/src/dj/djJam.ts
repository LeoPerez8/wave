/**
 * DJ Jam (docs/spec.md, DJ Jam; spec #2118): DJ's mode and Jam's selection,
 * kept on this phone (not synced) beside DJ's own memory, so DJ reopens in
 * the mode it was left in. The grid's order, bounds and Play's state are
 * Core's (`jamPeople`, `jamReduce`, `jamView`).
 */
import {
  DJ_JAM_SETTING,
  djCardJam,
  jamOpened,
  jamPeople,
  jamTapped,
  jamView,
  readDjJamRemembered,
  storedDjJamRemembered,
  type DjCardJam,
  type DjJamRemembered,
  type DjMode,
  type JamGrid,
  type JamView,
  type ServedOrbit,
} from "@wave/core";
import { useCallback, useMemo } from "react";

import { useOtherOrbitsSources } from "@/home/otherOrbitsStore";
import { persistedSetting } from "@/lib/persistedSetting";
import { useWaveSignedIn } from "@/sync/waveSignedIn";

export const djJamRemembered = persistedSetting<DjJamRemembered>({
  key: DJ_JAM_SETTING,
  read: readDjJamRemembered,
  write: storedDjJamRemembered,
  equals: (a, b) => storedDjJamRemembered(a) === storedDjJamRemembered(b),
});

/** Puts DJ in [mode]; the next opening of DJ starts there. */
export const setDjMode = (mode: DjMode): void =>
  djJamRemembered.set({ ...djJamRemembered.get(), mode });

/**
 * DJ's mode as it shows: Jam only while signed in to a Wave account, which
 * the switch needs; DJ otherwise, whatever was left.
 */
export const useDjMode = (): { readonly mode: DjMode; readonly switchable: boolean } => {
  const signedIn = useWaveSignedIn() === true;
  const { mode } = djJamRemembered.useValue();
  return { mode: signedIn ? mode : "dj", switchable: signedIn };
};

/** Jam's people from [chosen] and [served], as of now. */
const peopleNow = (chosen: readonly string[], served: readonly ServedOrbit[]) =>
  // The service never serves the account's own orbit, so nothing needs leaving out here.
  jamPeople({ chosen, served, self: "", now: Date.now() });

/**
 * Jam's grid: the people served now (Other orbits' kept summaries) with the
 * remembered selection, what it shows, and a tap's change, kept at once.
 * Before any summaries are kept, a tap keeps the remembered people the grid
 * can't show yet (Core's `jamTapped`).
 */
export const useJamGrid = (): {
  readonly grid: JamGrid;
  readonly view: JamView;
  readonly toggle: (id: string) => void;
} => {
  const { chosen, served, loaded } = useOtherOrbitsSources();
  const { picked } = djJamRemembered.useValue();
  const people = useMemo(() => peopleNow(chosen, served), [chosen, served]);
  const grid = useMemo(() => jamOpened(people, picked), [people, picked]);
  const view = useMemo(() => jamView(grid), [grid]);
  const toggle = useCallback(
    (id: string) => {
      const remembered = djJamRemembered.get();
      djJamRemembered.set({
        ...remembered,
        picked: jamTapped({ remembered: remembered.picked, grid, id, loaded }),
      });
    },
    [grid, loaded],
  );
  return { grid, view, toggle };
};

/**
 * Home's DJ card in the mode DJ was left in (Core's `djCardJam`): the Jam of
 * the remembered selection, kept to who is served now, or null when the card
 * is DJ's.
 */
export const useDjCardJam = (): DjCardJam | null => {
  const { mode } = useDjMode();
  const { chosen, served } = useOtherOrbitsSources();
  const { picked } = djJamRemembered.useValue();
  // In DJ mode the card is DJ's whatever the selection: no grid to work out.
  return useMemo(
    () => (mode === "jam" ? djCardJam(mode, jamOpened(peopleNow(chosen, served), picked)) : null),
    [mode, chosen, served, picked],
  );
};
