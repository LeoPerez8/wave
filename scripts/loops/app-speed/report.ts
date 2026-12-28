// The app speed map: every interaction and screen, with how much of real use has a trusted timing.
import { COUNTED_KIND_NAMES } from "../../../packages/core/src/interactions.ts";
import { TIMING_BUDGETS, type TimingKind } from "../../../packages/core/src/timing.ts";
import type { Definition } from "../format.ts";
import type { Screens } from "./screens.ts";
import type { Summary, Timing } from "./summaries.ts";

/** Each timed kind's name in the log. The type asks for a new kind's here. */
export const TIMED: Readonly<Record<TimingKind, string>> = {
  tab: "tab",
  push: "push",
  pop: "pop",
  nowPlayingOpen: "Now Playing open",
  nowPlayingClose: "Now Playing close",
  queue: "Queue",
  relatedOpen: "Related open",
  relatedClose: "Related close",
  artistLink: "artist link",
  albumLink: "album link",
  goToArtist: "Go to Artist",
  choiceCard: "choice card",
  longPressMenu: "long-press menu after its delay",
};

/** The timed kinds that open a screen: a screen's content weighs as much as its openings. */
const OPENS: readonly string[] = (
  ["tab", "push", "pop", "artistLink", "albumLink", "goToArtist"] as const
).map((kind) => TIMED[kind]);

/** Rare or untouched, and never ignored: each weighs at least this much of 1,000 uses. */
export const AT_LEAST_30 = ["launch", "playlist import", "play to sound"];

/**
 * What a scenario of scripts/perf/scenarios.ts measures, for the kinds the phones don't time. A
 * number from the emulator says nothing of a real phone, so it never covers an item.
 */
export const ON_EMULATOR: Readonly<Record<string, readonly string[]>> = {
  launch: ["startup"],
  "playlist import": ["import"],
  scroll: ["scroll-home", "scroll-songs", "scroll-playlist", "scroll-favorites"],
  typing: ["search-typing"],
  skip: ["skip", "skip-library"],
  seek: ["scrub"],
  drag: ["queue-drag", "related-drag"],
};

/** A phone with fewer timings of an item says nothing of it. */
const PER_PHONE = 3;
/** A phone's use counts for the weights from this many interactions. */
const USES_PER_PHONE = 100;
const PHONES = 3;
export const CONDITIONS = [`${PHONES} phones`, "a slower phone"];
/** Samsung's A and M series and the weak reference phone (docs/agents/weak-phone.md). */
const SLOWER = /\bSM-[AM]\d|\b25118PC98G\b/;

const kindItems = [...Object.values(TIMED), ...Object.values(COUNTED_KIND_NAMES), ...AT_LEAST_30];
const screenItem = (screen: string): string => `screen ${screen}`;

type Sample = Timing & { readonly at: string; readonly phone: string; readonly model: string };

const grouped = <T>(entries: readonly T[], key: (entry: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const group = groups.get(key(entry));
    if (group === undefined) groups.set(key(entry), [entry]);
    else group.push(entry);
  }
  return groups;
};
const sum = (numbers: readonly number[]): number => numbers.reduce((total, n) => total + n, 0);

/**
 * The p90 over every phone, each with the same say however much it is used. A summary has only its
 * own median and p90, so its slowest tenth, one timing at least, stands at the p90 and the rest at
 * the median.
 */
const p90 = (phones: readonly (readonly Sample[])[]): number => {
  const values = phones
    .flatMap((samples) => {
      const weight = 1 / sum(samples.map(({ count }) => count));
      return samples.flatMap(({ count, median, p90: slow }) => {
        const top = count - Math.ceil(count * 0.9) + 1;
        return [
          { ms: slow, weight: top * weight },
          { ms: median, weight: (count - top) * weight },
        ];
      });
    })
    .sort((a, b) => a.ms - b.ms);
  let passed = 0;
  // A hair under, for the rounding of the weights.
  const line = 0.9 * phones.length - 1e-9;
  return values.find(({ weight }) => (passed += weight) >= line)?.ms ?? 0;
};

