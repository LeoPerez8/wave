import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

const phone = {
  menu: null as ReactElement | null,
  actions: [] as string[],
  country: "Brazil",
  shows: "available",
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, followMenu: phone });
const row = import.meta.resolve("./FollowLevelIcons.tsx");
const menu = import.meta.resolve("../overlay/MenuChoices.tsx");
const [{ FollowArtistRow }] = await loadWithStubs<[typeof import("./FollowLevelIcons.tsx")]>(
  [row],
  {
    ...stubImports(
      [row, menu, import.meta.resolve("../overlay/MenuRow.tsx")],
      /^react$|^@wave\/core$|MenuChoices$|MenuRow$|textVariants$|catalog\/grid$|sheetDrag$/,
      {
        "@/components/IconButton": { IconButton: '"button"' },
        "@/components/TextButton": { TextButton: '"press"' },
        "@/components/Text": { Text: '"text"' },
        "@/catalog/ArtistImage": { ArtistImage: '"image"' },
        "@/library/showsAvailability": {
          useShowsAvailability: "()=>globalThis.followMenu.shows",
        },
        "@/library/follows": {
          setArtistFollow: "async (_, level)=>globalThis.followMenu.actions.push(level)",
          unfollowWithUndo: 'async ()=>globalThis.followMenu.actions.push("unfollow")',
        },
        "@/motion/MotionPresence": {
          MotionPresence: "({ shown, children }) => (shown ? children : null)",
        },
        "@/motion/MotionSwap": { MotionSwap: "({children})=>children" },
        "./followCountry": { useFollowCountryName: "()=>globalThis.followMenu.country" },
        "@/overlay/overlay": {
          openOverlay: "({render})=>{globalThis.followMenu.menu=render(()=>{})}",
        },
        "./CardEntries": { CardEntries: '"entries"' },
        "@/playback/actionIcons": { ACTION_ICONS: 'new Proxy({}, { get: () => "icon" })' },
        "@/theme/useThemeColor": { useThemeColor: '()=>["foreground", "accent"]' },
        "@/catalog/Hairline": { Hairline: '"hairline"' },
        "./flow": { useOverlayFlow: '()=>"down"' },
      },
    ),
    ...nativeStubs(),
    "@/motion/Press": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Press = props => createElement("pressable", props, props.children);
    `),
    ...iconStubs({ IconCheck: "check" }),
    "./overlay": stubModule(
      `import {createContext} from ${JSON.stringify(import.meta.resolve("react"))}; export const OverlayContentWidth=createContext(320);`,
    ),
  },
);

const openMenu = (level: "shows" | "releases" | null, country: string, shows: string) => {
  Object.assign(phone, { country, shows, menu: null, actions: [] });
  const artist = {
    key: "a",
    name: "Aster",
    level: level ?? ("releases" as const),
    followedAt: 0,
    deezerId: null,
    ytBrowseId: null,
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(FollowArtistRow, {
        artist,
        image: { name: artist.name, thumbPath: null, artworkPath: null },
        follow: level === null ? null : artist,
        onOpen: () => {},
      }),
    );
  });
  assert.equal(tree.root.findAll((n) => n.props.style?.borderBottomWidth > 0).length, 1);
  const button = tree.root.findByType("button" as never).props;
  act(() => button.onPress());
  const line = tree.root.findAllByType("text" as never)[1]?.props;
  assert.ok(phone.menu, "the overflow action prepares its menu");
  act(() => tree.update(phone.menu!));
  const entries = tree.root
    .findAllByType("pressable" as never)
    .filter((node) => node.props.accessibilityRole === "button");
  return { button, line, entries, close: () => act(() => tree.unmount()) };
};

test("the follow menu has distinct rows for releases, shows and unfollow", async (t) => {
  const warnings = t.mock.method(console, "error", () => {});
  const { button, entries, line, close } = openMenu("shows", "Brazil", "available");
  assert.equal(button.opensMenu, true);
  assert.equal(button.accessibilityLabel, "Aster, Following, New releases and shows in Brazil");
  assert.deepEqual(
    entries.map((n) => n.props.accessibilityLabel),
    ["New releases", "New releases and shows in Brazil", "Unfollow"],
  );
  assert.deepEqual(
    entries.map((n) => n.props.accessibilityState?.selected),
    [false, true, undefined],
  );
  assert.equal(entries[1]!.findAllByType("check" as never).length, 1);
  assert.equal(entries[2]!.findByType("text" as never).props.tone, "foreground");
  assert.ok(!warnings.mock.calls.some((c) => String(c.arguments[0]).includes("same key")));
  assert.ok(line);
  assert.equal(line.children, "New releases and shows in Brazil");
  assert.equal(line.numberOfLines, undefined);
  for (const entry of entries) await act(async () => entry.props.onPress());
  assert.deepEqual(phone.actions, ["releases", "shows", "unfollow"]);
  close();
});

test("a search result needs a country to offer a new shows follow", () => {
  const { button, entries, line, close } = openMenu(null, "", "available");
  assert.equal(button.accessibilityLabel, "Aster, Follow");
  assert.equal(line, undefined);
  assert.deepEqual(
    entries.map((n) => n.props.accessibilityLabel),
    ["New releases"],
  );
  close();
});

test("a synced shows follow stays selected without a country or service", () => {
  const { button, entries, line, close } = openMenu("shows", "", "signIn");
  assert.equal(button.accessibilityLabel, "Aster, Following, New releases and shows");
  assert.equal(line?.children, "New releases and shows");
  assert.equal(entries[1]!.props.accessibilityLabel, "New releases and shows");
  assert.equal(entries[1]!.props.accessibilityState.selected, true);
  close();
});

test("the releases level is named and checked while shows are unavailable", () => {
  const { button, entries, line, close } = openMenu("releases", "Brazil", "signIn");
  assert.equal(button.accessibilityLabel, "Aster, Following, New releases");
  assert.equal(line?.children, "New releases");
  assert.deepEqual(
    entries.map((n) => n.props.accessibilityLabel),
    ["New releases", "Unfollow"],
  );
  assert.equal(entries[0]!.props.accessibilityState.selected, true);
  close();
});
