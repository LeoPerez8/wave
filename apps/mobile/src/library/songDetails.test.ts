import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { act, create } from "react-test-renderer";
import { catalogueOf, releaseAnswerKey, type AppLanguage, type SongDetailGenre } from "@wave/core";
import type { DetailedSong, SongDetailsRead } from "@wave/client/songDetails";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { ReleaseDateSong } from "./releaseSong.ts";

/** What the card did, in order. */
let events: unknown[] = [];
let reads: DetailedSong[] = [];
let worked: unknown[] = [];
let answer: (song: DetailedSong) => Promise<SongDetailsRead>;
let likely: readonly SongDetailGenre[] = [];
/** Resolves the free turns asked for so far. */
let turns: (() => void)[] = [];
let opened: { label: string; render: (close: () => void) => React.ReactElement } | null = null;
/** The release answers read ahead. */
const warmed: string[] = [];
let language: AppLanguage = "pt-BR";
let date: string | null = null;
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __details: {
    open: (options: NonNullable<typeof opened>) => {
      events.push("card");
      opened = options;
    },
    event: (...event: unknown[]) => events.push(event),
    localisation: () => ({ language, strings: catalogueOf(language) }),
    store: {
      songDetails: (song: DetailedSong) => {
        reads.push(song);
        return answer(song);
      },
      likelyGenres: (...of: unknown[]) => {
        worked.push(of);
        return Promise.resolve(likely);
      },
    },
    date: () => date,
    warmed,
    turn: () => new Promise<void>((resolve) => turns.push(resolve)),
  },
});
globalThis.fetch = () => {
  throw new Error("Song Details asked something online");
};

const [{ openSongDetails }, { prepareSongDetails }] = await loadWithStubs<
  [typeof import("./SongDetails.tsx"), typeof import("./songDetailsAhead.ts")]
>([import.meta.resolve("./SongDetails.tsx"), import.meta.resolve("./songDetailsAhead.ts")], {
  ...nativeStubs(),
  "@/localisation/localisation": stubModule(
    `export const currentLocalisation = () => globalThis.__details.localisation();
     export const useLocalisation = currentLocalisation;`,
  ),
  "@/overlay/overlay": stubModule(
    `export const openOverlay = options => globalThis.__details.open(options);
     export const followUp = work => work();`,
  ),
  "@/overlay/MenuRow": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const MenuRow = props => createElement("menuRow", props);
  `),
  "@/catalog/CatalogLine": stubModule(`export const CatalogLine = () => null;`),
  "@/catalog/grid": stubModule(`export const CELL = 8, grid = { row: 56 };`),
  "@/catalog/Hairline": stubModule(`export const Hairline = () => null;`),
  "@/motion/pressedRect": stubModule(`export const pressedRect = () => undefined;`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#888";`),
  "@/lib/interactionCounts": stubModule(`export const countInteraction = () => {};`),
  "@/lib/backgroundWork": stubModule(`export const freeTurn = () => globalThis.__details.turn();`),
  "@/home/artistGenres": stubModule(`export const lookedUpProfileOf = () => undefined;`),
  "@/nowPlaying/leaveNowPlaying": stubModule(
    `export const leaveNowPlayingFor = open => { globalThis.__details.event("leave"); open(); };`,
  ),
  "expo-haptics": stubModule(`export const selectionAsync = async () => {};`),
  "@tabler/icons-react-native/IconChevronRight": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export default () => createElement("chevron");
  `),
  "@/components/Text": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Text = ({ children }) => createElement("words", null, children);
  `),
  "./LibraryStore": stubModule(
    `export const LibraryStore = { use: run => run(globalThis.__details.store) };`,
  ),
  "./releaseAnswers": stubModule(
    `export const releaseAnswers = { warm: async keys => { globalThis.__details.warmed.push(...keys); return true; } };`,
  ),
  "./runtime": stubModule(`export const appRuntime = { runPromise: read => read };`),
  "./routes": stubModule(`export const openGenre = id => globalThis.__details.event("genre", id);`),
  "./ReleaseDateSheet": stubModule(`
    export const openReleaseDate = song => globalThis.__details.event("date", song);
    export const shownReleaseDate = () => globalThis.__details.date();
  `),
});

