import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// The Country for shows as a release has it: what's on screen follows a choice at once (#2638).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const shared = "globalThis.__followCountry";
const app: {
  picker: ((close: () => void) => ReactElement) | null;
  asked: string[];
  shows: { id: string; country: string; city: string; startsAt: string }[];
} = { picker: null, asked: [], shows: [] };
Object.assign(globalThis, { __followCountry: app });

const SHOWS = import.meta.resolve("../library/ArtistShows.tsx");
const [
  { FollowCountryRow },
  { followCountry, useFollowCountryName },
  { ArtistShowsList, useArtistShows },
  { ShowStatesRow },
  { showStates },
] = await loadWithStubs<
  [
    typeof import("./FollowCountryRow.tsx"),
    typeof import("./followCountry.ts"),
    typeof import("../library/ArtistShows.tsx"),
    typeof import("./ShowStatesRow.tsx"),
    typeof import("./showStates.ts"),
  ]
>(
  [
    import.meta.resolve("./FollowCountryRow.tsx"),
    import.meta.resolve("./followCountry.ts"),
    SHOWS,
    import.meta.resolve("./ShowStatesRow.tsx"),
    import.meta.resolve("./showStates.ts"),
  ],
  {
    ...stubImports([SHOWS], /^(?:react|@wave\/core|@\/settings\/(?:followCountry|showStates))$/, {
      "./follows": { useFollow: `() => ({ level: "shows" })` },
      "@/settings/followedArtists": { useFollowedArtistsEnabled: `() => true` },
      "@/home/upcomingShowCards": {
        useShowCards: `(followed, country) => { ${shared}.asked.push(country); return ${shared}.shows; }`,
      },
      "@/motion/MotionSlot": { MotionSlot: `"slot"` },
      "@/catalog/TitleHead": { TitleHead: `"title"` },
      "@/components/Text": { Text: `"text"` },
      "@/components/TextButton": { TextButton: `"button"` },
    }),
    ...nativeStubs(),
    "@/native/waveNative": stubModule(`
        export const WaveNative = {
          phoneCountry: () => "BR",
          showCountries: () => [
            { code: "BR", name: "Brazil" },
            { code: "PT", name: "Portugal" },
          ],
        };
      `),
    "@/localisation/localisation": stubModule(`
        import { catalogueOf } from ${core};
        const localisation = { language: "en", strings: catalogueOf("en") };
        export const useLocalisation = () => localisation;
      `),
    "@/library/showsAvailability": stubModule("export const showsConfigured = true;"),
    "@/overlay/overlay": stubModule(
      `export const openOverlay = ({ render }) => { ${shared}.picker = render; };`,
    ),
    "@/settings/SettingsPage": stubModule(`
        import { createElement } from ${react};
        export const SettingsPageRow = (props) => createElement("row", props);
      `),
    "@/settings/ChoiceRow": stubModule(`
        import { createElement } from ${react};
        export const ChoiceRow = (props) => createElement("choice", props);
      `),
    "react-native": stubModule(`
        export const ScrollView = "scroll", View = "view", Linking = {}, AppState = {};
      `),
  },
  { compiled: true },
);

const mount = (element: ReactElement): ReactTestRenderer => {
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(element);
  });
  return tree!;
};
const all = (tree: ReactTestRenderer, type: string) =>
  tree.root.findAll((node) => (node.type as unknown) === type).map((node) => node.props);

afterEach(() =>
  act(() => {
    followCountry.set(null);
    showStates.set([]);
  }),
);

/** Opens [page]'s picker, gives the rows it checks, and chooses [label]. */
const pick = (page: ReactTestRenderer, label: string): string[] => {
  act(() => all(page, "row")[0]!.onPress());
  const picker = mount(app.picker!(() => {}));
  const rows = all(picker, "choice");
  act(() => rows.find((row) => row.label === label)!.onPress());
  act(() => picker.unmount());
  return rows.filter((row) => row.chosen).map((row) => row.label as string);
};

test("the row follows the choice, and the picker checks exactly the row chosen", () => {
  const page = mount(createElement(FollowCountryRow));
  const summary = () => all(page, "row")[0]!.summary;
  assert.equal(summary(), "Brazil");
  assert.deepEqual(pick(page, "Portugal"), ["Phone's region"]);
  assert.equal(summary(), "Portugal");
  assert.deepEqual(pick(page, "Brazil"), ["Portugal"]);
  assert.deepEqual(pick(page, "Phone's region"), ["Brazil"]);
  assert.deepEqual(pick(page, "Phone's region"), ["Phone's region"]);
  act(() => page.unmount());
});

