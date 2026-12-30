import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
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
  undo?: () => void;
  pull?: () => void;
  calls: number;
  logs: string[];
  showCards: readonly FollowShow[];
  follows: readonly FollowedArtist[];
  reduced?: boolean;
  fontScale: number;
  windowDimensionReads: number;
  artistImageRenders: number;
  openedUrls: string[];
  openedArtists: FollowedArtist[];
  visible: boolean;
  sight?: () => void;
}

const harness: Harness = {
  calls: 0,
  logs: [],
  showCards: SHOWS,
  follows: FOLLOWS,
  fontScale: 1,
  windowDimensionReads: 0,
  artistImageRenders: 0,
  openedUrls: [],
  openedArtists: [],
  visible: true,
};
Object.assign(globalThis, { [HARNESS]: harness });

const host = (name: string) =>
  stubModule(
    `import { createElement } from ${reactModule}; export const ${name} = (props) => createElement(${JSON.stringify(name)}, props, props.children);`,
  );

const [{ UpcomingShows }, { seenTickets }, { showStates }] = await loadWithStubs<
  [
    typeof import("./UpcomingShows.tsx"),
    typeof import("./seenTickets.ts"),
    typeof import("../settings/showStates.ts"),
  ]
>(
  [
    import.meta.resolve("./UpcomingShows.tsx"),
    import.meta.resolve("./seenTickets.ts"),
    import.meta.resolve("../settings/showStates.ts"),
  ],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const AppState = {}, View = "view", StyleSheet={absoluteFill:{}};
      export const Linking = {
        openURL: async (url) => { ${shared}.openedUrls.push(url); },
      };
      export const useWindowDimensions = () => {
        ${shared}.windowDimensionReads += 1;
        return { width: 411, height: 800, fontScale: ${shared}.fontScale };
      };
    `),
    "@/components/IconButton": stubModule('export const IconButton="button";'),
    "@tabler/icons-react-native/IconEyeOff": stubModule('export default "EyeOff";'),
    "@tabler/icons-react-native/IconUser": stubModule('export default "User";'),
    "expo-haptics": stubModule(
      'export const ImpactFeedbackStyle={Light:"light"},impactAsync=async()=>{};',
    ),
    "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs=()=>350;"),
    "@/overlay/undoToast": stubModule(
      `export const showUndoToast=(_, undo)=>{${shared}.undo=undo;};`,
    ),
    "@/catalog/OnlinePortrait": stubModule(`
      import { createElement } from ${reactModule};
      export const OnlinePortrait = (props) => {
        ${shared}.artistImageRenders += 1;
        return createElement("ArtistImage", {...props, artist:{name:props.name}});
      };
    `),
    "./TicketPrint": stubModule(
      'export const Barcode="Barcode";export const Perforation="Perforation";',
    ),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"black";'),
    "react-native-gesture-handler": stubModule(
      `export const GestureDetector="GestureDetector",usePanGesture=config=>config;`,
    ),
    "react-native-worklets": stubModule("export const scheduleOnRN=(fn,...args)=>fn(...args);"),
    "@/motion/motionDuration": stubModule(
      `export const useReducedMotion=()=>${shared}.reduced===true,layoutDuration=x=>x,motionDuration=x=>x,timingConfig=duration=>({duration});`,
    ),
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
          playbackText:{next:"Next"},upcomingShows: {
            new: "New",
            hide: "Hide this ticket", hidden: "Ticket hidden",
            more: (n) => n + " more shows", openFailed: "Could not open tickets",
            soldOut:"Sold out", opensAnnouncement:"Opens the official announcement",goToArtist: "Go to Artist",
            opensTickets: "Opens ticket page",
          },
        },
      };
      export const useLocalisation = () => localisation;
    `),
    "@/motion/Press": host("Press"),
    "@/overlay/alert": stubModule(`export const showMessage = () => {};`),
    "@/log/appLog": stubModule(
      `export const appLog = (_, tag, text) => ${shared}.logs.push([tag,text].join(" "));`,
    ),
    "./HomeRefreshControl": stubModule(`export const useHomeRefresh = (id, offer) => {
      if (id === "upcoming-shows") ${shared}.pull = offer?.run;
    };`),
    "./knownHomeFollow": stubModule(
      `export const knownHomeFollow = { get: () => ({ shows: [{ id: "known", country: "BR", city: "Niterói" }, { id: "elsewhere", country: "BR", city: "Recife" }] }) };`,
    ),
    "@/lib/screenSight": stubModule(`
      const sight = {
        visible: () => ${shared}.visible,
        subscribe: (listener) => { ${shared}.sight = listener; return () => {}; },
      };
      export const useScreenSight = () => sight;
    `),
    "./useHomeFollow": stubModule(`
      export const useHomeFollow = () => ({
        showCards: ${shared}.showCards,
        pullCalendar: () => ${shared}.calls++,
        follows: ${shared}.follows,
      });
    `),
  },
);

