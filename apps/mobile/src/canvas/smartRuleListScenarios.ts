/**
 * Genre, Artist and Album rules in smart playlists (spec #2816, ticket #2819) on the canvas: the
 * list value card with and without a search, Album's card with each album's artist, and the
 * editor and page with long value lists shortened. They build on the rules scenarios' made-up
 * Library (`smartRulesScenarios.ts`), whose songs are filed here under seven made-up genres, in
 * the page's memory only.
 */
import type { SmartRules, SmartRulesId } from "@wave/core";

import type { UntargetedScenario } from "./scenarios";
import { button, listened, openPage, pause, scenario, strings } from "./smartRulesScenarios";

// not UI text: made-up genre tags, shown as the Library has them.
const GENRES = ["Natal", "Infantil", "MPB", "Rock", "Indie", "Samba", "Jazz"];

/** Files the Library's songs under [GENRES] in turn, by id. */
const genres = async (): Promise<void> => {
  await listened();
  const { canvasDatabase } = await import("./canvasDatabase");
  const { exec } = canvasDatabase();
  const values = GENRES.map(
    (name) => `('${name.toLowerCase()}', '${name}', '${name.toLowerCase()}')`,
  );
  exec(`INSERT OR IGNORE INTO genres (key, name, sort) VALUES ${values.join(", ")}`);
  const cases = GENRES.map((name, place) => `WHEN ${place} THEN '${name.toLowerCase()}'`);
  exec(`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE key = CASE tracks.id % ${GENRES.length}
    ${cases.join(" ")} END)`);
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  await pause(400);
};

// not UI text: the made-up Library's artists, as a rule keeps them.
const ARTISTS = [
  "Night Ferry",
  "Os Faróis",
  "The Neighbourly",
  "Polar Monkeys",
  "Luz de Março",
  "The Brass Keys",
];
// not UI text: a made-up album, as a rule keeps it.
const ALBUM = { title: "Night Ferry 1", artist: "Night Ferry" };

/** Never played without Natal and Infantil. */
const NO_CHRISTMAS: SmartRules = {
  match: "all",
  rules: [
    { field: "lastPlayed", op: "never", value: null },
    { field: "genre", op: "isNot", value: ["Natal", "Infantil"] },
  ],
  limit: { count: 50, keep: "random" },
};

/** Just arrived from six artists, or one album: a long list the row shortens. */
const ARTISTS_OR_ALBUM: SmartRules = {
  match: "any",
  rules: [
    { field: "artist", op: "is", value: ARTISTS },
    { field: "album", op: "is", value: [ALBUM] },
  ],
  limit: null,
};

/** Keeps [rules] for [id], as the editor's Save would. */
const keep = async (id: SmartRulesId, rules: SmartRules): Promise<void> => {
  const { saveSmartRules } = await import("@/madeForYou/smartRules");
  saveSmartRules(id, rules);
  await pause(300);
};

/** Opens [id]'s rules editor and waits for its live line. */
const openEditor = async (id: SmartRulesId): Promise<void> => {
  const { openSmartRules } = await import("@/madeForYou/routes");
  openSmartRules(id);
  await pause(1200);
};

/** Types [text] into the field screen readers call [label], as a keyboard would. */
const type = async (label: string, text: string): Promise<void> => {
  const field = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (field === null) throw new Error(`no field ${label}`);
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  field.focus();
  set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await pause(600);
};

export const SMART_RULE_LIST_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "smart-rules-genre",
    "Never played's Genre card: Não é chosen, the search, Natal and Infantil checked first, then the Library's genres with their songs.",
    async () => {
      await genres();
      await keep("never-played", NO_CHRISTMAS);
      await openEditor("never-played");
      (await button((await strings()).smartRules.fields.genre, "Genre")).click();
      await pause(800);
    },
  ),
  scenario(
    "smart-rules-artist-search",
    'Artist\'s card with a search: "os" narrows the artists to those it finds, the chosen still checked.',
    async () => {
      await genres();
      await keep("just-arrived", ARTISTS_OR_ALBUM);
      await openEditor("just-arrived");
      (await button((await strings()).smartRules.fields.artist, "Artist")).click();
      await pause(800);
      await type((await strings()).library.find.artists, "os");
    },
  ),
  scenario(
    "smart-rules-album",
    "Album's card: each album with its album artist and songs, Night Ferry 1 checked.",
    async () => {
      await genres();
      await keep("just-arrived", ARTISTS_OR_ALBUM);
      await openEditor("just-arrived");
      (await button((await strings()).smartRules.fields.album, "Album")).click();
      await pause(800);
    },
  ),
  scenario(
    "smart-rules-lists",
    "The editor with Qualquer uma: Artista é Night Ferry, Os Faróis e mais 4, and Álbum é Night Ferry 1.",
    async () => {
      await genres();
      await keep("just-arrived", ARTISTS_OR_ALBUM);
      await openEditor("just-arrived");
    },
  ),
  scenario(
    "smart-rules-genre-page",
    "Never played by its rules: the ✦ line reads Nunca tocada · gênero não é Natal, Infantil.",
    async () => {
      await genres();
      await keep("never-played", NO_CHRISTMAS);
      await openPage("never-played");
    },
  ),
];
