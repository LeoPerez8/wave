import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { nativeStubs, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const phone = { answer: { status: "loading" } as object };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __djSearch: phone });
const [{ DjSearch }] = await loadWithStubs<[typeof import("./DjSearch.tsx")]>(
  [import.meta.resolve("./DjSearch.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      'export const View="view", ScrollView="scroll",Keyboard={dismiss(){}}',
    ),
    "@/catalog/cards/ArtistCard": stubModule('export const ArtistCardRow="artist"'),
    "@/catalog/CatalogLine": stubModule('export const CatalogLine="heading"'),
    "@/catalog/grid": stubModule("export const CELL=8,grid={margin:16}"),
    "@/catalog/Skeletons": stubModule('export const TrackSkeletons="loading"'),
    "@/components/Text": stubModule('export const Text="text"'),
    "@/search/SearchField": stubModule('export const SearchField="field"'),
    "@/search/searchIndex": stubModule(
      `export const useSearchIndex=()=>({index:{search:(query)=>({groups:query==="Ana"?[{items:[{kind:"artist",artist:{name:"Ana",id:1}}]}]:[]})}})`,
    ),
    "@/search/ytMusicSearch": stubModule(
      "export const useYtMusicSection=()=>[globalThis.__djSearch.answer]",
    ),
  },
);
test("online DJ artists replace loading and keep the field and Library target", () => {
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
      assert.equal(tree.root.findAllByType("artist" as never).length, next === answer ? 2 : 1);
    }
    act(() => tree.root.findAllByType("artist" as never)[1]!.props.onPress());
    assert.deepEqual(picks, ["Anahí"]);
  } finally {
    act(() => tree.unmount());
  }
});

test("an online-only DJ answer is visible even before a second native layout event", () => {
  phone.answer = { status: "hidden" };
  const picks: string[] = [];
  const screen = () =>
    createElement(DjSearch, { state: undefined, onPick: (tile) => picks.push(tile.name) });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(screen());
  });
  try {
    // Android can measure the empty field before the online answer arrives.
    const scroll = tree.root.findByType("scroll" as never);
    act(() => {
      for (const node of scroll.findAllByType("view" as never)) {
        node.props.onLayout?.({ nativeEvent: { layout: { height: 0 } } });
      }
    });
    act(() => tree.root.findByType("field" as never).props.onChange("zimbra"));
    phone.answer = { status: "loading" };
    act(() => tree.update(screen()));
    phone.answer = {
      status: "results",
      query: "zimbra",
      songs: [],
      albums: [],
      playlists: [],
      artists: [{ name: "Zimbra", browseId: "b" }],
    };
    act(() => tree.update(screen()));
    const artist = scroll.findByType("artist" as never);
    for (let node = artist.parent; node && node !== scroll; node = node.parent) {
      const style = Object.assign({}, ...[node.props.style].flat());
      assert.ok(
        !(style.overflow === "hidden" && style.height === 0),
        "answer clipped to zero height",
      );
    }
    act(() => artist.props.onPress());
    assert.deepEqual(picks, ["Zimbra"]);
  } finally {
    act(() => tree.unmount());
  }
});
