/**
 * Listening now in Other orbits (spec #2134), as a canvas proposal (mock A):
 * the last song each person started, as the service would serve it, kept in
 * memory only. The canvas fills it from a scenario; nothing reads the service
 * yet, and the line's decisions move to Core's `otherOrbitsShown` when the spec
 * is built.
 */
import { useSyncExternalStore } from "react";

/** A person's last start: the song, and when it started by the service's clock. */
export type ListeningRow = {
  readonly accountId: string;
  readonly title: string;
  readonly credit: string;
  readonly startedAt: number;
  readonly durationMs: number;
};

/** What a carousel head's line says: listening, listened [minutes] ago, or nothing. */
export type ListeningLine =
  | { readonly kind: "listening"; readonly row: ListeningRow }
  | { readonly kind: "listened"; readonly row: ListeningRow; readonly minutes: number };

type Kept = { readonly rows: ReadonlyMap<string, ListeningRow>; readonly serviceNow: number };

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

let kept: Kept = { rows: new Map(), serviceNow: 0 };
const listeners = new Set<() => void>();

/** Keeps [rows] as served at [serviceNow]. */
export const keepListening = (rows: readonly ListeningRow[], serviceNow: number): void => {
  kept = { rows: new Map(rows.map((row) => [row.accountId, row])), serviceNow };
  for (const listener of listeners) listener();
};

/** [row]'s line at [now]: listening until its length has passed, listened for up to 1 hour. */
export const listeningLine = (row: ListeningRow | undefined, now: number): ListeningLine | null => {
  if (row === undefined) return null;
  const since = now - row.startedAt;
  if (since < 0 || since >= HOUR) return null;
  if (since < row.durationMs) return { kind: "listening", row };
  return { kind: "listened", row, minutes: Math.floor(since / MINUTE) };
};

const RANK = { listening: 0, listened: 1 } as const;

/** [orbits] with the listening first, then the listened, then the rest in their order. */
export const byListening = <T extends { readonly accountId: string }>(
  orbits: readonly T[],
  lines: ReadonlyMap<string, ListeningLine | null>,
): T[] =>
  orbits
    .map((orbit, place) => ({ orbit, place, line: lines.get(orbit.accountId) ?? null }))
    .sort(
      (a, b) =>
        (a.line === null ? 2 : RANK[a.line.kind]) - (b.line === null ? 2 : RANK[b.line.kind]) ||
        a.place - b.place,
    )
    .map(({ orbit }) => orbit);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Each kept person's line, by account id, at the service's time. */
export const useListeningLines = (): ReadonlyMap<string, ListeningLine | null> => {
  const { rows, serviceNow } = useSyncExternalStore(subscribe, () => kept);
  const lines = new Map<string, ListeningLine | null>();
  for (const [accountId, row] of rows) lines.set(accountId, listeningLine(row, serviceNow));
  return lines;
};