test("the country's name and an artist's shows follow the choice while they stay on screen", () => {
  const Legend = () => {
    useArtistShows("Someone");
    return createElement("legend", { title: useFollowCountryName() });
  };
  const page = mount(createElement(Legend));
  const name = () => all(page, "legend")[0]!.title;
  assert.equal(name(), "Brazil");
  assert.equal(app.asked.at(-1), "BR");
  act(() => followCountry.set("PT"));
  assert.equal(name(), "Portugal");
  assert.equal(app.asked.at(-1), "PT");
  act(() => page.unmount());
});

test("States is offered only for shows in Brazil, and its choice is kept meanwhile", () => {
  const page = mount(createElement(ShowStatesRow));
  act(() => showStates.set(["RJ"]));
  act(() => followCountry.set("PT"));
  assert.equal(all(page, "row").length, 0);
  act(() => followCountry.set("BR"));
  assert.equal(all(page, "row")[0]!.summary, "Rio de Janeiro");
  act(() => page.unmount());
});

test("ticking states updates the row and moves nothing, and All states clears them", () => {
  const page = mount(createElement(ShowStatesRow));
  const summary = () => all(page, "row")[0]!.summary;
  assert.equal(summary(), "All states");
  const open = () => {
    act(() => all(page, "row")[0]!.onPress());
    return mount(app.picker!(() => {}));
  };
  const labels = (card: ReactTestRenderer) => all(card, "choice").map((row) => row.label as string);
  const checked = (card: ReactTestRenderer) =>
    all(card, "choice").flatMap((row) => (row.chosen ? [row.label as string] : []));
  const tick = (card: ReactTestRenderer, label: string) =>
    act(() =>
      all(card, "choice")
        .find((row) => row.label === label)!
        .onPress(),
    );

  let card = open();
  const order = labels(card);
  assert.deepEqual(order.slice(0, 2), ["All states", "Acre"]);
  assert.equal(order.length, 28);
  assert.deepEqual(checked(card), ["All states"]);
  tick(card, "São Paulo");
  tick(card, "Rio de Janeiro");
  assert.deepEqual(checked(card), ["Rio de Janeiro", "São Paulo"]);
  assert.deepEqual(labels(card), order);
  assert.ok(all(card, "choice").every((row) => row.role === "checkbox"));
  assert.equal(summary(), "Rio de Janeiro, São Paulo");
  act(() => card.unmount());

  card = open();
  assert.deepEqual(labels(card).slice(0, 4), ["All states", "Rio de Janeiro", "São Paulo", "Acre"]);
  tick(card, "Rio de Janeiro");
  assert.equal(summary(), "São Paulo");
  tick(card, "All states");
  assert.equal(summary(), "All states");
  assert.deepEqual(checked(card), ["All states"]);
  act(() => card.unmount());
  act(() => page.unmount());
});

test("an artist page's shows and their title follow the states chosen, and only in Brazil", () => {
  const show = { country: "BR", startsAt: "2099-02-01T20:00:00" };
  app.shows = [
    { ...show, id: "sp", city: "Campinas" },
    { ...show, id: "rj", city: "Niterói" },
    { ...show, id: "pt", city: "Lisboa", country: "PT" },
  ];
  const Page = () => {
    const shows = useArtistShows("Someone");
    return createElement(
      "page",
      { ids: shows.map((s) => s.id) },
      createElement(ArtistShowsList, { shows }),
    );
  };
  const page = mount(createElement(Page));
  const ids = () => all(page, "page")[0]!.ids;
  const titles = () => all(page, "title").map((title) => title.label);
  assert.deepEqual([ids(), titles()], [["sp", "rj"], ["Shows in Brazil"]]);
  act(() => showStates.set(["RJ"]));
  assert.deepEqual([ids(), titles()], [["rj"], ["Shows in your states"]]);
  act(() => showStates.set(["AC"]));
  assert.deepEqual([ids(), titles()], [[], []]);
  act(() => followCountry.set("PT"));
  assert.deepEqual([ids(), titles()], [["pt"], ["Shows in Portugal"]]);
  act(() => page.unmount());
  app.shows = [];
});
