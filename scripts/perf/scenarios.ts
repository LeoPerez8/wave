// The scenarios the release runner plays on the phone (docs/performance/README.md lists
// them with what each measures). A scenario starts from a fresh launch, runs its setup
// unmeasured, then repeats its steps; each step is one measured window.
import type { Target } from "./device.ts";
import type { Expect } from "./metrics.ts";

export type Action =
  | { readonly kind: "tap"; readonly target: Target }
  /** Back-to-back taps, no wait between them (rapid tab taps). */
  | { readonly kind: "taps"; readonly targets: readonly Target[] }
  /**
   * Actions [gapMs] apart, with nothing looked up or waited for between them: a listener who goes
   * on before the screen the first one opens has filled. All their targets are found before the
   * first, so a place on the next screen is given from one on this screen (`drag`).
   */
  | { readonly kind: "sequence"; readonly gapMs: number; readonly actions: readonly Action[] }
  /**
   * A quick swipe (`input swipe`) across the middle of the screen, clear of the
   * floating chrome, that lets the list fling on: "up" moves the finger up, so
   * the content scrolls on towards its end.
   */
  | { readonly kind: "fling"; readonly direction: "up" | "down" }
  /** The system back key. It has no touch to measure from, so only setup and teardown use it. */
  | { readonly kind: "back" }
  /** Shares the fixture's playlist link to Wave, as a share sheet would. */
  | { readonly kind: "share" }
  /** A cold launch, timed by `am start -W`. */
  | { readonly kind: "launch" }
  /**
   * Home, then Wave again from its launcher intent while its process lives: a
   * warm launch. [awayMs]: how long it stays on Home first (the run's settle
   * time when unset).
   */
  | { readonly kind: "resume"; readonly awayMs?: number }
  /** Nothing: a window that watches the app on its own (an import filling). */
  | { readonly kind: "idle" }
  /**
   * The screen turned off (`KEYCODE_SLEEP`) for the step's window, then on again
   * and unlocked. The app's threads' wake-ups are read on either side of the
   * window; the step's frames and renders are the return's, its `away:` renders
   * the window's.
   */
  | { readonly kind: "screenOff" }
  /**
   * A finger dragged in a straight line (`input swipe`), [from] and [to] in dp
   * from [target]'s centre, taking [durationMs].
   */
  | {
      readonly kind: "drag";
      readonly target: Target;
      readonly from: Point;
      readonly to: Point;
      readonly durationMs: number;
    }
  /**
   * Types [text] into the focused field (`input text`): key events, so no touch
   * to measure from; the step names the mark it measures from instead.
   */
  | { readonly kind: "type"; readonly text: string }
  /**
   * A finger held still on [target] for [durationMs] (`input swipe` to the same point): a
   * long press, past Wave's hold delay (500 ms by default), so the row's menu opens.
   */
  | { readonly kind: "hold"; readonly target: Target; readonly durationMs: number }
  /**
   * A finger put down on [target] ([belowDp] dp under its centre), moved straight down to
   * [edgeDp] dp above the screen's bottom edge, held there [holdMs] and lifted
   * (`input motionevent`): a drag-select that runs the list's edge auto-scroll (#2415).
   */
  | {
      readonly kind: "edgeDrag";
      readonly target: Target;
      readonly belowDp?: number;
      readonly edgeDp: number;
      readonly holdMs: number;
    };

/** A position in dp; x grows right, y down. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Step {
  /** What the step measures, the third part of its summary key ("tab", "push", "pop"…). */
  readonly measure: string;
  /** Unmeasured actions just before the step's own (Home's menu, opened for the Settings in it). */
  readonly before?: readonly Action[];
  readonly action: Action;
  /** The mark that means the step's response is on screen. */
  readonly expect?: Expect;
  /** Require fresh accessibility evidence after the measurement window, even on warm-ups. */
  readonly verify?: Target;
  /** Which touch latencies count from; "last" for a burst of taps. */
  readonly anchor?: "first" | "last";
  /** For an action with no touch (typing): the mark latencies count from, its first occurrence. */
  readonly from?: Expect;
  /** How long the step's window stays open; the run's window when unset. */
  readonly windowMs?: number;
  /** Marks timed from the touch besides the response (`phasesMs`). */
  readonly phases?: readonly string[];
}

/** What the scenarios read from the fixture (scripts/perf/fixture.json). */
export interface ScenarioConfig {
  /** The tab bar's tabs to cycle through, by label, Home first; Search stays out of it. */
  readonly tabs: readonly string[];
  /**
   * The artist push-artist opens, by name as Library › Artists shows it on its
   * first screen; null when the fixture names none.
   */
  readonly artist: string | null;
  /** The playlist push-playlist opens, visible on Library › Playlists without scrolling. */
  readonly playlist: string | null;
  /** An album reference-taps opens, on Library › Albums' first screen; unset skips it. */
  readonly album?: string | null;
  /**
   * An artist outside the Library on [artist]'s Similar artists row, whose YT Music page
   * reference-taps opens; unset skips it.
   */
  readonly ytArtist?: string | null;
  /** A song on Library › Songs' first screen, by the start of its row's label, that hold-song holds. */
  readonly song?: string | null;
  /**
   * A card on Home's first screen, by the start of its label (its title), that hold-home-card
   * holds (#2239, #2246, #2258).
   */
  readonly homeCard?: string | null;
  /** An item on the Library tab's first screen, by the start of its label, that hold-library-row holds. */
  readonly libraryRow?: string | null;
}

