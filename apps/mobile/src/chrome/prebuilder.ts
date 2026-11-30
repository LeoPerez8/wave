/**
 * Builds the bar's tabs and the fixed destinations ahead of their first tap (#1607), one per
 * quiet turn, as Core's `nextPrebuild` says. The ports keep it free of React Native, so a test
 * drives it; `prebuiltDestinations.ts` wires the app's.
 */
import { nextPrebuild, type Prebuild, type PrebuildState } from "@wave/core";

export interface PrebuilderPorts {
  /** What is built and open now; null while navigation isn't ready. */
  readonly state: () => PrebuildState | null;
  /** Runs [run] on the next quiet turn (#1593's gate, then a free turn); returns the cancel. */
  readonly turn: (run: () => void) => () => void;
  /** Hears the screen in front (or the bar) change; returns how to stop. */
  readonly routeChanged: (listener: () => void) => () => void;
  /** Builds [step] (in a transition): drops its routes, then preloads it. */
  readonly build: (step: Prebuild) => void;
}

const keyOf = (front: string, step: Prebuild): string =>
  `${front} ${step.kind === "tab" ? step.tab : step.route}`;

export const createPrebuilder = (ports: PrebuilderPorts) => ({
  /**
   * Starts building. The first step runs now, in the startup slot it was given; each later one
   * waits for a quiet turn, and once nothing is left, the next change of screen asks again.
   * Returns how to stop.
   */
  start: (): (() => void) => {
    let stopped = false;
    let cancelTurn: (() => void) | null = null;
    // A step asked on this screen whose build changed nothing (a preload not applied yet, or
    // refused) isn't asked again until the screen changes.
    const tried = new Set<string>();
    const ask = (): void => {
      if (stopped || cancelTurn !== null) return;
      cancelTurn = ports.turn(() => {
        cancelTurn = null;
        step();
      });
    };
    const step = (): void => {
      if (stopped) return;
      const state = ports.state();
      if (state === null) return;
      const next = nextPrebuild(state);
      if (next === null) return;
      const key = keyOf(state.front, next);
      if (tried.has(key)) return;
      tried.add(key);
      ports.build(next);
      ask();
    };
    const stopHearing = ports.routeChanged(() => {
      tried.clear();
      ask();
    });
    step();
    return () => {
      stopped = true;
      stopHearing();
      cancelTurn?.();
      cancelTurn = null;
    };
  },
});