/** Pages that never say when their content shows (useScreenContent), so no use would cover them. */
export const UNTIMED_SCREENS: readonly string[] = [
  "/library/discover",
  "/library/playlist-timeline/[id]",
  "/library/playlist-timeline/[id]/version",
  "/library/playlist/[id]/add",
  "/library/smart-taken-out/[id]",
];

/**
 * The phones already time every kind in TIMED and the other screens, so what one of those lacks is
 * more use, not work: the loop takes no round for it.
 */
const MORE_USE = "phones already time it; it needs more use on more phones";

/** An item's value: its p90 as a percentage of its budget. */
const measured = (name: string, samples: readonly Sample[], budget: number, now: number) => {
  const phones = [...grouped(samples, ({ phone }) => phone).values()].filter(
    (own) => sum(own.map(({ count }) => count)) >= PER_PHONE,
  );
  const counted = phones.flat();
  if (counted.length === 0) return { name, value: null, later: MORE_USE };
  const newest = Math.max(...counted.map(({ at }) => Date.parse(at)));
  return {
    name,
    later: MORE_USE,
    value: Math.round((p90(phones) / budget) * 100),
    samples: sum(counted.map(({ count }) => count)),
    // A phone's clock may run ahead of this one.
    measuredAt: new Date(Math.min(newest, now)).toISOString(),
    conditions: [
      ...(phones.length >= PHONES ? [CONDITIONS[0]!] : []),
      ...(phones.some(([first]) => SLOWER.test(first!.model)) ? [CONDITIONS[1]!] : []),
    ],
  };
};

/** Each phone's share of its own uses by [key], averaged over the phones used enough to tell. */
const sharesOf = (
  summaries: readonly Summary[],
  key: (use: { readonly kind: string; readonly screen: string }) => string | null,
): { readonly shares: ReadonlyMap<string, number>; readonly phones: number } => {
  const phones = [...grouped(summaries, ({ phone }) => phone).values()]
    .map((own) => own.flatMap(({ uses }) => uses ?? []))
    .filter((uses) => sum(uses.map(({ count }) => count)) >= USES_PER_PHONE);
  const shares = new Map<string, number>();
  for (const uses of phones) {
    const total = sum(uses.map(({ count }) => count));
    for (const use of uses) {
      const name = key(use);
      if (name !== null)
        shares.set(name, (shares.get(name) ?? 0) + use.count / total / phones.length);
    }
  }
  return { shares, phones: phones.length };
};

