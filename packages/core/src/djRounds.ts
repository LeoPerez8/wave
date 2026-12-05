/**
 * The DJ's rounds (docs/spec.md, DJ): a DJ session plays its selected artists
 * in turn. Each round turns to every selected artist once, in a shuffled
 * order, so none repeats before every one has played; after each round,
 * Artist variety adds neighbours' turns (Low none, Close one every other
 * round, Medium one, Wide one and two in alternation, High two).
 * This is how every DJ session plays; nothing turns it off.
 */
import type { DjVariety } from "./djSettings.ts";
import { isRecord } from "./storedJson.ts";
import type { RandomSource } from "./weightedPick.ts";

/** How many neighbours' turns follow each round, by Artist variety. */
export const DJ_ROUND_NEIGHBOURS: { readonly [K in DjVariety]: number } = {
  low: 0,
  close: 0.5,
  medium: 1,
  wide: 1.5,
  high: 2,
};

/**
 * A turn of a DJ session: a selected artist's (their Magic Queue key,
 * `magicArtistKey`), or null for a neighbour's, which a song by an artist
 * nobody selected takes.
 */
export type DjTurn = string | null;

/** Where a DJ session stands in its rounds: plain JSON saved with the session. */
export interface DjRound {
  /** The selected artists still to play this round, in its shuffled order. */
  readonly left: readonly string[];
  /** The neighbours' turns still due before the next round; a half turn waits for the next one. */
  readonly neighbours: number;
  /** The artist the last turn went to, whom the next round doesn't start with; null for none. */
  readonly last: string | null;
}

/** [items] in a random order ([random]), the first not [avoid] when another can lead. */
const shuffled = (
  items: readonly string[],
  random: RandomSource,
  avoid: string | null,
): string[] => {
  const order = [...items];
  for (let at = order.length - 1; at > 0; at--) {
    const swap = Math.min(at, Math.floor(Math.max(0, random()) * (at + 1)));
    [order[at], order[swap]] = [order[swap]!, order[at]!];
  }
  if (order.length > 1 && order[0] === avoid) [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
};

/**
 * The next [size] turns of a DJ session over the [selected] artists (Magic
 * Queue keys), from where [round] left them (null before the first), and
 * where they leave the rounds. A round turns to every selected artist once,
 * shuffled with [random], and is followed by Artist variety's neighbours'
 * turns ([variety], `DJ_ROUND_NEIGHBOURS`). A new round never starts with
 * the artist the last one ended with while another can.
 */
export const djRoundTurns = (
  selected: readonly string[],
  round: DjRound | null,
  variety: DjVariety,
  size: number,
  random: RandomSource,
): { readonly turns: DjTurn[]; readonly round: DjRound } => {
  const artists = [...new Set(selected)];
  let left = [...(round?.left ?? [])];
  let neighbours = round?.neighbours ?? 0;
  let last = round?.last ?? null;
  const turns: DjTurn[] = [];
  while (turns.length < size && artists.length > 0) {
    if (left.length > 0) {
      last = left.shift()!;
      turns.push(last);
      if (left.length === 0) neighbours += DJ_ROUND_NEIGHBOURS[variety];
    } else if (neighbours >= 1) {
      turns.push(null);
      neighbours -= 1;
    } else left = shuffled(artists, random, last);
  }
  return { turns, round: { left, neighbours, last } };
};

/**
 * [round] with [turns] a batch couldn't hold given back, ahead of what's
 * left: a selected artist's turn first in line, a neighbour's due again.
 */
export const djRoundGivenBack = (round: DjRound, turns: readonly DjTurn[]): DjRound =>
  turns.length === 0
    ? round
    : {
        ...round,
        left: [...turns.filter((turn): turn is string => turn !== null), ...round.left],
        neighbours: round.neighbours + turns.filter((turn) => turn === null).length,
      };

/** The turns a DJ session's batch [batch] holds, planned as its radios were drawn. */
export interface DjBatchTurns {
  readonly batch: number;
  readonly turns: readonly DjTurn[];
}

const isTurns = (value: unknown): value is readonly DjTurn[] =>
  Array.isArray(value) && value.every((turn) => turn === null || typeof turn === "string");

/** A saved `DjRound`, or null for anything that isn't one. */
export const parseDjRound = (value: unknown): DjRound | null =>
  isRecord(value) &&
  Array.isArray(value["left"]) &&
  value["left"].every((artist) => typeof artist === "string") &&
  typeof value["neighbours"] === "number" &&
  Number.isFinite(value["neighbours"]) &&
  value["neighbours"] >= 0 &&
  (value["last"] === null || typeof value["last"] === "string")
    ? {
        left: value["left"] as readonly string[],
        neighbours: value["neighbours"],
        last: value["last"],
      }
    : null;

/** Saved `DjBatchTurns`, or null for anything that isn't. */
export const parseDjBatchTurns = (value: unknown): DjBatchTurns | null =>
  isRecord(value) &&
  typeof value["batch"] === "number" &&
  Number.isInteger(value["batch"]) &&
  isTurns(value["turns"])
    ? { batch: value["batch"], turns: value["turns"] }
    : null;
