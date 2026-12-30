import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ SmartInPlaylists }] = await loadWithStubs<[typeof import("./SmartInPlaylists.tsx")]>(
  [import.meta.resolve("./SmartInPlaylists.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({
      IconPlayerPlayFilled: "play",
      IconPin: "pin",
      IconUsers: "users",
      IconChevronRight: "chevron",
    }),
    "react-native": stubModule(`
      export const View="view", StyleSheet={hairlineWidth:1}, useColorScheme=()=>"light";
      export const useWindowDimensions=()=>({fontScale:1});
    `),
    "@/components/Text": stubModule('export const Text="text";'),
    "@/motion/Press": stubModule('export const Press="press";'),
    "@/motion/menuLongPress": stubModule("export const menuLongPress=fn=>fn;"),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"grey";'),
    "../Mosaic": stubModule('export const Mosaic="mosaic";'),
    "../CoverRing": stubModule('export const FadingCoverRing="ring";'),
    "@/library/TrackList": stubModule(
      "export const songCount=(n,strings)=>strings.library.songCount(n);",
    ),
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>true;"),
    "./madeForYou": stubModule(`
      export const useMadeForYou=()=>["just-arrived","global-top","never-played"].map(id=>({id,songs:[]}));
      export const cardMosaic=()=>[];
    `),
    "./smartPlaylistsShown": stubModule(
      'export const smartPlaylistsShown={useValue:()=>["never-played","just-arrived"]};',
    ),
    "./routes": stubModule("export const openSmartPlaylist=()=>{};"),
    "./SmartPlaylistCards": stubModule("export const openSmartPlaylistActions=()=>{};"),
  },
);

test("enabled Smart rows keep Home order with compact artwork and dividers, and only navigable rows show arrows", () => {
  const screen = (layout: "list" | "grid", selecting = false) =>
    createElement(SmartInPlaylists, { layout, selecting, tile: 148 });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(screen("list"));
  });
  const sizes = () => tree.root.findAllByType("mosaic" as never).map((cover) => cover.props.size);
  const arrows = () => tree.root.findAllByType("chevron" as never).length;
  const lines = () =>
    tree.root.findAllByType("view" as never).filter((v) => v.props.style?.height === 1).length;
  try {
    assert.deepEqual(
      tree.root
        .findAllByType("press" as never)
        .map((row) => row.props.accessibilityLabel.split(",")[0]),
      ["Just arrived", "Never played"],
    );
    assert.deepEqual(sizes(), [44, 44]);
    assert.equal(arrows(), 2);
    assert.equal(lines(), 2);
    act(() => tree.update(screen("list", true)));
    assert.equal(arrows(), 0);
    act(() => tree.update(screen("grid")));
    assert.deepEqual(sizes(), [148, 148]);
    assert.equal(arrows(), 0);
    assert.equal(lines(), 0);
  } finally {
    act(() => tree.unmount());
  }
});
