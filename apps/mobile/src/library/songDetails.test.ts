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
/** Free turns come at once. */
let giving = false;
/** The cards opened and Now Playing's panels turned so far, and the page in sight. */
let cards = 0;
let panels = 0;
let page = "/library/songs";
const logged: unknown[][] = [];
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
      cards++;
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
    turn: () => new Promise<void>((resolve) => (giving ? resolve() : turns.push(resolve))),
    cards: () => cards,
    page: () => page,
    panels: () => panels,
    log: (...line: unknown[]) => logged.push(line),
  },
});
globalThis.fetch = () => {
  throw new Error("Song Details asked something online");
};

const [{ openSongDetails }, { listedDetails, prepareSongDetails, preparedFileSize }] =
  await loadWithStubs<[typeof import("./SongDetails.tsx"), typeof import("./songDetailsAhead.ts")]>(
    [import.meta.resolve("./SongDetails.tsx"), import.meta.resolve("./songDetailsAhead.ts")],
    {
      ...nativeStubs(),
      "@/localisation/localisation": stubModule(
        `export const currentLocalisation = () => globalThis.__details.localisation();
     export const useLocalisation = currentLocalisation;`,
      ),
      "@/overlay/overlay": stubModule(
        `export const openOverlay = options => globalThis.__details.open(options);
     export const cardsSoFar = () => globalThis.__details.cards();
     export const followUp = work => work();`,
      ),
      "@/log/appLog": stubModule(
        `export const appLog = (...line) => globalThis.__details.log(...line);`,
      ),
      "@/nowPlaying/pageInSight": stubModule(
        `export const pathInSight = () => globalThis.__details.page();`,
      ),
      "@/nowPlaying/panelsTurned": stubModule(
        `export const panelsSoFar = () => globalThis.__details.panels();`,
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
      "@/motion/Press": stubModule(`
        import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export const Press = ({children,...props}) => createElement("press", props, children);
      `),
      "@/lib/interactionCounts": stubModule(`export const countInteraction = () => {};`),
      "@/lib/backgroundWork": stubModule(
        `export const freeTurn = () => globalThis.__details.turn();`,
      ),
      "@/home/artistGenres": stubModule(`export const lookedUpProfileOf = () => undefined;`),
      "@/nowPlaying/leaveNowPlaying": stubModule(
        `export const leaveNowPlayingFor = open => { globalThis.__details.event("leave"); open(); };`,
      ),
      "expo-haptics": stubModule(`export const selectionAsync = async () => {};`),
      "@tabler/icons-react-native/IconChartBar": stubModule(`export default () => null;`),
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
      "./routes": stubModule(`
    export const openGenre = id => globalThis.__details.event("genre", id);
    export const openSongStats = song => globalThis.__details.event("stats", song);
  `),
      "./ReleaseDateSheet": stubModule(`
    export const openReleaseDate = song => globalThis.__details.event("date", song);
    export const shownReleaseDate = () => globalThis.__details.date();
  `),
    },
  );

const settle = () => act(async () => {});
/** Gives the free turns, those asked for and those to come, until [work] is done. */
const free = async (work: Promise<void>) => {
  giving = true;
  for (const turn of turns.splice(0)) turn();
  await work;
};
/** A read that answers when told to. */
const slowRead = () => {
  let give!: (read: SongDetailsRead) => void;
  answer = () => new Promise((resolve) => (give = resolve));
  return (read: SongDetailsRead) => give(read);
};

const PATH = "/storage/emulated/0/Music/Wave/Alright.flac";
const SONG = { title: "Alright", artist: "Unheard", trackId: 7 } as ReleaseDateSong;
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

const cardOf = (detailed: DetailedSong, { path = null as string | null, fixes = false } = {}) =>
  openSongDetails({
    detailed,
    release: SONG,
    path,
    fix: fixes ? () => events.push("fix") : null,
  });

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
  giving = false;
  logged.length = 0;
  likely = [];
  opened = null;
  language = "pt-BR";
  date = null;
  // Another song's menu: what an earlier test read is gone.
  answer = () => Promise.resolve({ ...READ, genres: [], copy: null });
  void prepareSongDetails({ trackId: -1 });
  await settle();
  reads = [];
  answer = () => Promise.resolve(READ);
});

test("Delete shares the pending details read and never borrows another song's file size", async () => {
  const give = slowRead();
  void prepareSongDetails({ trackId: 7 });
  const size = preparedFileSize(7);
  assert.equal(await preparedFileSize(8), undefined);
  give(READ);
  assert.equal(await size, 32_400_000);
  cardOf({ trackId: 7 });
  await settle();
  assert.deepEqual(reads, [{ trackId: 7 }]);
});

test("the menu's opening starts the reads, and a tap then opens the whole card at once", async () => {
  date = "2001-03-12";
  void prepareSongDetails({ trackId: 7 });
  assert.deepEqual(reads, [{ trackId: 7 }]);
  await settle();
  cardOf({ trackId: 7 }, { path: PATH, fixes: true });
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
    rows.map(({ props }) => props.label),
    ["Estatísticas", "Corrigir música"],
  );
});

test("a tap closes the card, then opens the genre's page, the date's editor, the stats or Fix Song", async () => {
  void prepareSongDetails({ trackId: 7 });
  await settle();
  cardOf({ trackId: 7 }, { path: PATH, fixes: true });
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
  assert.deepEqual(await after(rows[0]!.props.onPress), [
    "close",
    ["leave"],
    ["stats", { detailed: { trackId: 7 }, title: "Alright", artist: "Unheard" }],
  ]);
  assert.deepEqual(await after(rows[1]!.props.onPress), ["close", "fix"]);
});

