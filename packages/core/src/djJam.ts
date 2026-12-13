/**
 * DJ Jam's people (docs/spec.md, DJ Jam; spec #2118): DJ's mode, and in Jam
 * the grid of people to pick. You first, then the people Other orbits shows
 * in its order, then every other public profile with a fresh orbit by name;
 * a Jam takes 2 to 6 of them. DJ keeps its mode and Jam's selection on the
 * phone, beside its own memory (`DJ_REMEMBERED_SETTING`).
 */
import {
  OWNER_MEMBER_ID,
  OWNER_TASTE_MEMBER,
  type MagicTasteAccount,
  type MagicTasteMember,
} from "./magicQueue.ts";
import { otherOrbitsShown, type OtherOrbitsInput, type ServedOrbit } from "./otherOrbits.ts";
import { readStoredRecord } from "./storedJson.ts";

/** The fewest people a Jam takes, the owner counted. */
export const JAM_MIN_MEMBERS = 2;
/** The most people a Jam takes, the owner counted. */
export const JAM_MAX_MEMBERS = 6;

/** The owner's own tile in Jam's grid, by its id (`OWNER_MEMBER_ID`). */
export const JAM_OWNER = OWNER_MEMBER_ID;

/** What DJ's switch shows: its artist grid, or Jam's people. */
export type DjMode = "dj" | "jam";

/** A person in Jam's grid: the owner, or another account with their served summary. */
export type JamPerson =
  | { readonly id: typeof JAM_OWNER; readonly owner: true }
  | { readonly id: string; readonly owner: false; readonly orbit: ServedOrbit };

/** Jam's grid: the people to pick from, in order, and the ids picked, in the order they were. */
export interface JamGrid {
  readonly people: readonly JamPerson[];
  readonly picked: readonly string[];
}

/** The owner's tile. */
const OWNER_PERSON: JamPerson = { id: JAM_OWNER, owner: true };

/**
 * Jam's people from what Other orbits is worked out from ([input]): You
 * first, then those Other orbits would show (`otherOrbitsShown`) in its
 * order, the chosen first, then the others by name. Anyone Other orbits
 * wouldn't show (private, under 9 orbit songs, older than 14 days) is left out.
 */
export const jamPeople = (input: OtherOrbitsInput): readonly JamPerson[] => [
  OWNER_PERSON,
  ...otherOrbitsShown(input).edit.flatMap((entry): JamPerson[] =>
    entry.available && entry.served !== null
      ? [{ id: entry.accountId, owner: false, orbit: entry.served }]
      : [],
  ),
];

/** [picked] kept to [people]: each once, someone no longer in the grid dropped, at most 6. */
const keptPicks = (people: readonly JamPerson[], picked: readonly string[]): readonly string[] => {
  const ids = new Set(people.map((person) => person.id));
  return [...new Set(picked)].filter((id) => ids.has(id)).slice(0, JAM_MAX_MEMBERS);
};

/**
 * Jam's grid as DJ opens it: [people], with the [remembered] selection
 * (`DjJamRemembered.picked`) kept to who is still served.
 */
export const jamOpened = (
  people: readonly JamPerson[],
  remembered: readonly string[],
): JamGrid => ({
  people,
  picked: keptPicks(people, remembered),
});

/** A change to Jam's grid: a tap on a person, or the people served again. */
export type JamAction =
  | { readonly type: "toggle"; readonly id: string }
  | { readonly type: "served"; readonly people: readonly JamPerson[] };

/** Whether [id] can be picked now: in the grid, and the Jam not full already. */
const pickable = (grid: JamGrid, id: string): boolean =>
  grid.people.some((person) => person.id === id) && grid.picked.length < JAM_MAX_MEMBERS;

/**
 * [grid] after [action]: a tap picks a person (last in the selection) or
 * unpicks one, and never picks past 6; people served again keep the
 * selection of those still served.
 */
export const jamReduce = (grid: JamGrid, action: JamAction): JamGrid => {
  if (action.type === "served") return jamOpened(action.people, grid.picked);
  if (grid.picked.includes(action.id))
    return { ...grid, picked: grid.picked.filter((id) => id !== action.id) };
  return pickable(grid, action.id) ? { ...grid, picked: [...grid.picked, action.id] } : grid;
};

/**
 * The selection to remember after a tap on [id] in [grid], from the one
 * [remembered] (`DjJamRemembered.picked`). Once the served people are known
 * ([loaded]), it's the grid's selection after the tap, so whoever is no longer
 * served is dropped. Until then (a first run, the kept summaries cleared) the
 * grid lacks people still served, and the remembered ones it lacks are kept
 * in their places; a pick that would make more than 6 counting them is no pick.
 */