export interface Scenario {
  readonly name: string;
  readonly summary: string;
  /** Launch the app fresh before every iteration instead of once per scenario. */
  readonly coldEachIteration?: boolean;
  /** Unmeasured actions after the launch, before the iterations. */
  readonly setup?: readonly Action[] | ((config: ScenarioConfig) => readonly Action[]);
  /** Unmeasured actions after each iteration's steps. */
  readonly teardown?: readonly Action[];
  readonly steps: (config: ScenarioConfig) => readonly Step[];
  readonly iterations: number;
  /** Unrecorded iterations first, which also find the targets. */
  readonly warmup: number;
  /** Needs the fixture's playlist link. */
  readonly needsImportLink?: boolean;
  /** Needs the fixture's artist. */
  readonly needsArtist?: boolean;
  /** Needs the fixture's playlist name. */
  readonly needsPlaylist?: boolean;
  /** Needs the fixture's song (`--song`). */
  readonly needsSong?: boolean;
  /** Needs the fixture's Home card (`--home-card`). */
  readonly needsHomeCard?: boolean;
  /** Needs the fixture's Library item (`--library-row`). */
  readonly needsLibraryRow?: boolean;
  /** Part of the glass comparison (#316), run with `--scenario glass`, not with `all`. */
  readonly glass?: boolean;
  /** Not part of `all` (it takes minutes): run it by name. */
  readonly byName?: boolean;
  /**
   * Changes nothing Wave holds (no play, skip, queue, import, search history or setting) and
   * needs no cold launch, so a read-only run on a phone with a real user's data may play it (#1550).
   */
  readonly readOnly?: boolean;
  /**
   * Retained memory read this many times, spread over the iterations: once
   * before the first measured one, the last after the final one (#318's
   * growth check). Unset: once, at the end.
   */
  readonly memorySamples?: number;
}

/** Longer than Wave's 60 s rescan interval (`RESCAN_ON_RETURN_AFTER_MS` in library/runtime.ts). */
const PAST_RESCAN_INTERVAL_MS = 65_000;

const tab = (label: string): Target => ({ desc: label });

/** The Settings gear on Home's title line (#1932; Home's ⋯ menu held it before, #1696). */
const SETTINGS: Target = { desc: "Settings" };
/** Settings' last row, which opens Version History (#1709, #1893). */
const ABOUT_WAVE: Action = { kind: "tap", target: { text: "About Wave" } };
/** Settings from Home: its gear. */
const OPEN_SETTINGS: readonly Action[] = [{ kind: "tap", target: SETTINGS }];
/** Settings › Library's row on Settings, and Library Health's on Settings › Library (#2436). */
const SETTINGS_LIBRARY: Target = { text: "Library" };
const LIBRARY_HEALTH: Target = { text: "Library Health" };
/** Library Health from Home: Settings, then Settings › Library, then its Library Health row. */
const OPEN_LIBRARY_HEALTH: readonly Action[] = [
  ...OPEN_SETTINGS,
  { kind: "tap", target: SETTINGS_LIBRARY },
  { kind: "tap", target: LIBRARY_HEALTH },
];
/** A Library Health row, by its name: its label goes on with the count and where the fix comes from. */
const healthRow = (name: string): Target => ({ descPrefix: `${name}, ` });

/** The language Wave's UI is in on the phone, which the targets' labels follow. */
export type Locale = "en" | "pt-BR";

/** The scenarios' English labels as Core's pt-BR catalogue words them (packages/core/src/catalogue). */
const PT_BR: Readonly<Record<string, string>> = {
  Home: "Início",
  Library: "Biblioteca",
  Settings: "Ajustes",
  Select: "Selecionar",
  Back: "Voltar",
  "See all": "Ver tudo",
  Albums: "Álbuns",
  Songs: "Músicas",
  Artists: "Artistas",
  Appearance: "Aparência",
  "Home options": "Opções do Início",
  "About Wave": "Sobre o Wave",
  Favorites: "Favoritas",
  "Library Health": "Saúde da biblioteca",
  "No Lyrics": "Sem letra",
  Duplicates: "Duplicadas",
  "Map of hours": "Mapa de horas",
  Discovery: "Descoberta",
  "Plays by decade": "Reproduções por década",
  "Taste and Library": "Gosto e biblioteca",
};

/** [target] with its label in [locale]; a name that isn't UI text (a song, a playlist) stays. */
export const localTarget = (target: Target, locale: Locale): Target => {
  if (locale === "en") return target;
  const local = (label: string): string => PT_BR[label] ?? label;
  if ("desc" in target) return { desc: local(target.desc) };
  if ("text" in target) return { text: local(target.text) };
  // A row's label that goes on after its name (Library Health's "No Lyrics, 2,000, …").
  if ("descPrefix" in target && target.descPrefix.endsWith(", "))
    return { descPrefix: `${local(target.descPrefix.slice(0, -2))}, ` };
  return target;
};

/** What search-typing types: four keystrokes, each narrowing the last one's results. */
const SEARCH_TYPED = "love";
/** Unique to the dated seed, so the ordinary reference playlist cannot stand in for it. */
export const RELEASE_PLAYLIST = "A Date Archive";
const route: Expect = { mark: "route" };

/**
 * The Now Playing sheet's phases (#305): the step JavaScript took for the
 * touch, its spring assigned, its phase listeners done, and its first motion
 * on the UI thread (as JavaScript heard of it; the mark's detail says how
 * late, in ms).
 */
const SHEET_PHASES = [
  "nowPlaying.step",
  "nowPlaying.spring",
  "nowPlaying.notified",
  "nowPlaying.motion",
] as const;

const OPEN_NOW_PLAYING: Step = {
  measure: "open",
  action: { kind: "tap", target: { descPrefix: "Now playing:" } },
  expect: { mark: "nowPlaying.shown" },
  phases: SHEET_PHASES,
};

const CLOSE_NOW_PLAYING: Step = {
  measure: "close",
  action: { kind: "tap", target: { desc: "Close Now Playing" } },
  expect: { mark: "nowPlaying.hidden" },
  phases: SHEET_PHASES,
};

/**
 * Push [target], then tap the header's Back: one measured step each. A tap, not
 * the system back key, so the step has a touch to measure from.
 */
const pushPop = (target: Target, before?: readonly Action[]): readonly Step[] => [
  {
    measure: "push",
    ...(before === undefined ? {} : { before }),
    action: { kind: "tap", target },
    expect: route,
  },
  { measure: "pop", action: { kind: "tap", target: { desc: "Back" } }, expect: route },
];

/** Stats from Home: flung to its end, where Stats has the only See all in sight (#2691). */
const flung = (direction: "up" | "down", times: number): readonly Action[] =>
  Array.from({ length: times }, (): Action => ({ kind: "fling", direction }));
const HOME_END = flung("up", 14);
const OPEN_STATS: Target = { desc: "See all" };

/** A fling on towards the content's end, then one back: the content scrolls under the glass. */
const flings: readonly Step[] = [
  { measure: "fling-up", action: { kind: "fling", direction: "up" } },
  { measure: "fling-down", action: { kind: "fling", direction: "down" } },
];

const drag = (target: Target, from: Point, to: Point, durationMs: number): Action => ({
  kind: "drag",
  target,
  from,
  to,
  durationMs,
});

