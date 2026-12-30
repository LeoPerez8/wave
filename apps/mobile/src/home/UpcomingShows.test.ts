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
  fontScale: number;
  windowDimensionReads: number;
  artistImageRenders: number;
  openedUrls: string[];
  openedArtists: FollowedArtist[];
  overlays: { label: string; render: (close: () => void) => unknown }[];
}

const harness: Harness = {
  showCards: SHOWS,
  follows: FOLLOWS,
  fontScale: 1,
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
        return { width: 411, height: 800, fontScale: ${shared}.fontScale };
      };
    `),
    "@/catalog/ArtistImage": stubModule(`
      import { createElement } from ${reactModule};
      export const ArtistImage = (props) => {
        ${shared}.artistImageRenders += 1;
        return createElement("ArtistImage", props);
      };
    `),
    "./TicketPrint": stubModule(
      'export const Barcode="Barcode";export const Perforation="Perforation";',
    ),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"black";'),
    "./ShowStack": stubModule(`
      import { createElement } from ${reactModule};
      export const ShowStack = (props) => createElement("ShowStack", props, props.children);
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
            goToArtist: "Go to Artist",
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

test("each Upcoming Shows ticket keeps its stub, portrait, perforation, barcode and actions within a small view budget", () => {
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
    assert.equal(renderer!.root.findByType("ShowStack" as never).props.width, 379);
    assert.match(cards[0]!.props.accessibilityLabel, /2 more shows/);
    assert.match(cards[2]!.props.accessibilityLabel, /more shows/);

    for (const card of cards) {
      const views = card.findAllByType("view" as never);
      // Previously 47+ views per card (40 perforation dots alone); now <= 10 views per card (>= 35 cut).
      assert.ok(views.length <= 10, `expected <= 10 views per ShowCard, got ${views.length}`);
      assert.equal(card.findAllByType("Perforation" as never).length, 1);
      assert.equal(card.findAllByType("Barcode" as never).length, 1);
      assert.ok(card.findByType("ArtistImage" as never).props.size > 200);
    }

    // Section reads window dimensions once rather than once per card.
    assert.equal(harness.windowDimensionReads, 1);

    act(() => {
      cards[0]!.props.onPressIn({ nativeEvent: { pageX: 40 } });
      cards[0]!.props.onPress({ nativeEvent: { pageX: 230 } });
    });
    assert.deepEqual(harness.openedUrls, []);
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

test("large text keeps the calendar together and lets the artist use a separate line", () => {
  harness.fontScale = 2;
  harness.showCards = SHOWS;
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    const rows = tree.root.findAllByType("Press" as never)[0]!.findAllByType("Text" as never);
    assert.ok(
      rows.some((row) => row.props.children === "Radiohead" && row.props.numberOfLines === 3),
    );
    assert.ok(
      rows.some(
        (row) => Array.isArray(row.props.children) && row.props.children.join("") === "Sun 20 Dec",
      ),
    );
  } finally {
    harness.fontScale = 1;
    act(() => tree?.unmount());
  }
});
