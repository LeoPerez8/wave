import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

const phone = { menu: null as ReactElement | null, actions: [] as string[] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, followMenu: phone });
const row = import.meta.resolve("./FollowLevelIcons.tsx");
const menu = import.meta.resolve("../overlay/MenuChoices.tsx");
const [{ FollowArtistRow }] = await loadWithStubs<[typeof import("./FollowLevelIcons.tsx")]>(
  [row],
  {
    ...stubImports(
      [row, menu],
      /^react$|^@wave\/core$|MenuChoices$|textVariants$|catalog\/grid$|sheetDrag$/,
      {
        "@/components/IconButton": { IconButton: '"button"' },
        "@/components/TextButton": { TextButton: '"press"' },
        "@/components/Text": { Text: '"text"' },
        "@/catalog/ArtistImage": { ArtistImage: '"image"' },
        "@/library/showNotifications": {
          useShowsAvailability: '()=>"available"',
          askShowNotifications: "async()=>{}",
          showsNotificationsEnabled: "()=>true",
        },
        "@/library/follows": {
          setArtistFollow: "async (_, level)=>globalThis.followMenu.actions.push(level)",
          unfollowWithUndo: 'async ()=>globalThis.followMenu.actions.push("unfollow")',
        },
        "./followCountry": { useFollowCountryName: '()=>"Brazil"' },
        "@/overlay/overlay": {
          openOverlay: "({render})=>{globalThis.followMenu.menu=render(()=>{})}",
        },
        "./CardEntries": { CardEntries: '"entries"' },
        "./MenuRow": { MenuRow: '"entry"' },
        "./flow": { useOverlayFlow: '()=>"down"' },
      },
    ),
    ...nativeStubs(),
    "./overlay": stubModule(
      `import {createContext} from ${JSON.stringify(import.meta.resolve("react"))}; export const OverlayContentWidth=createContext(320);`,
    ),
  },
);

test("the follow menu has distinct rows for releases, shows and unfollow", async (t) => {
  const warnings = t.mock.method(console, "error", () => {});
  const artist = {
    key: "a",
    name: "Aster",
    level: "shows" as const,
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
        follow: artist,
        onOpen: () => {},
        line: "New releases and shows in Brazil",
      }),
    );
  });
  assert.equal(tree.root.findAll((n) => n.props.style?.borderBottomWidth > 0).length, 1);
  act(() => tree.root.findByType("button" as never).props.onPress());
  const line = tree.root.findAllByType("text" as never)[1]!.props;
  act(() => tree.update(phone.menu!));
  const entries = tree.root.findAllByType("entry" as never);
  assert.deepEqual(
    entries.map((n) => n.props.label),
    ["New releases", "New releases and shows in Brazil", "Unfollow"],
  );
  assert.ok(!warnings.mock.calls.some((c) => String(c.arguments[0]).includes("same key")));
  assert.equal(line.numberOfLines, undefined);
  for (const entry of entries) await act(async () => entry.props.onPress());
  assert.deepEqual(phone.actions, ["releases", "shows", "unfollow"]);
  act(() => tree.unmount());
});