const SCRUBBER: Target = { desc: "Playback position" };
/**
 * Up Next's handles are hidden from accessibility, so drags start from the
 * first row's Remove button: the handle is the next 48 dp cell to its right.
 */
const FIRST_REMOVE: Target = { descPrefix: "Remove " };
const HANDLE: Point = { x: 48, y: 0 };
/** Up Next rows are 56 dp tall. */
const THREE_ROWS_DOWN: Point = { x: 48, y: 3 * 56 };

/**
 * A screen-off window: long enough for a once-a-minute batch (Wave account
 * sync's play ends) to show in a per-minute rate.
 */
const SCREEN_OFF_MS = 5 * 60_000;

const SCREEN_OFF: Step = {
  measure: "screen-off",
  action: { kind: "screenOff" },
  windowMs: SCREEN_OFF_MS,
};

/** Now Playing open, playing: the soaks' music. The fixture leaves the player paused. */
const OPEN_AND_PLAY: readonly Action[] = [
  { kind: "tap", target: { descPrefix: "Now playing:" } },
  { kind: "tap", target: { desc: "Play" } },
];

/** Ten tab changes away from Home and back, cycling through [tabs]. */
const tabCycleLabels = (tabs: readonly string[], count: number): string[] =>
  Array.from({ length: count }, (_, i) => tabs[(i + 1) % tabs.length] ?? "Home");
const tabCycle = (tabs: readonly string[], count: number): Target[] =>
  tabCycleLabels(tabs, count).map(tab);

/**
 * What a tab switch's time goes to (#304), besides the route mark: React done
 * with the switch (`tab.commit`, detail `<tab> first|warm`) and the shown tab
 * laid out (`tab.layout`; none when showing it changes no layout). The frames
 * after them are native work: attaching the tab's views, layout and drawing.
 */
const TAB_PHASES = ["tab.commit", "tab.layout"] as const;

/** A tab tap, measured to its route mark and its phases. */
const tabStep = (measure: string, target: Target): Step => ({
  measure,
  action: { kind: "tap", target },
  expect: route,
  phases: TAB_PHASES,
});

/** Prefixes a step's measure with the place it's on, so one scenario keeps its pages apart. */
function named(place: string, step: Step): Step;
function named(place: string, steps: readonly Step[]): Step[];
function named(place: string, step: Step | readonly Step[]): Step | Step[] {
  if ("measure" in step) return { ...step, measure: `${place}-${step.measure}` };
  return step.map((one) => named(place, one));
}

const QUEUE_VISIBLE: Expect = { mark: "visible", detail: "queue" };

/** Library › Songs, from the Library tab. */
const OPEN_SONGS: readonly Action[] = [
  { kind: "tap", target: tab("Library") },
  { kind: "tap", target: { text: "Songs" } },
];

/** [song]'s row held until its menu opens, then the menu's Select: selection mode with it checked. */
const selectSong = (song: string): readonly Action[] => [
  { kind: "hold", target: { descPrefix: song }, durationMs: 800 },
  { kind: "tap", target: { desc: "Expand menu" } },
  { kind: "tap", target: { text: "Select" } },
];

/** The menu's or the selection bar's Add to Playlist (#2415). */
const ADD_TO_PLAYLIST: Target = { desc: "Add to Playlist" };

/**
 * Add to Playlist's card opened (#2415): timed from the tap to its first frame (#1599's 50 ms),
 * with the playlists' marks (#2409) as a phase, so they show whether they come a frame later or
 * hold the card up. A build without the marks has no phase.
 */
const addToPlaylistCard = (before: readonly Action[]): Step => ({
  measure: "card",
  before,
  action: { kind: "tap", target: ADD_TO_PLAYLIST },
  phases: ["addToPlaylist.marks"],
});

/** Stats' two cards (#2959): a label goes on with the card's fact once it is read. */
const TASTE_CARD: Target = { descPrefix: "Taste and Library, " };
const SONGS_CARD: Target = { descPrefix: "Songs, " };
/** The decades' chart, on Taste and Library: a tap at its middle opens the bar there. */
const DECADES_CHART: Target = { descPrefix: "Plays by decade, " };

const STATS_PAGES: Scenario = {
  name: "push-stats-pages",
  readOnly: true,
  byName: true,
  summary:
    "From Stats, its cards' pages (Taste and Library, a decade's songs from it, Songs), then at its end the top genre, Habits and Discovery, each and back (#2914).",
  setup: [...HOME_END, { kind: "tap", target: OPEN_STATS }],
  steps: () => {
    const [taste, leaveTaste] = named("taste", pushPop(TASTE_CARD, flung("down", 4)));
    return [
      taste!,
      ...named("decade", pushPop(DECADES_CHART)),
      leaveTaste!,
      ...named("songs", pushPop(SONGS_CARD)),
      ...named("genre", pushPop({ descPrefix: "#1, " }, flung("up", 4))),
      ...named("habits", pushPop({ descPrefix: "Map of hours, " })),
      ...named("discovery", pushPop({ descPrefix: "Discovery, " })),
    ];
  },
  iterations: 10,
  warmup: 1,
};

/** From Home's See all to the middle of Stats' first card, on the 411 dp wide emulator. */
const CARD_FROM_SEE_ALL: Point = { x: -270, y: 345 };
/** What a listener takes to go on once Stats is up, its cards still being read. */
const STRAIGHT_ON_MS = 500;

/** Stats, then its Taste and Library card before the card has its fact, and back. */
const TASTE_STRAIGHT: readonly Step[] = [
  {
    measure: "taste-push",
    action: {
      kind: "sequence",
      gapMs: STRAIGHT_ON_MS,
      actions: [
        { kind: "tap", target: OPEN_STATS },
        drag(OPEN_STATS, CARD_FROM_SEE_ALL, CARD_FROM_SEE_ALL, 40),
      ],
    },
    expect: route,
    anchor: "last",
  },
  { measure: "taste-pop", action: { kind: "tap", target: { desc: "Back" } }, expect: route },
];

/** Stats scrolled slowly past its cards as soon as it is up, then flung to its end. */
const scrollStats = (measure: string): readonly Step[] => [
  {
    measure,
    action: {
      kind: "sequence",
      gapMs: STRAIGHT_ON_MS,
      actions: [
        { kind: "tap", target: OPEN_STATS },
        drag(OPEN_STATS, { x: -100, y: 345 }, { x: -100, y: 0 }, 1_000),
        ...flung("up", 2),
      ],
    },
  },
  {
    measure: `${measure}-pop`,
    action: { kind: "tap", target: { desc: "Back" } },
    expect: route,
  },
];

