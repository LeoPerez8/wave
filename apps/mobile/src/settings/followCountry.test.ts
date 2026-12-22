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
} = { picker: null, asked: [] };
Object.assign(globalThis, { __followCountry: app });

const SHOWS = import.meta.resolve("../library/ArtistShows.tsx");
const [{ FollowCountryRow }, { followCountry, useFollowCountryName }, { useArtistShows }] =
  await loadWithStubs<
    [
      typeof import("./FollowCountryRow.tsx"),
      typeof import("./followCountry.ts"),
      typeof import("../library/ArtistShows.tsx"),
    ]
  >(
    [
      import.meta.resolve("./FollowCountryRow.tsx"),
      import.meta.resolve("./followCountry.ts"),
      SHOWS,
    ],
    {
      ...stubImports([SHOWS], /^(?:react|@wave\/core|@\/settings\/followCountry)$/, {
        "./follows": { useFollow: `() => null` },
        "@/settings/followedArtists": { useFollowedArtistsEnabled: `() => true` },
        "@/home/upcomingShowCards": {
          useShowCards: `(followed, country) => { ${shared}.asked.push(country); return []; }`,
        },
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
      "@/library/showNotifications": stubModule("export const showsConfigured = true;"),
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

afterEach(() => act(() => followCountry.set(null)));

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