/** Read before any test marks a ticket: nothing was stored yet, and only Rio's shows were wanted. */
showStates.set(["RJ"]);
const firstSeen = [...seenTickets.get()];
showStates.set([]);

beforeEach(() => seenTickets.set(new Set()));

test("the shows this phone already had start as seen, but for those of states not chosen", () => {
  assert.deepEqual(firstSeen, ["known"]);
});

test("each ticket keeps its own stamp until that ticket is sent back, hidden or opened", () => {
  harness.reduced = true;
  harness.showCards = ["a", "b", "c", "d"].map((id) => ({ ...SHOWS[0]!, id, city: `City ${id}` }));
  let tree!: ReactTestRenderer;
  const front = () => tree.root.findAllByType("Press" as never).at(-1)!.props;
  const seen = () => [...seenTickets.get()].join("");
  const swipe = () =>
    act(() =>
      tree.root
        .findAllByType("GestureDetector" as never)[0]!
        .props.gesture.onDeactivate({ translationX: -200, canceled: false }),
    );
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    assert.match(front().accessibilityLabel, /^New, .*City a/);
    assert.equal(seen(), "", "showing is not enough");
    swipe();
    assert.equal(seen(), "a");
    assert.match(front().accessibilityLabel, /^New, .*City b/);
    act(() => front().onPress());
    assert.equal(seen(), "ab");
    assert.match(front().accessibilityLabel, /^Radiohead, .*City b/);
    swipe();
    act(() => tree.root.findAllByType("button" as never)[1]!.props.onPress());
    assert.equal(seen(), "abc");
    swipe();
    act(() => tree.root.findAllByType("button" as never)[0]!.props.onPress());
    assert.equal(seen(), "abcd");
    act(() => harness.undo!());
  } finally {
    harness.reduced = false;
    harness.showCards = SHOWS;
    act(() => tree?.unmount());
  }
});

test("new shows go on top of the seen pile, whose order holds until Home is left", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  harness.reduced = true;
  seenTickets.set(new Set(["show-1", "show-2"]));
  harness.showCards = SHOWS.slice(0, 2);
  let tree!: ReactTestRenderer;
  const draw = () => createElement(UpcomingShows, { title: "Upcoming shows" });
  const front = () =>
    tree.root.findAllByType("Press" as never).at(-1)!.props.accessibilityLabel as string;
  const swipe = () =>
    act(() =>
      tree.root
        .findAllByType("GestureDetector" as never)[0]!
        .props.gesture.onDeactivate({ translationX: -200, canceled: false }),
    );
  try {
    act(() => {
      tree = create(draw());
    });
    assert.match(front(), /^Radiohead/);
    swipe();
    harness.showCards = SHOWS;
    act(() => tree.update(draw()));
    assert.match(front(), /^New, Daft Punk/, "a later date still goes on top");
    swipe();
    assert.match(front(), /^Radiohead/);
    swipe();
    swipe();
    assert.match(front(), /^Daft Punk/, "its place holds during the visit");
    harness.visible = false;
    act(() => harness.sight!());
    assert.match(front(), /^Daft Punk/, "nothing is rebuilt while the next screen comes up");
    act(() => t.mock.timers.tick(600));
    assert.match(front(), /^Radiohead/, "the next visit is back in date order");
    harness.visible = true;
    act(() => harness.sight!());
    swipe();
    assert.match(front(), /^Bjork/);
    harness.visible = false;
    act(() => harness.sight!());
    harness.visible = true;
    act(() => harness.sight!());
    assert.match(front(), /^Radiohead/, "a pile all seen starts from the top again too");
  } finally {
    harness.visible = true;
    harness.reduced = false;
    harness.showCards = SHOWS;
    act(() => tree?.unmount());
  }
});

