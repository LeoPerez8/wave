import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stillFlights,
  stubImports,
  stubModule,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

const urls = [
  import.meta.resolve("../collaboration/LibraryInvites.tsx"),
  import.meta.resolve("../collaboration/CollaborationScreen.tsx"),
  import.meta.resolve("../app/library/playlist-timeline/[id]/version.tsx"),
  import.meta.resolve("../catalog/PlaylistHead.tsx"),
] as const;
const invite = { id: "1", accountId: "a", name: "Ana", from: { name: "Ana" }, songCount: 1 };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  playlistMotion: { invites: [invite] },
});
const [{ LibraryInvites }, { CollaborationScreen }, { default: Version }, { PlaylistHead }] =
  await loadWithStubs<
    [
      typeof import("../collaboration/LibraryInvites.tsx"),
      typeof import("../collaboration/CollaborationScreen.tsx"),
      typeof import("../app/library/playlist-timeline/[id]/version.tsx"),
      typeof import("../catalog/PlaylistHead.tsx"),
    ]
  >(urls, {
    ...nativeStubs(),
    ...stubImports(
      urls,
      /^react$|^react-native$|^react-native-reanimated$|^@wave\/core$|playlistTimelinePresentation$|localisation$|^@\/motion\/(Crossfade|MotionSlot)$/,
      {
        "./PersonLine": { PersonLine: '"person"' },
        "@/catalog/Hairline": { Hairline: '"divider"' },
        "@/catalog/Mosaic": { Mosaic: '"mosaic"' },
        "./InviteAnswerButtons": { InviteAnswerButtons: '"answers"' },
        "@/components/ScreenHeader": { ScreenHeader: '"header"' },
        "@/pageGradient/PageGradient": { PageTopGradient: '"gradient"' },
        "@/components/CompactTitle": { CompactTitleMark: '"mark"' },
        "@/library/hooks": { usePlaylist: "()=>null" },
        "./invites": {
          useReceivedInvites: "()=>globalThis.playlistMotion.invites",
          usePendingInvites: "()=>globalThis.playlistMotion.invites",
        },
        "@/catalog/grid": { CELL: "8", grid: "{rowCover:48,margin:24}" },
        "@/catalog/CatalogLine": { CatalogLine: '"line"' },
        "@/components/DisclosureSection": { DisclosureSection: '"disclosure"' },
        "@/components/Text": { Text: '"text"' },
        "@/components/TextButton": { TextButton: '"button"' },
        "@/motion/MotionRow": { MotionRow: "({children})=>children" },
        "@/motion/MotionSwap": { MotionSwap: "({children})=>children" },
        "@/motion/Press": { Press: '"press"' },
        "@/library/playlistTimeline": {
          useCurrentPlaylistTimelineSongs: "()=>[]",
          usePlaylistTimelineVersion:
            '()=>({at:0,kind:"baseline",songs:[{id:"1",artists:[],title:"Song",source:"stream"}]})',
        },
        "@/library/collaborativePlaylists": { useShownCollaborations: "()=>new Map()" },
        "@/songs/SongRow": { HistoricalSongRow: '"song"' },
        "@/catalog/Artwork": { Artwork: '"art"' },
        "@/catalog/PlayShuffle": { PlayShuffle: '"play"', LineWithActions: '"line"' },
        "@/catalog/Skeletons": {
          PlayShuffleSkeleton: '"loading"',
          HiddenSkeletonBox: '"box"',
          HiddenSkeletonLine: '"placeholder"',
        },
      },
    ),
    ...stillFlights,
    "@/catalog/playlistFlight": stubModule(
      'export const PlaylistCover="mosaic", playlistCoverSize=(width)=>width-48',
    ),
    "@/motion/FlightLayer": stubModule("export const FlightEnd=({children})=>children"),
    "react-native": stubModule(
      `import {createElement} from "${import.meta.resolve("react")}"; export const View="view",useWindowDimensions=()=>({width:400}),FlatList=({data,renderItem,ListFooterComponent})=>createElement("list",null,renderItem({item:data[0],index:0}),ListFooterComponent)`,
    ),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; import Animated from "${countingReanimated}"; export default {...Animated,ScrollView:"scroll"}; export const LayoutAnimationConfig=({children})=>children; const chain={delay:()=>chain,duration:()=>chain,reduceMotion:()=>chain}; export const FadeIn=chain,FadeOut=chain,ReduceMotion={Never:"never"};`,
    ),
  });
const mount = async (node: ReactElement) => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(node);
  });
  return tree;
};
const measure = (tree: ReactTestRenderer, height: number) =>
  tree.root
    .findAll((node) => typeof node.type === "string" && typeof node.props.onLayout === "function")
    // The members' slot comes before the invites'.
    .at(-1)!
    .props.onLayout({ nativeEvent: { layout: { height } } });
for (const [name, page] of [
  ["received", () => createElement(LibraryInvites)],
  [
    "sent",
    () =>
      createElement(CollaborationScreen, {
        playlist: { id: 1 },
        collaboration: { members: [], owned: true },
      } as never),
  ],
] as const)
  test(`the last ${name} invitation leaves with its heading and can return mid-collapse`, async () => {
    const state = (globalThis as unknown as { playlistMotion: { invites: (typeof invite)[] } })
      .playlistMotion;
    const tree = await mount(page());
    try {
      resetTimedAnimations();
      measure(tree, 156);
      assert.equal(timedAnimations(), 0);
      state.invites = [];
      await act(() => tree.update(page()));
      measure(tree, 0);
      assert.equal(timedAnimations(), 1);
      state.invites = [invite];
      await act(() => tree.update(page()));
      measure(tree, 156);
      assert.equal(timedAnimations(), 2);
    } finally {
      state.invites = [invite];
      await act(() => tree.unmount());
    }
  });

test("selecting a missing song opens only the recovery footer", async () => {
  const tree = await mount(createElement(Version));
  try {
    const song = tree.root.findByType("song" as never);
    resetTimedAnimations();
    measure(tree, 0);
    await act(() => song.props.onToggle("1"));
    measure(tree, 48);
    assert.equal(timedAnimations(), 1);
    assert.equal(tree.root.findByType("song" as never), song);
    assert.equal(tree.root.findAllByType("button" as never).length, 1);
    await act(() => song.props.onToggle("1"));
    measure(tree, 0);
    assert.equal(timedAnimations(), 2);
    assert.equal(tree.root.findAllByType("button" as never).length, 0);
  } finally {
    await act(() => tree.unmount());
  }
});

test("the cover, title, duration and actions swap once, independently of progress", async () => {
  const head = (loading: boolean, tick: number) =>
    createElement(PlaylistHead, {
      model: {
        loading,
        cover: loading ? undefined : { kind: "artwork", url: null },
        title: loading ? undefined : "Night",
        furniture: loading ? null : "12 min",
        onMenu: null,
        play: loading ? null : () => {},
        status: createElement("progress", { tick }),
      },
    });
  const tree = await mount(head(true, 0));
  try {
    const faces = () =>
      tree.root.findAll(
        (node) => typeof node.type === "string" && node.props.entering !== undefined,
      );
    const before = faces();
    await act(() => tree.update(head(false, 1)));
    const ready = faces();
    assert.equal(ready.length, 4);
    assert.ok(ready.every((node) => !before.includes(node)));
    await act(() => tree.update(head(false, 2)));
    assert.ok(faces().every((node, index) => node === ready[index]));
  } finally {
    await act(() => tree.unmount());
  }
});