const settle = () => act(async () => {});
/** Gives every free turn asked for, until none is. */
const free = async () => {
  for (let i = 0; i < 6; i++) {
    for (const turn of turns.splice(0)) turn();
    // The shipped labels are a module of their own, loaded once.
    await new Promise((resolve) => setTimeout(resolve, i === 0 ? 50 : 0));
  }
};

const PATH = "/storage/emulated/0/Music/Wave/Alright.flac";
const SONG = { title: "Alright", trackId: 7 } as ReleaseDateSong;
const READ: SongDetailsRead = {
  genres: [
    { name: "Rock", probable: false, genreId: 3 },
    { name: "Nu Metal", probable: true, genreId: null },
  ],
  plays: 42,
  lastPlayedAt: null,
  file: { path: PATH, bitrateKbps: 912, sizeBytes: 32_400_000 },
  copy: {
    recording: { title: "Alright", credit: "Unheard", album: null, durationMs: 200_000 },
    year: null,
  },
};
const STREAM = {
  song: {
    videoId: "abc",
    title: "Fresh",
    artists: ["Unheard"],
    album: null,
    durationMs: 1,
    artworkUrl: null,
  },
} satisfies DetailedSong;

const cardOf = (
  detailed: DetailedSong,
  { path = null as string | null, edits = ["releaseDate"] as ("fixSong" | "releaseDate")[] } = {},
) => openSongDetails({ detailed, release: SONG, path, edits, fix: () => events.push("fix") });

const wordsOf = (children: React.ReactNode): string =>
  [children]
    .flat(9)
    .map((child) =>
      typeof child === "string"
        ? child
        : child && typeof child === "object" && "props" in child
          ? wordsOf((child.props as { children?: React.ReactNode }).children)
          : "",
    )
    .join("");

/** The card as drawn: its words, and the values and rows a tap runs. */
const draw = async () => {
  let host!: ReturnType<typeof create>;
  await act(() => {
    host = create(opened!.render(() => events.push("close")));
  });
  const words = host.root
    .findAll(
      (node) =>
        (node.type as unknown) === "words" &&
        // A note is inside its value's words.
        (node.parent?.parent?.type as unknown) !== "words",
    )
    .map((node) => wordsOf(node.props.children));
  const pressables = host.root.findAll(
    (node) =>
      typeof node.type === "string" &&
      node.props.accessibilityRole === "button" &&
      typeof node.props.onPress === "function",
  );
  const rows = host.root.findAllByType("menuRow" as React.ElementType);
  return { host, words, pressables, rows };
};

beforeEach(async () => {
  events = [];
  reads = [];
  worked = [];
  turns = [];
  likely = [];
  opened = null;
  language = "pt-BR";
  date = null;
  // Another song's menu: what an earlier test read is gone.
  answer = () => Promise.resolve({ ...READ, genres: [], copy: null });
  prepareSongDetails({ trackId: -1 });
  await settle();
  reads = [];
  answer = () => Promise.resolve(READ);
});

test("the menu's opening starts the reads, and a tap then opens the whole card at once", async () => {
  date = "2001-03-12";
  prepareSongDetails({ trackId: 7 });
  assert.deepEqual(reads, [{ trackId: 7 }]);
  await settle();
  cardOf({ trackId: 7 }, { path: PATH, edits: ["fixSong", "releaseDate"] });
  // Its kept release date was read ahead too.
  assert.ok(warmed.includes(releaseAnswerKey({ title: "Alright", artist: "Unheard" })));
  // Opened within the tap, and nothing read again.
  assert.equal(opened!.label, "Detalhes da música");
  assert.equal(reads.length, 1);
  const { words, rows } = await draw();
  assert.deepEqual(words, [
    "Gênero",
    "Rock",
    "Nu Metal (provável)",
    "Família",
    "Metal (provável)",
    "Reproduções",
    "42",
    "Lançamento",
    "12 de março de 2001",
    "Arquivo",
    "FLAC · 912 kbps · 32,4 MB",
    "Music/Wave",
  ]);
  assert.deepEqual(
    rows.map(({ props }) => [props.action, props.label]),
    [["fixSong", "Corrigir música"]],
  );
});