test("coming back re-sorts a pile whose top ticket was seen on the other screen (#3270)", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  harness.showCards = SHOWS;
  let tree!: ReactTestRenderer;
  const front = () =>
    tree.root.findAllByType("Press" as never).at(-1)!.props.accessibilityLabel as string;
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    assert.match(front(), /^New, Radiohead/);
    harness.visible = false;
    act(() => harness.sight!());
    act(() => t.mock.timers.tick(600));
    act(() => seenTickets.set(new Set(["show-1"])));
    harness.visible = true;
    act(() => harness.sight!());
    assert.match(front(), /^New, Bjork/);
  } finally {
    harness.visible = true;
    act(() => tree?.unmount());
  }
});

test("hiding a ticket keeps the next on top, survives remount and undoes only that show", () => {
  harness.showCards = [SHOWS[0]!, { ...SHOWS[0]!, id: "encore", city: "Recife" }, SHOWS[2]!];
  harness.openedUrls = [];
  let tree!: ReactTestRenderer;
  const open = () => {
    tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
  };
  const cards = () => tree.root.findAllByType("Press" as never);
  const front = () => cards().at(-1)!.props;
  const hide = () => tree.root.findAllByType("button" as never)[0]!.props;
  try {
    act(open);
    act(() => front().onAccessibilityAction({ nativeEvent: { actionName: "next" } }));
    assert.match(front().accessibilityLabel, /Recife/);
    assert.equal(hide().accessibilityLabel, "Hide this ticket");
    act(() => hide().onPress());
    assert.match(front().accessibilityLabel, /Daft Punk/);
    assert.deepEqual(harness.openedUrls, []);
    act(() => tree.unmount());
    act(open);
    assert.equal(cards().length, 2);
    assert.match(front().accessibilityLabel, /^New, Daft Punk/);
    act(() => harness.undo!());
    assert.equal(cards().length, 3);
  } finally {
    act(() => tree.unmount());
    harness.showCards = SHOWS;
  }
});

test("Undo can reopen the shelf after hiding its only ticket", () => {
  harness.showCards = SHOWS.slice(0, 1);
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    act(() => tree.root.findAllByType("button" as never)[0]!.props.onPress());
    assert.equal(tree.root.findAllByType("TitledSection" as never).length, 0);
    act(() => harness.undo!());
    assert.match(tree.root.findByType("Press" as never).props.accessibilityLabel, /Radiohead/);
  } finally {
    act(() => tree.unmount());
    harness.showCards = SHOWS;
  }
});

test("each Upcoming Shows ticket keeps its stub, portrait, perforation, barcode and actions within a small view budget", () => {
  Object.assign(harness, {
    showCards: SHOWS,
    follows: FOLLOWS,
    windowDimensionReads: 0,
    artistImageRenders: 0,
    openedUrls: [],
    openedArtists: [],
  });
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    const cards = renderer!.root.findAllByType("Press" as never).reverse();
    assert.equal(cards.length, SHOWS.length);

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
    act(() => cards[0]!.props.onPress());
    assert.deepEqual(harness.openedUrls, ["https://tickets.example/show-1"]);

    const artistButton = renderer!.root.findAllByType("button" as never)[1]!.props;
    assert.equal(artistButton.accessibilityLabel, "Go to Artist");
    act(() => artistButton.onPress());
    assert.deepEqual(
      harness.openedArtists.map(({ name }) => name),
      ["Radiohead"],
    );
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
    const rows = tree.root
      .findAllByType("Press" as never)
      .at(-1)!
      .findAllByType("Text" as never);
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

test("a festival names the followed artists, reads availability and opens the announcement", () => {
  const festival = {
    ...SHOWS[0]!,
    artistNames: "Radiohead, Bjork",
    soldOut: true,
    festivalName: "Lollapalooza Brasil",
  };
  harness.showCards = [festival, { ...SHOWS[1]!, announcement: true }];
  harness.openedUrls = [];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
  });
  try {
    const [second, first] = tree.root.findAllByType("Press" as never);
    assert.match(
      first!.props.accessibilityLabel,
      /Radiohead, Bjork.*Lollapalooza Brasil.*Sold out/,
    );
    assert.ok(
      first!
        .findAllByType("Text" as never)
        .some((row) => row.props.children === "Lollapalooza Brasil"),
    );
    assert.equal(second!.props.accessibilityHint, "Opens the official announcement");
    act(() => second!.props.onPress());
    assert.deepEqual(harness.openedUrls, ["https://tickets.example/show-2"]);
  } finally {
    act(() => tree.unmount());
  }
});