/** The inventory with today's weights, out of 1,000 uses, for definition.json. */
export const inventoryOf = (
  summaries: readonly Summary[],
  screens: Screens,
): { readonly name: string; readonly weight: number; readonly minSamples?: number }[] => {
  const kinds = sharesOf(summaries, ({ kind }) => kind).shares;
  const pages = sharesOf(summaries, ({ screen }) => screens.of(screen)).shares;
  const opened = sum(OPENS.map((kind) => kinds.get(kind) ?? 0));
  const onPages = sum([...pages.values()]) || 1;
  const weigh = (share: number, least: number) => Math.max(least, Math.round(share * 1000));
  return [
    ...kindItems.map((name) => ({
      name,
      weight: weigh(kinds.get(name) ?? 0, AT_LEAST_30.includes(name) ? 30 : 1),
    })),
    ...screens.all.map((screen) => ({
      name: screenItem(screen),
      weight: weigh(((pages.get(screen) ?? 0) / onPages) * opened, 1),
      // One sample is one summary, which may hold several openings.
      minSamples: 10,
    })),
  ];
};

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** The loop's report. The notes are for the owner: they show use, so they stay in the history. */
export const speedReport = ({
  summaries,
  screens,
  inventory,
  now,
}: {
  readonly summaries: readonly Summary[];
  readonly screens: Screens;
  readonly inventory: Definition["inventory"];
  readonly now: number;
}) => {
  if (summaries.length === 0) return { failed: "No phone sent a speed summary in the window" };
  const samples = (of: "kinds" | "screens", name: (timing: Timing) => string | null) =>
    grouped(
      summaries.flatMap(({ at, phone, model, [of]: timings }) =>
        timings.flatMap((timing) => {
          const item = name(timing);
          return item === null ? [] : [{ ...timing, name: item, at, phone, model }];
        }),
      ),
      ({ name: item }) => item,
    );
  const kinds = samples("kinds", ({ name }) => name);
  const pages = samples("screens", ({ name }) => screens.of(name));
  const items = [
    ...Object.entries(TIMED).map(([kind, name]) => {
      const budget: { readonly firstFrameMs?: number; readonly responseMs?: number } =
        TIMING_BUDGETS[kind as TimingKind];
      return measured(
        name,
        kinds.get(name) ?? [],
        (budget.firstFrameMs ?? budget.responseMs)!,
        now,
      );
    }),
    ...[...Object.values(COUNTED_KIND_NAMES), ...AT_LEAST_30].map((name) => ({
      name,
      value: null,
    })),
    ...screens.all.map((screen) => ({
      ...measured(
        screenItem(screen),
        pages.get(screen) ?? [],
        TIMING_BUDGETS.screen.contentMs,
        now,
      ),
      ...(UNTIMED_SCREENS.includes(screen) ? { later: null } : {}),
      // Read only until the inventory has the screen.
      weight: 1,
    })),
  ];

  const use = sharesOf(summaries, ({ kind }) => kind);
  const timed = sum(Object.values(TIMED).map((name) => use.shares.get(name) ?? 0));
  const phones = [...grouped(summaries, ({ phone }) => phone).values()];
  const slower = phones.filter(([first]) => SLOWER.test(first!.model)).length;
  const versions = [...new Set(summaries.map(({ version }) => version))].sort((a, b) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  const names = new Set(items.map(({ name }) => name));
  const gone = inventory.filter(({ name }) => !names.has(name)).map(({ name }) => name);
  const known = new Set(kindItems);
  const unnamed = [...new Set([...kinds.keys(), ...use.shares.keys()])].filter(
    (name) => !known.has(name),
  );
  const lost = summaries
    .flatMap(({ screens: timings }) => timings)
    .filter(({ name }) => screens.of(name) === null).length;
  const largest = Object.values(COUNTED_KIND_NAMES)
    .map((kind) => ({ kind, share: use.shares.get(kind) ?? 0 }))
    .filter(({ share }) => share >= 0.01)
    .sort((a, b) => b.share - a.share);
  const whereOf = (kind: string): string => {
    const { shares } = sharesOf(summaries, (one) =>
      one.kind === kind ? (screens.of(one.screen) ?? one.screen) : null,
    );
    return [...shares]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 3)
      .map(([screen, share]) => `${screen} ${percent(share / (use.shares.get(kind) ?? 1))}`)
      .join(", ");
  };
  return {
    // A field window always spans releases. The map says what is measured, not what a change did.
    versions: [`Wave ${versions[0]} to ${versions.at(-1)}`],
    items: [...items, ...unnamed.map((name) => ({ name, value: null, weight: 1 }))],
    metrics: {
      phones: phones.length,
      slowerPhones: slower,
      phonesCountingEverything: use.phones,
      timedPercentOfUse: Math.round(timed * 1000) / 10,
      emulatorOnlyPercentOfUse:
        Math.round(sum(Object.keys(ON_EMULATOR).map((kind) => use.shares.get(kind) ?? 0)) * 1000) /
        10,
    },
    notes: [
      `${phones.length} phones sent timings, ${slower} of them slower ones; ${use.phones} count every interaction and were used enough to weigh it.${use.phones < PHONES ? ` Too few phones: the weights need ${PHONES}.` : ""}`,
      `Phones time ${percent(timed)} of the interactions; the rest is only counted.`,
      `Measured only on the emulator, so not covered: ${Object.entries(ON_EMULATOR)
        .map(([kind, scenarios]) => `${kind} (${scenarios.join(", ")})`)
        .join("; ")}`,
      ...largest.map(
        ({ kind, share }) => `Not timed: ${kind}, ${percent(share)} of use: ${whereOf(kind)}`,
      ),
      ...(gone.length > 0 ? [`In the inventory, gone from the app: ${gone.join(", ")}`] : []),
      ...(lost > 0 ? [`${lost} screen timings are of routes this app doesn't have`] : []),
    ],
  };
};
