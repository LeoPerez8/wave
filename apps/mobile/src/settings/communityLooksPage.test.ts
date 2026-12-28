import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { catalogueOf } from "@wave/core";
import { motionStubs, motionDevice } from "./settingsMotionHarness.ts";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// See All under Community Looks: what stands in Load More's place while the next page loads, and
// once it couldn't (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const words = catalogueOf("en").looks;
const phone = { gallery: {}, asked: 0, words };
Object.assign(globalThis, { __looksPage: phone });

const MODULES = [import.meta.resolve("../app/settings/community-looks.tsx")];
const [{ default: CommunityLooksScreen }] = await loadWithStubs<
  [typeof import("../app/settings/community-looks.tsx")]
>(
  MODULES as never,
  {
    ...stubImports(MODULES, /^(?:react|@wave\/core)$/, {
      "@/settings/LooksSettingsSection": { CommunityLookCard: `"card"` },
      "react-native": { View: `"view"` },
      "@/components/Text": { Text: `"words"` },
      "@/components/TextButton": { TextButton: `"button"` },
      "@/localisation/localisation": {
        useLocalisation: `() => ({ strings: { looks: globalThis.__looksPage.words } })`,
      },
      "@/settings/communityLooks": {
        loadMoreCommunityLooks: `() => { globalThis.__looksPage.asked++; }`,
        useCommunityLooks: `() => globalThis.__looksPage.gallery`,
      },
      "@/settings/looks": { usePreviewedLook: `() => null`, useCheckedLookId: `() => null` },
      "@/settings/SettingsPage": { SettingsNote: `"words"`, SettingsPageScreen: `"page"` },
    }),
    ...motionStubs,
  },
  { compiled: true },
);

const opened = (nextPage: string) => {
  phone.gallery = { status: "loaded", looks: [{ id: "a" }], more: true, nextPage };
  phone.asked = 0;
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(CommunityLooksScreen));
  });
  const { root } = tree!;
  const lines = root.findAllByType("words" as never).map((each) => each.props.children as string);
  const buttons = root.findAllByType("button" as never).map((each) => each.props);
  act(() => tree!.unmount());
  return { lines, buttons };
};

test("Load More gives way to Loading, then to why it couldn't with Try Again", () => {
  const idle = opened("idle");
  assert.deepEqual(
    idle.buttons.map(({ label }) => label),
    [words.loadMore],
  );

  const loading = opened("loading");
  assert.deepEqual(loading.buttons, []);
  assert.ok(loading.lines.includes(words.loading));

  const failed = opened("failed");
  assert.ok(failed.lines.includes(words.galleryOffline));
  assert.deepEqual(
    failed.buttons.map(({ label }) => label),
    [words.retry],
  );
  failed.buttons[0]!.onPress();
  assert.equal(phone.asked, 1);
});

test("a failed next page can retry and append without replacing the first card", () => {
  for (const reduced of [false, true]) {
    motionDevice.reduced = reduced;
    phone.gallery = { status: "loaded", looks: [{ id: "a" }], more: true, nextPage: "loading" };
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(CommunityLooksScreen));
    });
    const cards = () => tree.root.findAllByType("card" as never);
    const first = cards()[0];
    function show(nextPage: string, more = true) {
      phone.gallery = {
        status: "loaded",
        looks: more ? [{ id: "a" }] : [{ id: "a" }, { id: "b" }],
        more,
        nextPage,
      };
      act(() => tree.update(createElement(CommunityLooksScreen)));
      assert.ok(cards()[0] === first);
    }
    show("failed");
    assert.equal(tree.root.findByType("button" as never).props.label, words.retry);
    show("loading");
    assert.equal(tree.root.findAllByType("button" as never).length, 0);
    show("idle", false);
    assert.equal(cards().length, 2);
    assert.equal(typeof cards()[1]!.parent!.props.entering, reduced ? "undefined" : "function");
    act(() => tree.unmount());
  }
});