test("a bounded stack cycles both ways and by accessibility action without opening links", () => {
  harness.reduced = true;
  harness.showCards = [...SHOWS, { ...SHOWS[0]!, id: "last", city: "Recife" }];
  harness.openedUrls = [];
  let tree!: ReactTestRenderer;
  const cards = () => tree.root.findAllByType("Press" as never);
  const front = () => cards().at(-1)!.props;
  const gesture = () => tree.root.findAllByType("GestureDetector" as never)[0]!.props.gesture;
  const swipe = (translationX: number, canceled = false) =>
    act(() => gesture().onDeactivate({ translationX, canceled }));
  const render = () => createElement(UpcomingShows, { title: "Upcoming shows" });
  try {
    act(() => {
      tree = create(render());
    });
    assert.equal(cards().length, 3);
    assert.match(front().accessibilityLabel, /Sao Paulo/);
    swipe(15);
    swipe(150, true);
    assert.match(front().accessibilityLabel, /Sao Paulo/);
    swipe(-100);
    assert.match(front().accessibilityLabel, /Bjork/);
    swipe(100);
    assert.match(front().accessibilityLabel, /Daft Punk/);
    assert.equal(front().accessibilityActions[0].label, "Next");
    const focused = cards().at(-1)!;
    act(() => front().onAccessibilityAction({ nativeEvent: { actionName: "next" } }));
    assert.ok(cards().at(-1) === focused, "TalkBack keeps the same link");
    assert.equal(focused.findByType("ArtistImage" as never).props.artist.name, "Radiohead");
    assert.match(front().accessibilityLabel, /Recife/);
    swipe(120);
    assert.match(front().accessibilityLabel, /Sao Paulo/);
    assert.deepEqual(harness.openedUrls, []);
    harness.showCards = SHOWS.slice(0, 1);
    act(() => tree.update(render()));
    assert.equal(gesture().enabled, false);
    assert.equal(front().accessibilityActions, undefined);
  } finally {
    harness.reduced = false;
    act(() => tree?.unmount());
  }
});

test("the visible festival lineup can wrap to every followed name at twice the text size", () => {
  const names = "Radiohead, Bjork, Daft Punk, Jack Johnson, Ana Frango Eletrico";
  harness.fontScale = 2;
  harness.showCards = [{ ...SHOWS[0]!, artistNames: names }];
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    const lineup = tree.root
      .findAllByType("Text" as never)
      .find((row) => row.props.children === names);
    assert.ok(lineup);
    assert.equal(lineup.props.numberOfLines, undefined);
  } finally {
    harness.fontScale = 1;
    act(() => tree?.unmount());
  }
});

test("the next ticket expands and brightens during the drag and resets on cancellation", () => {
  harness.showCards = SHOWS;
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    const pan = tree.root.findAllByType("GestureDetector" as never)[0]!.props.gesture;
    const behind = tree.root
      .findAll((node) => node.type === ("view" as never) && node.props.accessibilityElementsHidden)
      .at(-1)!;
    const position = () => Object.assign({}, ...behind.props.style[1].transform);
    const shade = () => behind.findAllByType("view" as never).at(-1)!.props.style[2].opacity;
    const start = position(),
      tint = shade();
    act(() => pan.onUpdate({ translationX: -190 }));
    assert.ok(position().translateY > start.translateY);
    assert.ok(position().scaleX > start.scaleX && position().scaleX < 1);
    assert.ok(shade() < tint && shade() > 0);
    act(() => pan.onDeactivate({ translationX: -190, canceled: true }));
    assert.deepEqual(position(), start);
    assert.equal(shade(), tint);
  } finally {
    act(() => tree?.unmount());
  }
});

