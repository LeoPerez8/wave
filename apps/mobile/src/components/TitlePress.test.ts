import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A tap on Home's title opens Adjust recommendations and its long press Edit Home; the Library's
// title stays long press only.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

// Records each card a title opens, by its label.
const opened = stubModule(`export const opened = [];`);
const openedSpecifier = JSON.stringify(opened);

// Records each haptic, by its kind.
const haptics = stubModule(`
  export const ticks = [];
  export const selectionAsync = async () => { ticks.push("selection"); };
  export const impactAsync = async () => { ticks.push("impact"); };
  export const ImpactFeedbackStyle = { Light: "light" };
`);

const [
  { TitlePress },
  { homeTitleLongPress },
  { libraryShelfTitleLongPress },
  openedModule,
  hapticsModule,
] = await loadWithStubs<
  [
    typeof import("./TitleLongPress.tsx"),
    typeof import("../home/homeArrangement.tsx"),
    typeof import("../library/libraryShelf.ts"),
    { opened: string[] },
    { ticks: string[] },
  ]
>(
  [
    import.meta.resolve("./TitleLongPress.tsx"),
    import.meta.resolve("../home/homeArrangement.tsx"),
    import.meta.resolve("../library/libraryShelf.ts"),
    opened,
    haptics,
  ],
  {
    ...nativeStubs(),
    "expo-haptics": haptics,
    ...iconStubs({ IconDots: "IconDots" }),
    "@/localisation/localisation": stubModule(`
        import { catalogueOf } from ${core};
        export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
        export const useLocalisation = currentLocalisation;
      `),
    "@/motion/Press": stubModule(`
        import { createElement } from ${react};
        export const Press = (props) => createElement("press", props, props.children);
      `),
    "./IconButton": stubModule(`export const IconButton = "iconButton";`),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => undefined;`),
    "@/overlay/overlay": stubModule(`
        import { opened } from ${openedSpecifier};
        export const openOverlay = ({ label }) => { opened.push(label); };
      `),
    "@/overlay/titleChoices": stubModule(`
        import { opened } from ${openedSpecifier};
        export const openTitleChoices = ({ label }) => { opened.push(label); };
      `),
    "./LibraryEditor": stubModule(`export const openLibraryEditor = () => {};`),
    "./DiscoverSettings": stubModule(`
        import { opened } from ${openedSpecifier};
        export const openDiscoverSettings = () => { opened.push("discover"); };
      `),
    "./HomeEditor": stubModule(`export const HomeEditorCard = "homeEditor";`),
    "./homeTitleHint": stubModule(`
        import { opened } from ${openedSpecifier};
        export const homeTitleMenuOpened = () => { opened.push("hint: menu opened"); };
      `),
    "./homeArrangementSetting": stubModule(`
        export const currentHomeArrangement = () => undefined;
        export const setHomeArrangement = () => {};
        export const useHomeArrangement = () => undefined;
      `),
    "@/lib/persistedSetting": stubModule(`
        export const persistedSetting = () => ({ get: () => "recentlyAdded", set: () => {}, useValue: () => "recentlyAdded" });
      `),
  },
);

const { catalogueOf } = await import("@wave/core");
const strings = catalogueOf("en");

type TitleCard = Parameters<typeof TitlePress>[0]["titleLongPress"];
/** The title's press, its children given as `createElement`'s own. */
type TitleProps = (props: { titleLongPress: TitleCard }) => ReturnType<typeof TitlePress>;

/** The press a title is drawn in, with its props. */
const titlePress = (titleLongPress: TitleCard): ReactTestInstance => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(
      createElement(TitlePress as TitleProps, { titleLongPress }, "Wave" as ReactNode),
    );
  });
  return renderer!.root.findByType("press" as never);
};

const tapped = (press: ReactTestInstance): string[] => {
  openedModule.opened.length = 0;
  (press.props.onPress as (() => void) | undefined)?.();
  return [...openedModule.opened];
};

test("a tap on Home's title opens Adjust recommendations, anchored to the title, and ends the waves' hint", () => {
  const press = titlePress(homeTitleLongPress(strings, true));
  assert.deepEqual(tapped(press), ["hint: menu opened", "discover"]);
  assert.equal(press.props.opensMenu, true, "the card anchors to the title and keeps it lit");
});

test("with YT Music off, a tap on Home's title opens Edit Home", () => {
  const press = titlePress(homeTitleLongPress(strings, false));
  assert.deepEqual(tapped(press), ["hint: menu opened", strings.home.edit]);
});

test("Home's title ticks on the tap itself, not as a finger lands, so a scroll or a long press doesn't", () => {
  const press = titlePress(homeTitleLongPress(strings, true));
  assert.equal(press.props.haptic, undefined, "no tick on press-in");
  hapticsModule.ticks.length = 0;
  tapped(press);
  assert.deepEqual(hapticsModule.ticks, ["selection"]);
  hapticsModule.ticks.length = 0;
  (press.props.onLongPress as () => void)();
  assert.deepEqual(hapticsModule.ticks, ["impact"], "a long press ticks once");
});

test("a long press on Home's title opens Edit Home", () => {
  const press = titlePress(homeTitleLongPress(strings, true));
  openedModule.opened.length = 0;
  (press.props.onLongPress as () => void)();
  assert.deepEqual(openedModule.opened, ["hint: menu opened", strings.home.edit]);
});

test("a tap on the Library's title opens nothing", () => {
  const press = titlePress(libraryShelfTitleLongPress);
  assert.equal(press.props.onPress, undefined);
  assert.notEqual(press.props.opensMenu, true);
  assert.deepEqual(tapped(press), []);
});

test("TalkBack reads Home's title as an Adjust recommendations button, with Edit Home as its long press", () => {
  const press = titlePress(homeTitleLongPress(strings, true));
  assert.equal(press.props.accessibilityRole, "button");
  assert.equal(press.props.accessibilityLabel, strings.home.adjustRecommendations);
  assert.equal(press.props.accessibilityHint, undefined);
  assert.deepEqual(press.props.accessibilityActions, [
    { name: "longpress", label: strings.home.edit },
  ]);
  openedModule.opened.length = 0;
  (press.props.onAccessibilityAction as (event: unknown) => void)({
    nativeEvent: { actionName: "longpress" },
  });
  assert.deepEqual(openedModule.opened, ["hint: menu opened", strings.home.edit]);
});

test("TalkBack reads the Library's title as a header with the long-press hint", () => {
  const press = titlePress(libraryShelfTitleLongPress);
  assert.equal(press.props.accessibilityRole, "header");
  assert.equal(
    press.props.accessibilityHint,
    strings.settings.titleLongPressHint(libraryShelfTitleLongPress.label),
  );
});
