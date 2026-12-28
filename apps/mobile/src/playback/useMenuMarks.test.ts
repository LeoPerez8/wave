import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { entriesOnce } from "./menuOnce.ts";

const stars = new Set<number>();
const disliked = new Set<string>();
const listeners = new Set<() => void>();
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  menuMarks: { stars, disliked, listen },
});

const [{ useMenuMarks }] = await loadWithStubs<[typeof import("./useMenuMarks.ts")]>(
  [import.meta.resolve("./useMenuMarks.ts")],
  {
    "@/library/favorites": stubModule(
      "export const subscribeSongStars=globalThis.menuMarks.listen, favoriteIdsNow=()=>globalThis.menuMarks.stars, ytSongStarredNow=()=>false",
    ),
    "@/library/dislikes": stubModule(
      "export const onDislikesChanged=globalThis.menuMarks.listen, dislikedSongsNow=()=>globalThis.menuMarks.disliked",
    ),
    "@/library/dislikeSongs": stubModule("export const ytSongDislikedNow=()=>false"),
    "@/ytmusic/libraryFinder": stubModule("export const knownLibraryFinder=()=>null"),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({strings:{itemActions:{labels:{favorite:"Star", removeDislike:"Undo"}}}})',
    ),
  },
);

test("disliking a starred song replaces both controls and Undo acts on the new mark", async () => {
  stars.add(7);
  const actions = () => [
    { action: stars.has(7) ? "unfavorite" : "favorite" },
    { action: "share" },
    { action: disliked.has("7") ? "removeDislike" : "dislike" },
  ];
  const options = entriesOnce({
    open: actions,
    tap: async () => ({
      entries: actions(),
      run: ({ action }) => {
        if (action === "dislike") {
          stars.delete(7);
          disliked.add("7");
        }
        if (action === "removeDislike") disliked.delete("7");
        for (const notify of listeners) notify();
      },
    }),
    finish: () => assert.fail("closed the menu"),
    failed: (error) => {
      throw error;
    },
  }).map(({ entry, press, reverse }) => ({
    ...entry,
    label: entry.action,
    onPress: press,
    reverse,
  }));
  function Menu() {
    const entries = useMenuMarks(options, { song: { id: 7 } as never });
    return createElement("menu", { entries });
  }
  let host: ReturnType<typeof create> | undefined;
  await act(() => {
    host = create(createElement(Menu));
  });
  const rows = () => host!.root.findByType("menu" as never).props.entries as typeof options;
  const press = async () => {
    await act(async () => {
      rows().at(-1)?.onPress();
    });
  };
  await press();
  assert.deepEqual(
    rows().map((row) => row.label),
    ["Star", "share", "Undo"],
  );
  await press();
  assert.deepEqual(
    rows().map((row) => row.label),
    ["Star", "share", "dislike"],
  );
  await act(() => host!.unmount());
  assert.equal(listeners.size, 0);
});