const SONG_STATS: Scenario = {
  name: "push-song-stats",
  readOnly: true,
  byName: true,
  summary:
    "Library › Songs: the fixture's song held, Song Details in its menu, then Stats on the card, and back (#2914). The song needs a play.",
  setup: OPEN_SONGS,
  steps: ({ song }) =>
    pushPop({ desc: "Stats" }, [
      { kind: "hold", target: { descPrefix: song ?? "" }, durationMs: 800 },
      { kind: "tap", target: { desc: "Expand menu" } },
      { kind: "tap", target: { desc: "Song Details" } },
    ]),
  iterations: 10,
  warmup: 1,
  needsSong: true,
};

/** Each open on a fresh process, with no warm-up open before it: a cold launch, so not read-only. */
const FIRST_OPENS = {
  coldEachIteration: true,
  readOnly: false,
  iterations: 5,
  warmup: 0,
} as const;

export const SCENARIOS: readonly Scenario[] = [
  {
    name: "startup",
    summary: "Cold launch: am start -W times, startup frames, then retained memory once idle.",
    coldEachIteration: true,
    steps: () => [{ measure: "cold", action: { kind: "launch" } }],
    iterations: 5,
    warmup: 0,
  },
  {
    name: "warm-start",
    summary: "Home, then Wave again with its process alive: am start -W times of a warm launch.",
    steps: () => [{ measure: "warm", action: { kind: "resume" } }],
    iterations: 5,
    warmup: 1,
  },
  {
    name: "rescan-return",
    summary:
      "Home for 65 s, past Wave's rescan interval, then Wave again (am start -W) and a tab tapped while the rescan, sync and any import start (#315).",
    steps: ({ tabs }) => [
      {
        measure: "return",
        action: { kind: "resume", awayMs: PAST_RESCAN_INTERVAL_MS },
        windowMs: 1_500,
      },
      tabStep("tab", tab(tabs[1] ?? "Library")),
    ],
    teardown: [{ kind: "tap", target: { desc: "Home" } }],
    iterations: 3,
    warmup: 1,
    byName: true,
  },
  {
    name: "tab-first",
    summary: "The first visit to each of the fixture's tabs after a launch: the tab is built.",
    coldEachIteration: true,
    steps: ({ tabs }) => tabs.slice(1).map((label) => tabStep("first", tab(label))),
    iterations: 5,
    warmup: 1,
  },
  {
    name: "tab-switch",
    readOnly: true,
    summary: "Ten tab changes across the fixture's tabs, one tap at a time: warm visits.",
    steps: ({ tabs }) => tabCycle(tabs, 10).map((target) => tabStep("tab", target)),
    iterations: 3,
    warmup: 1,
  },
  {
    name: "rapid-tabs",
    summary:
      "Ten tab taps back to back; latencies count from the last tap to the tabs settling on it.",
    steps: ({ tabs }) => {
      const labels = tabCycleLabels(tabs, 10);
      return [
        {
          measure: "burst",
          action: { kind: "taps", targets: labels.map(tab) },
          // `tab.settled` (detail: the tab's label) comes once no switch is on its way
          // and the tab on screen is the one tapped last.
          expect: { mark: "tab.settled", detail: labels[labels.length - 1] ?? "Home" },
          anchor: "last",
          windowMs: 4_000,
        },
      ];
    },
    iterations: 5,
    warmup: 1,
  },
  {
    name: "push-settings",
    readOnly: true,
    summary: "Home's Settings gear › Settings and back.",
    steps: () => pushPop(SETTINGS),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-library",
    readOnly: true,
    summary: "Library › Albums and back.",
    setup: [{ kind: "tap", target: tab("Library") }],
    steps: () => pushPop({ text: "Albums" }),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-tracklist",
    readOnly: true,
    summary:
      "Library › Songs (the whole Library as a Track list), until its first rows are on screen, and back.",
    setup: [{ kind: "tap", target: tab("Library") }],
    steps: () => [
      {
        measure: "push",
        action: { kind: "tap", target: { text: "Songs" } },
        expect: { mark: "songs.rows" },
      },
      { measure: "pop", action: { kind: "tap", target: { desc: "Back" } }, expect: route },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-favorites",
    readOnly: true,
    byName: true,
    summary:
      "Library › Favorites in its saved sort (seed.ts --favorites-sort), to its first rows, and back (#2407).",
    setup: [{ kind: "tap", target: tab("Library") }],
    steps: () => pushPop({ text: "Favorites" }),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "scroll-favorites",
    readOnly: true,
    byName: true,
    summary:
      "Flings on Library › Favorites in its saved sort: under Last played its rows and group heads (#2407).",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Favorites" } },
    ],
    steps: () => flings,
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-artist",
    summary:
      "Library › Artists › the fixture's artist, until its page's songs are on screen, and back.",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Artists" } },
    ],
    steps: ({ artist }) => [
      {
        measure: "push",
        action: { kind: "tap", target: { text: artist ?? "" } },
        expect: { mark: "artist.page" },
      },
      { measure: "pop", action: { kind: "tap", target: { desc: "Back" } }, expect: route },
    ],
    iterations: 10,
    warmup: 1,
    needsArtist: true,
  },
  {
    name: "push-playlist",
    readOnly: true,
    summary: "Library › Playlists › the named playlist and back, including while an import fills.",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Playlists" } },
    ],
    steps: ({ playlist }) => pushPop({ text: playlist ?? "" }),
    iterations: 10,
    warmup: 1,
    needsPlaylist: true,
  },
  {
    name: "push-playlists",
    readOnly: true,
    byName: true,
    summary: "Library › Playlists and back (#2691): its rows and their covers.",
    setup: [{ kind: "tap", target: tab("Library") }],
    steps: () => pushPop({ text: "Playlists" }),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-stats",
    readOnly: true,
    byName: true,
    summary:
      "Stats and back (#2691), from Home flung to its end, where Stats has the only See all in sight.",
    setup: HOME_END,
    steps: () => pushPop(OPEN_STATS),
    iterations: 10,
    warmup: 1,
  },
  STATS_PAGES,
  {
    ...STATS_PAGES,
    name: "push-stats-pages-first",
    summary: "push-stats-pages' first opens after a launch: a page keeps what it read (#2914).",
    ...FIRST_OPENS,
  },
  {
    name: "push-stats-first",
    byName: true,
    summary: "push-stats' first open after a launch (#2914).",
    setup: HOME_END,
    steps: () => pushPop(OPEN_STATS),
    ...FIRST_OPENS,
  },
  {
    name: "push-taste-straight",
    byName: true,
    summary:
      "After a launch, Stats and then its Taste and Library card before the card has filled (#2914). Placed for the emulator's screen.",
    setup: HOME_END,
    steps: () => TASTE_STRAIGHT,
    ...FIRST_OPENS,
  },
  {
    name: "scroll-stats-cards",
    byName: true,
    summary:
      "After a launch, Stats scrolled while its cards and charts are first read, then again with all of them read (#2914).",
    setup: HOME_END,
    steps: () => [...scrollStats("reading"), ...scrollStats("read")],
    ...FIRST_OPENS,
  },
  SONG_STATS,
  {
    ...SONG_STATS,
    name: "push-song-stats-first",
    summary: "push-song-stats' first open after a launch (#2914).",
    ...FIRST_OPENS,
  },
  {
    name: "playlists-visits",
    byName: true,
    summary:
      "The Playlists tab after a launch, then again from Home (#2724). On data where it was never opened, iteration 1's first visit is the one with no cover composed yet.",
    coldEachIteration: true,
    steps: () => [
      tabStep("first", tab("Playlists")),
      tabStep("leave", tab("Home")),
      tabStep("again", tab("Playlists")),
    ],
    iterations: 3,
    warmup: 0,
  },
  {
    name: "push-release-playlist",
    byName: true,
    summary:
      "Open the 1,000-song release-date seed after a fresh launch. Route latency excludes late date updates; inspect the trace too.",
    coldEachIteration: true,
    setup: [{ kind: "tap", target: tab("Playlists") }],
    steps: () =>
      pushPop({ text: RELEASE_PLAYLIST }).map((step) =>
        step.measure === "push" ? { ...step, phases: ["playlist.releaseAll"] } : step,
      ),
    iterations: 3,
    warmup: 0,
  },
  {
    name: "push-appearance",
    readOnly: true,
    byName: true,
    summary: "Settings › Appearance and back (#1550's push on the weak phone).",
    setup: OPEN_SETTINGS,
    steps: () => pushPop({ text: "Appearance" }),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-settings-library",
    readOnly: true,
    byName: true,
    summary:
      "Settings › Library and back: its Library Health row reads the count in memory (#2436).",
    setup: OPEN_SETTINGS,
    steps: () => pushPop(SETTINGS_LIBRARY),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-library-health",
    readOnly: true,
    byName: true,
    summary:
      "Settings › Library › Library Health and back, drawn from the count in memory (#2436).",
    setup: [...OPEN_SETTINGS, { kind: "tap", target: SETTINGS_LIBRARY }],
    steps: () => pushPop(LIBRARY_HEALTH),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-health-list",
    readOnly: true,
    byName: true,
    summary: "Library Health › No Lyrics (every song of a seed without --lyrics) and back (#2436).",
    setup: OPEN_LIBRARY_HEALTH,
    steps: () => pushPop(healthRow("No Lyrics")),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "push-health-duplicates",
    readOnly: true,
    byName: true,
    summary: "Library Health › Duplicates (seed.ts --duplicates) and back (#2436).",
    setup: OPEN_LIBRARY_HEALTH,
    steps: () => pushPop(healthRow("Duplicates")),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "scroll-health-list",
    readOnly: true,
    byName: true,
    summary: "Flings on Library Health › No Lyrics, a list of the whole seed (#2436).",
    setup: [...OPEN_LIBRARY_HEALTH, { kind: "tap", target: healthRow("No Lyrics") }],
    steps: () => flings,
    iterations: 10,
    warmup: 1,
  },
  {
    name: "select-playlist",
    byName: true,
    summary: "Hold the named playlist, select it and exit selection mode.",
    setup: [{ kind: "tap", target: tab("Playlists") }],
    steps: ({ playlist }) => [
      {
        measure: "menu",
        action: { kind: "hold", target: { text: playlist ?? "" }, durationMs: 800 },
      },
      {
        measure: "select",
        action: { kind: "tap", target: { text: "Select" } },
        from: { mark: "playlist.command" },
        expect: { mark: "playlist.selected" },
      },
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsPlaylist: true,
  },
  {
    name: "hold-playlist",
    readOnly: true,
    byName: true,
    summary: "Hold a visible playlist on the Playlists tab and dismiss its menu with Back.",
    setup: [{ kind: "tap", target: tab("Playlists") }],
    steps: ({ playlist }) => [
      {
        measure: "menu",
        action: { kind: "hold", target: { text: playlist ?? "" }, durationMs: 800 },
      },
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsPlaylist: true,
  },
  {
    name: "hold-song",
    readOnly: true,
    byName: true,
    summary:
      "Library › Songs: the fixture's song held until its menu opens, then the back key closes it (#1550).",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Songs" } },
    ],
    steps: ({ song }) => [
      {
        measure: "menu",
        action: { kind: "hold", target: { descPrefix: song ?? "" }, durationMs: 800 },
      },
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsSong: true,
  },
  {
    name: "hold-home-card",
    readOnly: true,
    byName: true,
    summary:
      "Home: the fixture's card (a followed artist's release on the seed) held until its menu opens, then the back key closes it (#2239, #2246).",
    setup: [{ kind: "tap", target: tab("Home") }],
    steps: ({ homeCard }) => [
      {
        measure: "menu",
        action: { kind: "hold", target: { descPrefix: homeCard ?? "" }, durationMs: 800 },
      },
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsHomeCard: true,
  },
  {
    name: "hold-library-row",
    readOnly: true,
    byName: true,
    summary:
      "The Library tab: the fixture's item held until its menu opens, then the back key closes it (#2239, #2246).",
    setup: [{ kind: "tap", target: tab("Library") }],
    steps: ({ libraryRow }) => [
      {
        measure: "menu",
        action: { kind: "hold", target: { descPrefix: libraryRow ?? "" }, durationMs: 800 },
      },
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsLibraryRow: true,
  },
  {
    name: "add-to-playlist-song",
    readOnly: true,
    byName: true,
    summary:
      "Library › Songs: the fixture's song held, then Add to Playlist in its menu; the card's open and its marks (#2415).",
    setup: OPEN_SONGS,
    steps: ({ song }) => [
      addToPlaylistCard([{ kind: "hold", target: { descPrefix: song ?? "" }, durationMs: 800 }]),
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsSong: true,
  },
  {
    name: "add-to-playlist-artist",
    readOnly: true,
    byName: true,
    summary:
      "Library › Artists: the fixture's artist held (seed one with 2,000 songs), then Add to Playlist; the card's open and its marks (#2415).",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Artists" } },
    ],
    steps: ({ artist }) => [
      addToPlaylistCard([{ kind: "hold", target: { text: artist ?? "" }, durationMs: 800 }]),
    ],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsArtist: true,
  },
  {
    name: "add-to-playlist-all",
    readOnly: true,
    byName: true,
    summary:
      "Library › Songs: every song selected (Select All), then the selection bar's Add to Playlist; the card's open and its marks (#2415).",
    setup: ({ song }) => [
      ...OPEN_SONGS,
      ...selectSong(song ?? ""),
      { kind: "tap", target: { desc: "Select All" } },
    ],
    steps: () => [addToPlaylistCard([])],
    teardown: [{ kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsSong: true,
  },
  {
    name: "drag-select",
    readOnly: true,
    byName: true,
    summary:
      "Library › Songs selecting: a finger dragged from the row under the fixture's song to the bottom edge and held 3 s, so the list auto-scrolls under it and checks the rows (#2415). Without drag-select it scrolls the list.",
    setup: [{ kind: "tap", target: tab("Library") }],
    steps: ({ song }) => [
      {
        measure: "drag",
        before: [{ kind: "tap", target: { text: "Songs" } }, ...selectSong(song ?? "")],
        action: {
          kind: "edgeDrag",
          target: { descPrefix: song ?? "" },
          // From the row under the selected song: a drag from an unchecked row checks every row
          // it passes (#2488). Started on the checked song, it unchecked rows already unchecked,
          // so no row changed and selection mode ended on the lift.
          belowDp: 56,
          edgeDp: 40,
          holdMs: 3_000,
        },
        windowMs: 5_000,
      },
    ],
    // Out of selection mode, then off Songs, so the next iteration starts at its top.
    teardown: [{ kind: "back" }, { kind: "back" }],
    iterations: 10,
    warmup: 1,
    needsSong: true,
  },
  {
    name: "push-empty",
    readOnly: true,
    summary:
      "Control: Settings › Layout (a few rows) and back, navigation with next to no content.",
    setup: OPEN_SETTINGS,
    steps: () => pushPop({ text: "Layout" }),
    iterations: 10,
    warmup: 1,
  },
  {
    name: "reference-taps",
    summary:
      "#1347's reference taps: every tab, Settings › Disliked songs and About Wave (Version History), DJ, a Magic Queue tile, Library's pages, an album, a Library and a YT Music artist, a playlist, Now Playing with the Queue (tapped and swiped) and Related, and Search.",
    steps: ({ tabs, artist, playlist, album, ytArtist }) => [
      ...[...tabs.slice(1), "Home"].map((label) => tabStep("tab", tab(label))),
      named("settings", pushPop(SETTINGS)[0]!),
      ...named("disliked", pushPop({ text: "Disliked songs" })),
      // About Wave, which opens Version History (#1709, #1893), is Settings' last row: a fling
      // brings it on screen.
      named("settings", flings[0]!),
      named("versions", { measure: "push", action: ABOUT_WAVE, expect: route }),
      named("versions", {
        measure: "pop",
        action: { kind: "tap", target: { desc: "Back" } },
        expect: route,
      }),
      named("settings", {
        measure: "pop",
        action: { kind: "tap", target: { desc: "Back" } },
        expect: route,
      }),
      ...named("dj", pushPop({ descPrefix: "DJ, " })),
      // Starts a Magic Queue: Now Playing below has a song to show, Related included.
      {
        measure: "magic-queue",
        action: { kind: "tap", target: { descSuffix: ", start Magic Queue" } },
      },
      tabStep("tab", tab("Library")),
      ...(album
        ? [
            named("albums", {
              measure: "push",
              action: { kind: "tap", target: { text: "Albums" } },
              expect: route,
            }),
            ...named("album", pushPop({ text: album })),
            named("albums", {
              measure: "pop",
              action: { kind: "tap", target: { desc: "Back" } },
              expect: route,
            }),
          ]
        : named("albums", pushPop({ text: "Albums" }))),
      ...named("songs", pushPop({ text: "Songs" })),
      named("artists", {
        measure: "push",
        action: { kind: "tap", target: { text: "Artists" } },
        expect: route,
      }),
      named("artist", {
        measure: "push",
        action: { kind: "tap", target: { text: artist ?? "" } },
        expect: { mark: "artist.page" },
      }),
      // A Fans might also like card for an artist outside the Library, in the page's About tab,
      // opens its YT Music page.
      ...(ytArtist
        ? named(
            "yt-artist",
            pushPop({ text: ytArtist }, [{ kind: "tap", target: { text: "About" } }]),
          )
        : []),
      named("artist", {
        measure: "pop",
        action: { kind: "tap", target: { desc: "Back" } },
        expect: route,
      }),
      named("artists", {
        measure: "pop",
        action: { kind: "tap", target: { desc: "Back" } },
        expect: route,
      }),
      named("playlists", {
        measure: "push",
        action: { kind: "tap", target: { text: "Playlists" } },
        expect: route,
      }),
      ...named("playlist", pushPop({ text: playlist ?? "" })),
      named("playlists", {
        measure: "pop",
        action: { kind: "tap", target: { desc: "Back" } },
        expect: route,
      }),
      tabStep("tab", tab("Home")),
      named("now-playing", OPEN_NOW_PLAYING),
      {
        measure: "queue-open",
        action: { kind: "tap", target: { desc: "Queue" } },
        expect: QUEUE_VISIBLE,
      },
      { measure: "queue-close", action: { kind: "tap", target: { desc: "Show player" } } },
      // The Queue is one swipe to the player's right: a finger moving left over the artwork.
      {
        measure: "queue-swipe",
        action: drag({ desc: "Close Now Playing" }, { x: 120, y: 320 }, { x: -200, y: 320 }, 150),
        expect: QUEUE_VISIBLE,
      },
      { measure: "queue-close", action: { kind: "tap", target: { desc: "Show player" } } },
      { measure: "related-open", action: { kind: "tap", target: { desc: "Related" } } },
      { measure: "related-close", action: { kind: "tap", target: { desc: "Show player" } } },
      named("now-playing", CLOSE_NOW_PLAYING),
      // Last: Search's keyboard covers the tab bar until the teardown's Back.
      tabStep("search", tab("Search")),
    ],
    teardown: [{ kind: "back" }, { kind: "tap", target: tab("Home") }],
    iterations: 5,
    warmup: 1,
    byName: true,
    needsArtist: true,
    needsPlaylist: true,
  },
  {
    name: "now-playing",
    summary: "Mini player › Now Playing, then its Close button.",
    steps: () => [OPEN_NOW_PLAYING, CLOSE_NOW_PLAYING],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "now-playing-return",
    summary: "Background Wave, resume its activity, then open and close Now Playing.",
    steps: () => [
      { measure: "return", action: { kind: "resume" } },
      OPEN_NOW_PLAYING,
      CLOSE_NOW_PLAYING,
    ],
    byName: true,
    iterations: 5,
    warmup: 1,
  },
  {
    name: "now-playing-immediate",
    byName: true,
    summary: "Next track and open as one burst, before the closed player's 400 ms idle catch-up.",
    steps: () => [
      {
        ...OPEN_NOW_PLAYING,
        action: { kind: "taps", targets: [{ desc: "Next track" }, { descPrefix: "Now playing:" }] },
        anchor: "last",
        verify: { desc: "Close Now Playing" },
      },
      CLOSE_NOW_PLAYING,
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "now-playing-skipped",
    summary:
      "The mini player's Next track (unmeasured), then Mini player › Now Playing and its Close button: an open after the song changed behind the closed sheet (#2237).",
    steps: () => [
      { ...OPEN_NOW_PLAYING, before: [{ kind: "tap", target: { desc: "Next track" } }] },
      CLOSE_NOW_PLAYING,
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "now-playing-first",
    summary: "The first Mini player › Now Playing after a launch.",
    coldEachIteration: true,
    steps: () => [OPEN_NOW_PLAYING],
    iterations: 5,
    warmup: 1,
  },
  {
    name: "queue",
    summary: "Now Playing › Queue and back to the player (switching once the Queue is warm).",
    setup: [{ kind: "tap", target: { descPrefix: "Now playing:" } }],
    steps: () => [
      {
        measure: "open",
        action: { kind: "tap", target: { desc: "Queue" } },
        expect: { mark: "visible", detail: "queue" },
      },
      // The Queue has no Queue button of its own: its header's Show player goes back (#2246).
      { measure: "close", action: { kind: "tap", target: { desc: "Show player" } } },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "queue-swipe",
    byName: true,
    summary: "Swipe left over the artwork into the Queue, then return to the player.",
    setup: [{ kind: "tap", target: { descPrefix: "Now playing:" } }],
    steps: () => [
      {
        measure: "open",
        action: drag({ desc: "Close Now Playing" }, { x: 120, y: 320 }, { x: -200, y: 320 }, 150),
        expect: QUEUE_VISIBLE,
        verify: { desc: "Show player" },
      },
      {
        measure: "close",
        action: { kind: "tap", target: { desc: "Show player" } },
        verify: { desc: "Queue" },
      },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "related-drag",
    byName: true,
    summary:
      "Drag up over the artwork into Related with YouTube Music enabled, then return to the player.",
    setup: [{ kind: "tap", target: { descPrefix: "Now playing:" } }],
    steps: () => [
      {
        measure: "open",
        action: drag({ desc: "Close Now Playing" }, { x: 0, y: 370 }, { x: 0, y: 50 }, 280),
        verify: { desc: "Show player" },
      },
      {
        measure: "close",
        action: { kind: "tap", target: { desc: "Show player" } },
        verify: { desc: "Queue" },
      },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "queue-first",
    summary: "The first Now Playing › Queue after a launch.",
    coldEachIteration: true,
    setup: [{ kind: "tap", target: { descPrefix: "Now playing:" } }],
    steps: () => [
      {
        measure: "open",
        action: { kind: "tap", target: { desc: "Queue" } },
        expect: { mark: "visible", detail: "queue" },
      },
    ],
    iterations: 5,
    warmup: 1,
  },
  {
    name: "skip",
    summary:
      "The mini player's Next track, until the player holds the next entry (#314). Load the queue length under test first.",
    steps: () => [
      {
        measure: "next",
        action: { kind: "tap", target: { desc: "Next track" } },
        expect: { mark: "queue.synced" },
      },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "skip-library",
    summary:
      "Library › Songs › Play, the whole Library as the queue (12,000 songs on the owner's phone), then the mini player's Next track, until the player holds the next entry.",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Songs" } },
      { kind: "tap", target: { desc: "Play" } },
    ],
    steps: () => [
      {
        measure: "next",
        action: { kind: "tap", target: { desc: "Next track" } },
        expect: { mark: "queue.synced" },
      },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "scrub",
    summary:
      "Now Playing's scrubber dragged forward 240 dp and back, a second each; each drag seeks where it lets go.",
    setup: [{ kind: "tap", target: { descPrefix: "Now playing:" } }],
    steps: () => [
      { measure: "forward", action: drag(SCRUBBER, { x: -120, y: 0 }, { x: 120, y: 0 }, 1_000) },
      { measure: "back", action: drag(SCRUBBER, { x: 120, y: 0 }, { x: -120, y: 0 }, 1_000) },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "queue-drag",
    summary:
      "The first Up Next row dragged three rows down by its handle, then back up: the order ends as it began. Needs four songs up next.",
    setup: [
      { kind: "tap", target: { descPrefix: "Now playing:" } },
      { kind: "tap", target: { desc: "Queue" } },
    ],
    steps: () => [
      { measure: "down", action: drag(FIRST_REMOVE, HANDLE, THREE_ROWS_DOWN, 800) },
      { measure: "up", action: drag(FIRST_REMOVE, THREE_ROWS_DOWN, HANDLE, 800) },
    ],
    iterations: 10,
    warmup: 1,
  },
  {
    name: "scroll-playlist",
    summary:
      "Flings on Library › Playlists › the named playlist: its songs scrolling under the mini player.",
    setup: ({ playlist }) => [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Playlists" } },
      { kind: "tap", target: { text: playlist ?? "" } },
    ],
    steps: () => flings,
    iterations: 10,
    warmup: 1,
    needsPlaylist: true,
  },
  {
    name: "search-first-tap",
    summary: "The first Search tap after a launch, until the keyboard is up.",
    coldEachIteration: true,
    steps: () => [
      {
        measure: "first-tap",
        action: { kind: "tap", target: tab("Search") },
        expect: { mark: "keyboard.show" },
      },
    ],
    teardown: [{ kind: "back" }],
    iterations: 5,
    warmup: 1,
  },
  {
    name: "search-typing",
    summary: `Types "${SEARCH_TYPED}" into Search, until its results are on screen; then clears the field.`,
    setup: [{ kind: "tap", target: tab("Search") }],
    steps: () => [
      {
        measure: "type",
        action: { kind: "type", text: SEARCH_TYPED },
        from: { mark: "search.typed" },
        expect: { mark: "search.results", detail: SEARCH_TYPED },
      },
    ],
    teardown: [{ kind: "tap", target: { desc: "Clear search" } }],
    iterations: 10,
    warmup: 2,
  },
  {
    name: "import",
    summary:
      "Share the fixture playlist link, tap Import until the playlist has every song, then watch ten seconds after.",
    steps: () => [
      { measure: "card", action: { kind: "share" } },
      {
        measure: "start",
        action: { kind: "tap", target: { text: "Import" } },
        expect: { mark: "import.done" },
      },
      { measure: "during-import", action: { kind: "idle" }, windowMs: 10_000 },
    ],
    iterations: 1,
    warmup: 0,
    needsImportLink: true,
  },
  {
    name: "soak-routes",
    summary:
      "Long cycling for memory growth (#318): each cycle visits every tab, Library › Albums and Songs and back, and Home › Settings and back. Retained memory is read six times over the cycles.",
    steps: ({ tabs }) => {
      const others = tabs.filter((label) => label !== "Home" && label !== "Library");
      return [
        tabStep("tab", tab("Library")),
        ...pushPop({ text: "Albums" }).map((step) => ({
          ...step,
          measure: `${step.measure}-albums`,
        })),
        {
          measure: "push-songs",
          action: { kind: "tap", target: { text: "Songs" } },
          expect: { mark: "songs.rows" },
        },
        { measure: "pop-songs", action: { kind: "tap", target: { desc: "Back" } }, expect: route },
        ...others.map((label) => tabStep("tab", tab(label))),
        tabStep("tab", tab("Home")),
        ...pushPop(SETTINGS).map((step) => ({
          ...step,
          measure: `${step.measure}-settings`,
        })),
      ];
    },
    iterations: 20,
    warmup: 1,
    byName: true,
    memorySamples: 6,
  },
  {
    name: "soak-player",
    summary:
      "Long cycling for memory growth (#318): each cycle opens Now Playing, switches to its Queue and back, and closes it. Retained memory is read six times over the cycles.",
    steps: () => [
      OPEN_NOW_PLAYING,
      {
        measure: "queue-open",
        action: { kind: "tap", target: { desc: "Queue" } },
        expect: { mark: "visible", detail: "queue" },
      },
      { measure: "queue-close", action: { kind: "tap", target: { desc: "Show player" } } },
      CLOSE_NOW_PLAYING,
    ],
    iterations: 30,
    warmup: 1,
    byName: true,
    memorySamples: 6,
  },
  {
    name: "screen-off",
    summary:
      "Music playing, Now Playing closed, the screen off for five minutes: the JS thread's and the process's wake-ups per minute, and what rendered while away.",
    setup: [...OPEN_AND_PLAY, { kind: "tap", target: { desc: "Close Now Playing" } }],
    steps: () => [SCREEN_OFF],
    iterations: 3,
    warmup: 1,
    byName: true,
  },
  {
    name: "screen-off-lyrics",
    summary:
      "As screen-off, with Now Playing left open on its lyrics. Play a song with synced lyrics.",
    setup: [...OPEN_AND_PLAY, { kind: "tap", target: { desc: "Lyrics" } }],
    steps: () => [SCREEN_OFF],
    iterations: 3,
    warmup: 1,
    byName: true,
  },
  {
    name: "scroll-home",
    summary:
      "Glass: flings on Home, its content scrolling under the tab bar, the Search pill and the mini player.",
    steps: () => flings,
    iterations: 10,
    warmup: 1,
    glass: true,
  },
  {
    name: "scroll-songs",
    summary:
      "Glass: flings on Library › Songs, the whole Library as a Track list scrolling under the mini player.",
    setup: [
      { kind: "tap", target: tab("Library") },
      { kind: "tap", target: { text: "Songs" } },
    ],
    steps: () => flings,
    iterations: 10,
    warmup: 1,
    glass: true,
  },
  {
    name: "idle-home",
    summary:
      "Glass: five seconds of Home with nothing touched; with the mini player paused, any frame is idle rendering.",
    steps: () => [{ measure: "idle", action: { kind: "idle" }, windowMs: 5_000 }],
    iterations: 5,
    warmup: 1,
    glass: true,
  },
  {
    name: "scroll-queue",
    summary:
      "Glass: flings on Now Playing's Up Next, settled open over the tabs and their three glass views (#721). Needs a long queue.",
    setup: [
      { kind: "tap", target: { descPrefix: "Now playing:" } },
      { kind: "tap", target: { desc: "Queue" } },
    ],
    steps: () => flings,
    iterations: 10,
    warmup: 1,
    glass: true,
  },
];

/** The scenarios a full baseline runs, in order (`--scenario all`). */
export const ALL_SCENARIOS: readonly string[] = SCENARIOS.filter(
  (scenario) => scenario.name !== "import" && scenario.glass !== true && scenario.byName !== true,
).map((scenario) => scenario.name);

/** The glass comparison's scenarios (`--scenario glass`), run once per glass probe. */
export const GLASS_SCENARIOS: readonly string[] = SCENARIOS.filter(
  (scenario) => scenario.glass === true,
).map((scenario) => scenario.name);

export const VARIANTS = ["idle", "import"] as const;
export type Variant = (typeof VARIANTS)[number];

export const findScenario = (name: string): Scenario | undefined =>
  SCENARIOS.find((scenario) => scenario.name === name);