export const jamTapped = (input: {
  readonly remembered: readonly string[];
  readonly grid: JamGrid;
  readonly id: string;
  readonly loaded: boolean;
}): readonly string[] => {
  const { remembered, grid, id, loaded } = input;
  const next = jamReduce(grid, { type: "toggle", id }).picked;
  if (loaded) return next;
  const inGrid = new Set(grid.people.map((person) => person.id));
  const kept = remembered.filter((picked) => !inGrid.has(picked) || next.includes(picked));
  const added = next.filter((picked) => !kept.includes(picked));
  return kept.length + added.length > JAM_MAX_MEMBERS ? remembered : [...kept, ...added];
};

/** A person's tile as Jam's grid draws it. */
export interface JamTile {
  readonly person: JamPerson;
  readonly selected: boolean;
  /** Dimmed: the Jam has 6 people and this one isn't among them. */
  readonly dimmed: boolean;
}

/** What Jam's screen shows. */
export interface JamView {
  readonly tiles: readonly JamTile[];
  /** Your selection: the people picked, in the order they were. */
  readonly selection: readonly JamPerson[];
  /** Whether Play can start a Jam: 2 to 6 people picked. */
  readonly canPlay: boolean;
  /** Whether "Pick 2 to 6 people" shows: fewer than 2 picked. */
  readonly pickMore: boolean;
  /** Whether the line saying nobody has shared their orbit shows: You alone in the grid. */
  readonly nobody: boolean;
}

/** What Jam's screen shows for [grid]. */
export const jamView = (grid: JamGrid): JamView => {
  const full = grid.picked.length >= JAM_MAX_MEMBERS;
  const byId = new Map(grid.people.map((person) => [person.id, person]));
  return {
    tiles: grid.people.map((person) => {
      const selected = grid.picked.includes(person.id);
      return { person, selected, dimmed: full && !selected };
    }),
    selection: grid.picked.flatMap((id) => byId.get(id) ?? []),
    canPlay: grid.picked.length >= JAM_MIN_MEMBERS && grid.picked.length <= JAM_MAX_MEMBERS,
    pickMore: grid.picked.length < JAM_MIN_MEMBERS,
    nobody: grid.people.every((person) => person.owner),
  };
};

/** [person] as a Magic Queue's taste member, with the summary the session starts from. */
const tasteMember = (person: JamPerson): MagicTasteMember =>
  person.owner
    ? OWNER_TASTE_MEMBER
    : ({
        accountId: person.orbit.accountId,
        name: person.orbit.name,
        photo: person.orbit.photo,
        summary: person.orbit.summary,
      } satisfies MagicTasteAccount);

/**
 * The taste members a Jam of [grid] starts with, in selection order
 * (`MagicSession.tasteMembers`); null while Play can't start one.
 */
export const jamTasteMembers = (grid: JamGrid): readonly MagicTasteMember[] | null => {
  const view = jamView(grid);
  return view.canPlay ? view.selection.map(tasteMember) : null;
};

/** Where DJ's mode and Jam's selection are kept, on this device only (not synced). */
export const DJ_JAM_SETTING = "dj.jam";

/** DJ's mode and Jam's selection as kept. */
export interface DjJamRemembered {
  readonly mode: DjMode;
  /** The ids picked, in order (`JAM_OWNER` for the owner). */
  readonly picked: readonly string[];
}

/** DJ as it first opens: in DJ, with You picked for a Jam. */
export const DEFAULT_DJ_JAM: DjJamRemembered = { mode: "dj", picked: [JAM_OWNER] };

/**
 * DJ's mode and Jam's selection kept on the phone ([stored], null for none):
 * nothing stored, or what can't be read, is DJ with You picked; ids that
 * aren't text are left out, each kept once.
 */
export const readDjJamRemembered = (stored: string | null): DjJamRemembered => {
  const { mode, picked } = readStoredRecord(stored);
  if (stored === null || !Array.isArray(picked)) return DEFAULT_DJ_JAM;
  return {
    mode: mode === "jam" ? "jam" : "dj",
    picked: [
      ...new Set(picked.filter((id: unknown): id is string => typeof id === "string" && id !== "")),
    ],
  };
};

/** What to keep for [remembered]: nothing for DJ's first state. */
export const storedDjJamRemembered = (remembered: DjJamRemembered): string | null =>
  remembered.mode === DEFAULT_DJ_JAM.mode &&
  remembered.picked.length === 1 &&
  remembered.picked[0] === JAM_OWNER
    ? null
    : JSON.stringify({ version: 1, mode: remembered.mode, picked: remembered.picked });
