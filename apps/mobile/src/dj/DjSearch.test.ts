import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  nativeStubs,
  loadWithStubs,
  stubModule,
} from "../perf/renderHarness.ts";

const phone = { answer: { status: "loading" } as object, reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __djSearch: phone });
const [{ DjSearch }] = await loadWithStubs<[typeof import("./DjSearch.tsx")]>(
  [import.meta.resolve("./DjSearch.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      'export const View="view", ScrollView="scroll",Keyboard={dismiss(){}}',
    ),
    "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export {default} from "${countingReanimated}";
    export const useReducedMotion=()=>globalThis.__djSearch.reduced;
  `),
    "@/catalog/cards/ArtistCard": stubModule('export const ArtistCardRow="artist"'),
    "@/catalog/CatalogLine": stubModule('export const CatalogLine="heading"'),
    "@/catalog/grid": stubModule("export const CELL=8,grid={margin:16}"),
    "@/catalog/Skeletons": stubModule('export const TrackSkeletons="loading"'),
    "@/components/Text": stubModule('export const Text="text"'),
    "@/search/SearchField": stubModule('export const SearchField="field"'),
    "@/search/searchIndex": stubModule(
      `export const useSearchIndex=()=>({index:{search:()=>({groups:[{items:[{kind:"artist",artist:{name:"Ana",id:1}}]}]})}})`,
    ),
    "@/search/ytMusicSearch": stubModule(
      "export const useYtMusicSection=()=>[globalThis.__djSearch.answer]",
    ),
  },
);
for (const reduced of [false, true])
  test(
    "online DJ artists replace loading and keep the field and Library target, reduced=" + reduced,
    () => {
      phone.reduced = reduced;
      phone.answer = { status: "loading" };
      const picks: string[] = [];
      const screen = () =>
        createElement(DjSearch, { state: undefined, onPick: (tile) => picks.push(tile.name) });
      let tree!: ReactTestRenderer;
      act(() => {
        tree = create(screen());
      });
      try {
        const field = tree.root.findByType("field" as never);
        act(() => field.props.onChange("Ana"));
        const saved = tree.root.findByType("artist" as never);
        const answer = {
          status: "results",
          query: "Ana",
          songs: [],
          artists: [{ name: "Anahí", browseId: "b" }],
          albums: [],
          playlists: [],
        };
        for (const next of [answer, { status: "loading" }, answer]) {
          phone.answer = next;
          act(() => tree.update(screen()));
          assert.equal(tree.root.findByType("field" as never), field);
          assert.equal(field.props.value, "Ana");
          assert.equal(tree.root.findAllByType("artist" as never)[0], saved);
          assert.equal(tree.root.findAllByType("loading" as never).length, next === answer ? 0 : 1);
          const frames = tree.root.findAll(
            (node) => node.type === ("view" as never) && typeof node.props.entering === "function",
          );
          assert.equal(frames.length, reduced ? 0 : 1);
          if (!reduced)
            assert.equal(
              frames[0]!.findAllByType("artist" as never).length,
              next === answer ? 1 : 0,
            );
        }
        act(() => tree.root.findAllByType("artist" as never)[1]!.props.onPress());
        assert.deepEqual(picks, ["Anahí"]);
      } finally {
        act(() => tree.unmount());
      }
    },
  );