test("Stats is offered for a song played, and not for one never played or whose plays aren't known", async () => {
  const offered = async () => (await draw()).rows.map(({ props }) => props.label);
  language = "en";
  cardOf(STREAM);
  await settle();
  assert.deepEqual(await offered(), ["Stats"]);
  answer = () => Promise.resolve({ ...READ, plays: 0 });
  cardOf(STREAM);
  await settle();
  assert.deepEqual(await offered(), []);
  answer = () => Promise.reject(new Error("Failed query"));
  cardOf(STREAM);
  await settle();
  assert.deepEqual(await offered(), []);
});

test("a value says its line to a screen reader, and only what opens something is a button", async () => {
  language = "en";
  void prepareSongDetails({ trackId: 7 });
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
  const give = slowRead();
  void prepareSongDetails({ trackId: 7 });
  cardOf({ trackId: 7 }, { path: PATH });
  assert.equal(opened, null);
  give(READ);
  await settle();
  assert.deepEqual(events, ["card"]);
  assert.equal(reads.length, 1);
  assert.ok((await draw()).words.includes("FLAC · 912 kbps · 32,4 MB"));
});

test("a tap waits no longer than the deadline, and a late read changes nothing on the open card", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const give = slowRead();
  void prepareSongDetails({ trackId: 7 });
  cardOf({ trackId: 7 }, { path: PATH });
  t.mock.timers.tick(99);
  await settle();
  assert.equal(opened, null);
  t.mock.timers.tick(1);
  await settle();
  // Plays not known yet are left out: "None" is for a song never played.
  const ready = ["Lançamento", "Adicionar", "Arquivo", "FLAC", "Music/Wave"];
  const { host, words } = await draw();
  assert.deepEqual(words, ready);
  await act(async () => give(READ));
  assert.deepEqual(events, ["card"]);
  assert.equal(
    wordsOf(host.root.findAllByType("words" as React.ElementType)[1]!.props.children),
    "Adicionar",
  );
});

test("nothing opens over what the listener opened while a tap waited", async () => {
  for (const moveOn of [
    () => cards++,
    () => (page = "/library/albums"),
    // Queue, Related or Lyrics, over the same Now Playing.
    () => panels++,
  ]) {
    const give = slowRead();
    void prepareSongDetails({ trackId: 7 });
    cardOf({ trackId: 7 });
    moveOn();
    give(READ);
    await settle();
    assert.deepEqual(events, []);
  }
});

test("two early taps open one card, the last one's", async () => {
  const gives: ((read: SongDetailsRead) => void)[] = [];
  answer = () => new Promise((resolve) => gives.push(resolve));
  cardOf({ trackId: 7 });
  cardOf(STREAM);
  for (const [at, give] of gives.entries()) give({ ...READ, plays: at + 1 });
  await settle();
  assert.deepEqual(events, ["card"]);
  assert.ok((await draw()).words.includes("2"));
});

test("a failed read still opens the card with what the menu knew, and is logged without the song", async () => {
  answer = () =>
    Promise.reject(new Error("Failed query: params: Alright", { cause: new TypeError("Alright") }));
  date = "1985";
  cardOf({ trackId: 7 }, { path: PATH });
  await settle();
  assert.deepEqual((await draw()).words, ["Lançamento", "1985", "Arquivo", "FLAC", "Music/Wave"]);
  assert.deepEqual(logged, [
    ["warn", "WaveLibrary", "Couldn't read a song's details: Error, TypeError"],
  ]);
});

test("a stream the Library has is read as both", async () => {
  const listed = listedDetails(STREAM.song, { id: 7 });
  assert.deepEqual(listed, { trackId: 7, song: STREAM.song });
  void prepareSongDetails(listed);
  await settle();
  cardOf(listed);
  assert.equal(reads.length, 1);
  // The Library's song alone is another read: the same plays, without the listed video's genre.
  void prepareSongDetails(listed);
  cardOf({ trackId: 7 });
  assert.equal(reads.length, 3);
});

test("a stream's release date is read ahead by the credit it's listed with, its file's another", async () => {
  warmed.length = 0;
  const listed = { ...STREAM.song, title: "Alright", artists: ["Unheard", "Guest"] };
  await free(prepareSongDetails(listedDetails(listed, { id: 7 })));
  assert.deepEqual(warmed, [releaseAnswerKey({ title: "Alright", artist: "Unheard & Guest" })]);
});

test("a genre worked out after the card opened shows the next time, never in the open card", async () => {
  answer = () => Promise.resolve({ ...READ, genres: [], plays: 0, file: null });
  likely = [{ name: "Trap", probable: true, genreId: 9 }];
  const work = prepareSongDetails(STREAM);
  await settle();
  cardOf(STREAM);
  const bare = ["Reproduções", "Nenhuma", "Lançamento", "Adicionar"];
  const { words, host } = await draw();
  assert.deepEqual(words, bare);
  // It waits for a free turn, off the tap's path, and asks nothing online (fetch throws).
  assert.deepEqual(worked, []);
  await act(() => free(work));
  assert.equal(worked.length, 1);
  assert.deepEqual(
    host.root
      .findAllByType("words" as React.ElementType)
      .map(({ props }) => wordsOf(props.children)),
    bare,
  );

  void prepareSongDetails(STREAM);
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
  const given = [prepareSongDetails(STREAM)];
  await settle();
  given.push(prepareSongDetails({ trackId: 7 }));
  answer = () => Promise.resolve(READ);
  void prepareSongDetails({ trackId: 8 });
  await settle();
  await free(Promise.all(given).then(() => undefined));
  assert.deepEqual(worked, []);
});