test("a tap closes the card, then opens the genre's page, the date's editor or Fix Song", async () => {
  prepareSongDetails({ trackId: 7 });
  await settle();
  cardOf({ trackId: 7 }, { path: PATH, edits: ["fixSong", "releaseDate"] });
  const { pressables, rows } = await draw();
  // Nu Metal has no page here: plain text.
  assert.deepEqual(
    pressables.map(({ props }) => props.accessibilityLabel),
    ["Gênero, Rock", "Lançamento, Adicionar"],
  );
  const after = async (press: () => void) => {
    events = [];
    await act(press);
    return events;
  };
  assert.deepEqual(await after(pressables[0]!.props.onPress), ["close", ["leave"], ["genre", 3]]);
  assert.deepEqual(await after(pressables[1]!.props.onPress), ["close", ["date", SONG]]);
  assert.deepEqual(await after(rows[0]!.props.onPress), ["close", "fix"]);
});

test("a value says its line to a screen reader, and only what opens something is a button", async () => {
  language = "en";
  prepareSongDetails({ trackId: 7 });
  await settle();
  cardOf({ trackId: 7 });
  const { host } = await draw();
  const said = host.root
    .findAll((node) => typeof node.type === "string" && node.props.accessibilityLabel !== undefined)
    .map(({ props }) => [props.accessibilityLabel, props.accessibilityRole ?? null]);
  assert.deepEqual(said, [
    ["Genre, Rock", "button"],
    ["Genre, Nu Metal (probable)", null],
    ["Family, Metal (probable)", null],
    ["Plays, 42", null],
    ["Released, Add", "button"],
  ]);
});

test("a tap before the reads answer waits for them, then opens the whole card once", async () => {
  let give!: (read: SongDetailsRead) => void;
  answer = () => new Promise((resolve) => (give = resolve));
  prepareSongDetails({ trackId: 7 });
  cardOf({ trackId: 7 }, { path: PATH });
  assert.equal(opened, null);
  give(READ);
  await settle();
  assert.deepEqual(events, ["card"]);
  assert.equal(reads.length, 1);
  assert.ok((await draw()).words.includes("FLAC · 912 kbps · 32,4 MB"));
});

test("a failed read still opens the card, with what the menu knew", async () => {
  answer = () => Promise.reject(new Error("busy"));
  date = "1985";
  cardOf({ trackId: 7 }, { path: PATH });
  await settle();
  assert.deepEqual((await draw()).words, [
    "Reproduções",
    "Nenhuma",
    "Lançamento",
    "1985",
    "Arquivo",
    "FLAC",
    "Music/Wave",
  ]);
});

test("a genre worked out after the card opened shows the next time, never in the open card", async () => {
  answer = () => Promise.resolve({ ...READ, genres: [], plays: 0, file: null });
  likely = [{ name: "Trap", probable: true, genreId: 9 }];
  prepareSongDetails(STREAM);
  await settle();
  cardOf(STREAM);
  const bare = ["Reproduções", "Nenhuma", "Lançamento", "Adicionar"];
  const { words, host } = await draw();
  assert.deepEqual(words, bare);
  // It waits for a free turn, off the tap's path, and asks nothing online (fetch throws).
  assert.deepEqual(worked, []);
  await act(free);
  assert.equal(worked.length, 1);
  assert.deepEqual(
    host.root
      .findAllByType("words" as React.ElementType)
      .map(({ props }) => wordsOf(props.children)),
    bare,
  );

  prepareSongDetails(STREAM);
  await settle();
  cardOf(STREAM);
  assert.deepEqual((await draw()).words, [
    "Gênero",
    "Trap (provável)",
    "Família",
    "Hip-Hop (provável)",
    ...bare,
  ]);
});

test("another song's menu gives up the genre being worked out", async () => {
  answer = () => Promise.resolve({ ...READ, genres: [] });
  prepareSongDetails(STREAM);
  await settle();
  prepareSongDetails({ trackId: 7 });
  answer = () => Promise.resolve(READ);
  prepareSongDetails({ trackId: 8 });
  await settle();
  await free();
  assert.deepEqual(worked, []);
});
