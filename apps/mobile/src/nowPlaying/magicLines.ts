import type { Catalogue } from "@wave/core";
import type { MagicOpeningStatus } from "../playback/magicOpeningStatus.ts";

/** Draw without replacement. Even across two rounds the same line never follows itself. */
export function magicLines(
  text: Catalogue["playbackText"],
  phase: MagicOpeningStatus["phase"],
  title: string,
  artist: string,
  random = Math.random,
): () => string {
  const copy = phase === "search" ? text.magicSearchLines : text.magicRefineLines;
  const lines = [copy.song(title), copy.act(artist), ...copy.generic];
  let remaining: string[] = [];
  let last: string | undefined;
  return () => {
    if (!remaining.length) remaining = [...lines];
    let index = Math.floor(random() * remaining.length);
    if (remaining[index] === last) index = (index + 1) % remaining.length;
    last = remaining.splice(index, 1)[0]!;
    return last;
  };
}

type Text = Catalogue["playbackText"];
type Phase = MagicOpeningStatus["phase"];

function openingLines(
  text: Text,
  title: string,
  artist: string,
  random: () => number,
  recent: string[],
  allowJoke: boolean,
) {
  const general = {
    search: magicLines(text, "search", title, artist, random),
    refining: magicLines(text, "refining", title, artist, random),
  };
  const banter = text.magicBanter;
  const universal = [...banter.universal];
  if (artist) universal.push(text.magicFollows(artist));
  let previous = "";
  const seen = new Set<string>();
  function pick(lines: readonly string[]) {
    let fresh = lines.filter((line) => !seen.has(line));
    if (!fresh.length) {
      for (const line of lines) seen.delete(line);
      fresh = lines.filter((line) => line !== previous);
    }
    const line = fresh[Math.floor(random() * fresh.length)]!;
    seen.add(line);
    return line;
  }
  let pending: string[] = [];
  let draws = 0;
  function next(phase: Phase, key?: string) {
    const family = key && Object.hasOwn(banter.families, key) ? banter.families[key] : undefined;
    // Roll once per generation, after the opener has had a chance to learn the seed.
    if (++draws === 2 && allowJoke && random() < 0.15) {
      const matching = family?.jokes.filter((joke) => !recent.includes(joke[0]!)) ?? [];
      const joke = matching[Math.floor(random() * matching.length)] ?? banter.gatecrashers;
      if (!recent.includes(joke[0]!) && previous !== joke[0]) {
        recent[0] = joke[0]!;
        pending = [...joke];
        seen.add(joke[0]!);
      }
    }
    const part = pending.shift();
    if (part !== undefined) {
      previous = part;
      return part;
    }
    const roll = random();
    previous =
      family && roll < 0.6 ? pick(family.lines) : roll < 0.82 ? general[phase]() : pick(universal);
    return previous;
  }
  return { text, next, current: (phase: Phase, key?: string) => previous || next(phase, key) };
}

export function createMagicLines(random = Math.random) {
  const recent: string[] = [];
  const openings = new WeakMap<object, ReturnType<typeof openingLines>>();
  return {
    forOpening(token: object, text: Text, title: string, artist: string) {
      let draw = openings.get(token);
      if (draw?.text !== text) {
        // An opening, even one without a joke, ages the last three. Changing
        // language starts fresh copy but never gives a second roll.
        if (!draw) {
          recent.unshift("");
          if (recent.length > 4) recent.pop();
        }
        draw = openingLines(text, title, artist, random, recent, !draw);
        openings.set(token, draw);
      }
      return draw;
    },
  };
}