test("the shelf follows a taller ticket during a swipe without a second height animation", () => {
  harness.showCards = SHOWS.slice(0, 2);
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
    });
    const pan = tree.root.findAllByType("GestureDetector" as never)[0]!.props.gesture;
    const views = tree.root.findAllByType("view" as never);
    const measured = views.filter((node) => node.props.onLayout);
    const frame = views.find(
      (node) => Array.isArray(node.props.style) && node.props.style[0]?.overflow === "hidden",
    )!;
    const height = () => frame.props.style[1].height;
    const measure = (i: number, value: number) =>
      act(() => measured[i]!.props.onLayout({ nativeEvent: { layout: { height: value } } }));
    assert.equal(height(), undefined);
    measure(0, 280);
    measure(1, 400);
    measure(2, 200);
    assert.equal(height(), 280);
    act(() => pan.onUpdate({ translationX: 189.5 }));
    assert.equal(height(), 380);
    act(() => pan.onDeactivate({ translationX: 189.5, canceled: true }));
    assert.equal(height(), 280);
    act(() => pan.onUpdate({ translationX: -379 }));
    assert.equal(height(), 480);
    act(() => pan.onDeactivate({ translationX: -379, canceled: false }));
    const finish = (globalThis as typeof globalThis & { __waveTimingDone: (done: boolean) => void })
      .__waveTimingDone;
    act(() => finish(true));
    resetTimedAnimations();
    measure(0, 480);
    assert.equal(height(), 480);
    assert.equal(timedAnimations(), 0);
    measure(1, 200);
    measure(2, 400);
    act(() => pan.onUpdate({ translationX: 189.5 }));
    assert.equal(height(), 380);
    // A feed refresh can replace the stack mid-drag without a new natural measurement.
    harness.showCards = SHOWS.slice(1);
    act(() => tree.update(createElement(UpcomingShows, { title: "Upcoming shows" })));
    assert.equal(height(), 480);
  } finally {
    act(() => tree?.unmount());
  }
});

test("the empty ticket stack offers a pull and logs changes in card count only", () => {
  harness.logs = [];
  harness.showCards = [];
  let renderer: ReactTestRenderer | undefined;
  const draw = () => createElement(UpcomingShows, { title: "Upcoming shows" });
  try {
    act(() => {
      renderer = create(draw());
    });
    harness.pull?.();
    assert.equal(harness.calls, 1);
    act(() =>
      renderer!.update(
        createElement(UpcomingShows, { title: "Upcoming shows", selection: { selecting: true } }),
      ),
    );
    assert.equal(harness.pull, undefined);
    act(() => renderer!.update(draw()));
    assert.equal(typeof harness.pull, "function");
    harness.showCards = SHOWS;
    act(() => renderer!.update(draw()));
    assert.deepEqual(harness.logs, [
      "WaveShows Home cards=0 tickets=0",
      "WaveShows Home cards=3 tickets=3",
    ]);
  } finally {
    harness.showCards = SHOWS;
    act(() => renderer?.unmount());
  }
});

test("the Library's shelf draws the tickets and leaves Home's pull to Home (#3270)", () => {
  harness.logs = [];
  harness.showCards = SHOWS;
  harness.pull = undefined;
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(UpcomingShows, { title: "Upcoming shows", compact: true }));
    });
    assert.equal(harness.pull, undefined);
    assert.ok(renderer!.root.findAllByType("Press" as never).length > 0);
    assert.deepEqual(harness.logs, ["WaveShows Library cards=3 tickets=3"]);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("rapid swipes advance immediately while previous tickets are still returning", () => {
  harness.showCards = SHOWS;
  harness.openedUrls = [];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
  });
  try {
    const links = () => tree.root.findAllByType("Press" as never);
    const front = links().at(-1)!;
    for (const [i, artist] of ["Bjork", "Daft Punk", "Radiohead", "Bjork"].entries()) {
      const pan = tree.root.findAllByType("GestureDetector" as never)[0]!.props.gesture;
      const translationX = i % 2 ? 150 : -150;
      act(() => pan.onUpdate({ translationX }));
      act(() => pan.onDeactivate({ translationX, canceled: false }));
      assert.equal(links().at(-1), front);
      assert.equal(front.findByType("ArtistImage" as never).props.artist.name, artist);
    }
    assert.deepEqual(harness.openedUrls, []);
  } finally {
    act(() => tree.unmount());
  }
});

