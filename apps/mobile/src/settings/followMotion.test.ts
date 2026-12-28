import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";
import { motionDevice, motionStubs } from "./settingsMotionHarness.ts";

const phone = {
  strings: catalogueOf("en"),
  dismissed: [] as string[],
  played: {
    recent: [],
    allTime: Array.from({ length: 12 }, (_, i) => ({
      name: "Band " + i,
      countedPlays: 30 - i,
      item: {},
    })),
  },
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __followMotion: phone });
const modules = [import.meta.resolve("./FollowSuggestions.tsx")];
const [{ FollowSuggestions }] = await loadWithStubs<[typeof import("./FollowSuggestions.tsx")]>(
  modules as never,
  {
    ...stubImports(modules, /^(?:react|@wave\/core|@\/motion\/rowTransition)$/, {
      "react-native": { View: '"view"' },
      "@/localisation/localisation": {
        useLocalisation: "()=>globalThis.__followMotion",
        currentLocalisation: "()=>globalThis.__followMotion",
      },
      "@/library/followSuggestions": {
        useFollowSuggestionPlayed: "()=>globalThis.__followMotion.played",
      },
      "@/library/follows": { useFollowsRead: "()=>true" },
      "@/library/followSuggestionDismissals": {
        useDismissedFollowSuggestions: "()=>globalThis.__followMotion.dismissed",
        dismissFollowSuggestion: "async key=>{globalThis.__followMotion.dismissed=[key]}",
      },
      "./FollowLevelIcons": { FollowArtistRow: '"artist"' },
      "@/components/TextButton": { TextButton: '"more"' },
    }),
    ...motionStubs,
  },
);

test("dismissal and Show More preserve surviving artist controls and animate their positions", async () => {
  for (const reduced of [false, true]) {
    motionDevice.reduced = reduced;
    phone.dismissed = [];
    const render = () =>
      createElement(FollowSuggestions, { enabled: true, hidden: false, follows: [] });
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(render());
    });
    const rows = () => tree.root.findAllByType("artist" as never);
    const more = () => tree.root.findByType("more" as never);
    const second = rows()[1]!;
    const button = more();
    assert.equal(rows().length, 5);
    await act(async () => {
      rows()[0]!.props.trailing.props.children[1].props.onPress();
      tree.update(render());
    });
    assert.ok(rows()[0] === second);
    assert.equal(rows()[4]!.props.artist.name, "Band 5");
    act(() => button.props.onPress());
    assert.equal(rows().length, 10);
    assert.ok(rows()[0] === second && button === more());
    const frames = tree.root.findAll(
      (node) => typeof node.type === "string" && !!node.props.layout,
    );
    assert.equal(frames.length, reduced ? 0 : 11);
    act(() => tree.unmount());
  }
});
