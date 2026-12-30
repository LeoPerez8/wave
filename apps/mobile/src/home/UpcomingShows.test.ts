import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { FollowShow, FollowedArtist } from "@wave/core";

import {
  resetTimedAnimations,
  timedAnimations,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HARNESS = "__upcomingShowsTest";
const shared = `globalThis.${HARNESS}`;
const reactModule = JSON.stringify(import.meta.resolve("react"));

const artist = (key: string, name: string): FollowedArtist => ({
  key,
  name,
  level: "shows",
  followedAt: 1,
  deezerId: null,
  ytBrowseId: null,
});

const show = (id: string, artistKey: string, city: string, venue: string): FollowShow => ({
  id,
  artistKey,
  startsAt: "2026-12-20T20:00:00",
  city,
  venue,
  country: "BR",
  ticketUrl: `https://tickets.example/${id}`,
});

const FOLLOWS: readonly FollowedArtist[] = [
  artist("radiohead", "Radiohead"),
  artist("bjork", "Bjork"),
  artist("daft-punk", "Daft Punk"),
];

const SHOWS: readonly FollowShow[] = [
  show("show-1", "radiohead", "Sao Paulo", "Allianz Parque"),
  show("show-2", "bjork", "Rio de Janeiro", "Farmasi Arena"),
  show("show-3", "daft-punk", "Curitiba", "Pedreira Paulo Leminski"),
];

interface Harness {
  showCards: readonly FollowShow[];
  follows: readonly FollowedArtist[];
  windowDimensionReads: number;
  artistImageRenders: number;
  openedUrls: string[];
  openedArtists: FollowedArtist[];
  overlays: { label: string; render: (close: () => void) => unknown }[];
}

const harness: Harness = {
  showCards: SHOWS,
  follows: FOLLOWS,
  windowDimensionReads: 0,
  artistImageRenders: 0,
  openedUrls: [],
  openedArtists: [],
  overlays: [],
};
Object.assign(globalThis, { [HARNESS]: harness });

const host = (name: string) =>
  stubModule(
    `import { createElement } from ${reactModule}; export const ${name} = (props) => createElement(${JSON.stringify(name)}, props, props.children);`,
  );

const [{ UpcomingShows }] = await loadWithStubs<[typeof import("./UpcomingShows.tsx")]>(
  [import.meta.resolve("./UpcomingShows.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const View = "view";
      export const Linking = {
        openURL: async (url) => { ${shared}.openedUrls.push(url); },
      };
      export const useWindowDimensions = () => {
        ${shared}.windowDimensionReads += 1;
        return { width: 411, height: 800, fontScale: 1 };
      };
    `),
    "@/catalog/ArtistImage": stubModule(`
      import { createElement } from ${reactModule};
      export const ArtistImage = (props) => {
        ${shared}.artistImageRenders += 1;
        return createElement("ArtistImage", props);
      };
    `),
    "@/catalog/CatalogLine": host("CatalogLine"),
    "@/catalog/CoverRow": stubModule(`
      import { createElement } from ${reactModule};
      export const CoverRow = (props) => createElement("CoverRow", props, props.children);
    `),
    "@/catalog/grid": stubModule(
      `export const CELL = 8; export const grid = { margin: 16, gutter: 12 };`,
    ),
    "@/catalog/TitledSection": host("TitledSection"),
    "@/components/Text": host("Text"),
    "@/library/openFollowedArtist": stubModule(`
      export const openFollowedArtist = async (artist) => { ${shared}.openedArtists.push(artist); };
    `),
    "@/localisation/localisation": stubModule(`
      const localisation = {
        language: "en",
        strings: {
          upcomingShows: {
            more: (n) => n + " more shows", openFailed: "Could not open tickets",
            soldOut:"Sold out", opensAnnouncement:"Opens the official announcement",goToArtist: "Go to Artist",
            openTickets: "Open Tickets",
            opensTickets: "Opens ticket page",
          },
        },
      };
      export const useLocalisation = () => localisation;
    `),
    "@/motion/Press": host("Press"),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => null;`),
    "@/overlay/alert": stubModule(`export const showMessage = () => {};`),
    "@/overlay/MenuChoices": host("MenuChoices"),
    "@/overlay/overlay": stubModule(`
      export const openOverlay = (entry) => { ${shared}.overlays.push(entry); };
    `),
    "./useHomeFollow": stubModule(`
      export const useHomeFollow = () => ({
        showCards: ${shared}.showCards,
        follows: ${shared}.follows,
      });
    `),
  },
);

const flatStyle = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

test("each Upcoming Shows ticket keeps its stub, notches, dashed tear line and actions within a small view budget", () => {
  Object.assign(harness, {
    showCards: SHOWS,
    follows: FOLLOWS,
    windowDimensionReads: 0,
    artistImageRenders: 0,
    openedUrls: [],
    openedArtists: [],
    overlays: [],
  });
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    const cards = renderer!.root.findAllByType("Press" as never);
    assert.equal(cards.length, SHOWS.length);
    assert.equal(renderer!.root.findByType("CoverRow" as never).props.tile, 379);
    assert.match(cards[0]!.props.accessibilityLabel, /2 more shows/);
    assert.ok(
      cards[0]!.findAllByType("Text" as never).some((node) => node.props.children === "+2"),
    );
    assert.doesNotMatch(cards[2]!.props.accessibilityLabel, /more shows/);

    for (const card of cards) {
      const views = card.findAllByType("view" as never);
      // Previously 47+ views per card (40 perforation dots alone); now <= 10 views per card (>= 35 cut).
      assert.ok(views.length <= 10, `expected <= 10 views per ShowCard, got ${views.length}`);
      const notches = views.filter((node) => {
        const style = flatStyle(node.props.style);
        return (
          String(node.props.className ?? "").includes("bg-background") &&
          typeof style.borderRadius === "number" &&
          style.borderRadius > 0
        );
      });
      assert.equal(notches.length, 2, "top and bottom ticket notches stay");
      const tearLines = views.filter((node) => {
        const style = flatStyle(node.props.style);
        return style.borderStyle === "dashed" && style.borderLeftWidth === 2;
      });
      assert.equal(tearLines.length, 1, "a single dashed tear line replaces the 40 dots");
    }

    // Section reads window dimensions once rather than once per card.
    assert.equal(harness.windowDimensionReads, 1);

    // Tap opens tickets; long press opens the Go to Artist / Open Tickets menu.
    act(() => cards[0]!.props.onPress());
    assert.deepEqual(harness.openedUrls, ["https://tickets.example/show-1"]);

    act(() => cards[0]!.props.onLongPress());
    assert.equal(harness.overlays.length, 1);
    assert.equal(harness.overlays[0]!.label, "Radiohead");
  } finally {
    act(() => renderer?.unmount());
  }
});