test("swipes stay live through four overlapping returns and late callbacks after a full turn", () => {
  harness.showCards = [
    ...SHOWS,
    { ...SHOWS[0]!, id: "four", city: "Recife" },
    { ...SHOWS[1]!, id: "five", city: "Belem" },
  ];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
  });
  try {
    const front = () =>
      tree.root.find((node) => {
        if (node.type !== ("Press" as never) || node.props.accessibilityRole !== "link")
          return false;
        for (let parent = node.parent; parent; parent = parent.parent)
          if (parent.props.accessibilityElementsHidden) return false;
        return true;
      });
    const focused = front();
    const swipe = (city: string) => {
      const pan = tree.root.findAllByType("GestureDetector" as never)[0]!.props.gesture;
      act(() => pan.onUpdate({ translationX: -200 }));
      act(() => pan.onDeactivate({ translationX: -379, canceled: false }));
      assert.equal(front(), focused);
      assert.ok(front().props.accessibilityLabel.includes(city));
      return (globalThis as typeof globalThis & { __waveTimingDone: (done: boolean) => void })
        .__waveTimingDone;
    };
    const outdated = swipe("Rio de Janeiro");
    const second = swipe("Curitiba");
    swipe("Recife");
    swipe("Belem");
    const pan = tree.root.findAllByType("GestureDetector" as never)[0]!.props.gesture;
    act(() => pan.onUpdate({ translationX: 140 }));
    for (const city of ["Sao Paulo", "Rio de Janeiro"]) {
      const visible = tree.root.findAll(
        (node) =>
          node.type === ("view" as never) &&
          node.props.accessibilityElementsHidden &&
          Object.assign({}, ...node.props.style).opacity !== 0 &&
          node.findByType("Press" as never).props.accessibilityLabel.includes(city),
      );
      assert.equal(visible.length, 1, "each returning show appears once while dragging");
    }
    swipe("Sao Paulo");
    const current = swipe("Rio de Janeiro");
    act(() => second(true));
    act(() => outdated(true));
    assert.ok(front().props.accessibilityLabel.includes("Rio de Janeiro"));
    swipe("Curitiba");
    act(() => current(true));
    swipe("Recife");
  } finally {
    act(() => tree.unmount());
  }
});

test("a held ticket leans towards the finger, opens nothing, and only the top one mounts it", () => {
  harness.showCards = SHOWS;
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(UpcomingShows, { title: "Upcoming shows" }));
  });
  try {
    const detectors = () => tree.root.findAllByType("GestureDetector" as never);
    assert.equal(detectors().length, 2, "the pile's swipe and the top ticket's hold");
    const front = () => tree.root.findAllByType("Press" as never).at(-1)!;
    const hold = () => detectors()[1]!.props.gesture;
    const plane = () =>
      Object.assign(
        {},
        ...detectors()[1]!
          .findAllByType("view" as never)
          .find((view) => view.props.style?.transform?.[0]?.perspective)!.props.style.transform,
      );
    act(() =>
      front()
        .findAllByType("view" as never)[0]!
        .props.onLayout({ nativeEvent: { layout: { height: 200 } } }),
    );
    act(() => hold().onActivate({ x: 379, y: 0 }));
    assert.equal(front().props.disabled, true);
    assert.deepEqual([plane().rotateX, plane().rotateY], ["9deg", "9deg"]);
    act(() => hold().onUpdate({ x: -50, y: 200 }));
    assert.deepEqual([plane().rotateX, plane().rotateY], ["-9deg", "-9deg"]);
    act(() => hold().onDeactivate({ canceled: true }));
    assert.equal(front().props.disabled, false);
    assert.equal(Number.parseFloat(plane().rotateY), 0);
  } finally {
    act(() => tree.unmount());
  }
});
