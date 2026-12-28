import type { Catalogue } from "@wave/core";
import type { MagicOpeningStatus } from "../playback/magicOpeningStatus.ts";

export function needsMagicDots(line: string) {
  return !/[.!?…](?: 😂)?$/u.test(line);
}

/** Draw without replacement. Even across two rounds the same line never follows itself. */
export function magicLines(
  text: Catalogue["playbackText"],
  phase: MagicOpeningStatus["phase"],
  title: string,
  artist: string,
  random = Math.random,
): () => string {
  const copy = phase === "search" ? text.magicSearchLines : text.magicRefineLines;
  const name = title.trim();
  const songs = name ? copy.song.map((line) => line(name)) : [copy.noTitle];
  const lines = [...songs, copy.act(artist.trim()), ...copy.generic];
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

// Family and slot identify the same sequence in both catalogues.
interface Opening {
  draws: number;
  joke: { family: string | undefined; slot: number; part: number } | null;
}

function openingLines(
  text: Text,
  title: string,
  artist: string,
  random: () => number,
  recent: string[],
  opening: Opening,
) {
  const general = {
    search: magicLines(text, "search", title, artist, random),
    refining: magicLines(text, "refining", title, artist, random),
  };
  const banter = text.magicBanter;
  const universal = [...banter.universal];
  if (artist.trim()) universal.push(text.magicFollows(artist.trim()));
  function jokeLines() {
    const joke = opening.joke;
    return joke?.family ? banter.families[joke.family]!.jokes[joke.slot]! : banter.gatecrashers;
  }
  let previous = opening.joke ? jokeLines()[opening.joke.part]! : "";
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
  function draw(phase: Phase, key: string | undefined, advance: boolean) {
    const family = key && Object.hasOwn(banter.families, key) ? banter.families[key] : undefined;
    // Roll once per generation, after the opener has had a chance to learn the seed.
    if (advance && ++opening.draws === 2 && random() < 0.15) {
      const matching =
        family?.jokes
          .map((_, slot) => ({ family: key, slot, id: `${key}:${slot}` }))
          .filter(({ id }) => !recent.includes(id)) ?? [];
      const joke = matching[Math.floor(random() * matching.length)] ?? {
        family: undefined,
        slot: 0,
        id: "gatecrashers",
      };
      const first = joke.family ? family!.jokes[joke.slot]![0]! : banter.gatecrashers[0]!;
      if (!recent.includes(joke.id) && previous !== first) {
        recent[0] = joke.id;
        opening.joke = { ...joke, part: -1 };
        seen.add(first);
      }
    }
    if (opening.joke) {
      const part = jokeLines()[++opening.joke.part];
      if (part !== undefined) {
        previous = part;
        return part;
      }
      opening.joke = null;
    }
    const roll = random();
    if (family && roll < 0.6) previous = pick(family.lines);
    else if (roll < 0.82) previous = general[phase]();
    else if (roll < 0.95) previous = pick(universal);
    else previous = pick(banter.rare);
    return previous;
  }
  return {
    opening,
    text,
    next: (phase: Phase, key?: string) => draw(phase, key, true),
    current: (phase: Phase, key?: string) => previous || draw(phase, key, opening.draws === 0),
  };
}

export function createMagicLines(random = Math.random) {
  const recent: string[] = [];
  const openings = new WeakMap<object, ReturnType<typeof openingLines>>();
  return {
    forOpening(token: object, text: Text, title: string, artist: string) {
      let draw = openings.get(token);
      if (draw?.text !== text) {
        // An opening, even one without a joke, ages the last three. Changing
        // language keeps both the roll and the place in a joke.
        if (!draw) {
          recent.unshift("");
          if (recent.length > 4) recent.pop();
        }
        draw = openingLines(
          text,
          title,
          artist,
          random,
          recent,
          draw?.opening ?? { draws: 0, joke: null },
        );
        openings.set(token, draw);
      }
      return draw;
    },
  };
}