test("re-rendering UpcomingShows with unchanged shows and follows does not re-render ShowCards", () => {
  Object.assign(harness, {
    showCards: SHOWS,
    follows: FOLLOWS,
    artistImageRenders: 0,
  });
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    assert.equal(harness.artistImageRenders, SHOWS.length);
    act(() => {
      renderer!.update(createElement(UpcomingShows, { title: "Shows near you" }));
    });
    assert.equal(
      harness.artistImageRenders,
      SHOWS.length,
      "memoized ShowCard skips re-render when its show, artist and layout width did not change",
    );
  } finally {
    act(() => renderer?.unmount());
  }
});

test("the last ticket closes the shelf once and a new show reverses it", () => {
  let tree!: ReactTestRenderer;
  const shelf = () => createElement(UpcomingShows, { title: "Upcoming shows" });
  harness.showCards = SHOWS.slice(0, 1);
  act(() => {
    tree = create(shelf());
  });
  try {
    const measure = (height: number) =>
      tree.root
        .find(
          (node) => node.type === ("view" as never) && typeof node.props.onLayout === "function",
        )
        .props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    measure(220);
    assert.equal(timedAnimations(), 0);
    harness.showCards = [];
    act(() => tree.update(shelf()));
    assert.equal(tree.root.findAllByType("Press" as never).length, 0);
    measure(0);
    measure(0);
    assert.equal(timedAnimations(), 1);
    harness.showCards = SHOWS;
    act(() => tree.update(shelf()));
    measure(220);
    assert.equal(timedAnimations(), 2);
  } finally {
    act(() => tree.unmount());
  }
});

test("a festival names the followed artists, reads availability and opens the announcement", () => {
  harness.showCards = [
    { ...SHOWS[0]!, artistNames: "Radiohead, Bjork", soldOut: true },
    { ...SHOWS[1]!, announcement: true },
  ];
  harness.openedUrls = [];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
  });
  try {
    const [first, second] = tree.root.findAllByType("Press" as never);
    assert.match(first!.props.accessibilityLabel, /Radiohead, Bjork.*Sold out/);
    assert.equal(second!.props.accessibilityHint, "Opens the official announcement");
    act(() => second!.props.onPress());
    assert.deepEqual(harness.openedUrls, ["https://tickets.example/show-2"]);
  } finally {
    act(() => tree.unmount());
  }
});
