import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { NativeYtSong } from "../native/waveYtMusic.ts";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { SongListSelection } from "../songs/useSongRows.ts";
import type { ListedSong } from "../songs/mixedSongs.ts";

import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

/** What the stubs hold: the props Related last gave its carousel, and what the + button added. */
interface Scope {
  loading?: boolean;
  carousel?: {
    data: readonly ListedSong[];
    keyExtractor: (song: ListedSong, index: number) => string;
    selection?: SongListSelection<ListedSong>;
    decorateRow?: (row: ReactElement, song: ListedSong, index: number) => ReactNode;
  };
}
const SCOPE_KEY = "__waveRelatedSelection";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= {});
};
const shared = `(globalThis.${SCOPE_KEY} ??= {})`;

const nothing = (names: string) =>
  names
    .split(" ")
    .map((name) => `export const ${name} = () => null;`)
    .join("\n");

const song = (videoId: string): NativeYtSong => ({
  videoId,
  title: videoId,
  artists: ["Artist"],
  album: null,
  durationMs: 180000,
  artworkUrl: null,
  albumId: null,
  explicit: false,
});
const SONGS = ["a", "b", "c", "d", "e", "f"].map(song);

const [{ RelatedView }, selection] = await loadWithStubs<
  [typeof import("./RelatedView.tsx"), typeof import("../selection/selection.ts")]
>([import.meta.resolve("./RelatedView.tsx"), import.meta.resolve("../selection/selection.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const LayoutAnimationConfig = ({children}) => children;
  `),
  "react-native": stubModule(`
    export const Text = "text", View = "view", Pressable = "pressable", ScrollView = "scrollview";
    export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles };
    export const Animated = { ScrollView: "scrollview" };
    export const useWindowDimensions = () => ({ width: 360, height: 800, fontScale: 1 });
  `),
  ...iconStubs({ IconChevronDown: "i", IconPlus: "i" }),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    const localisation = { language: "en", strings: catalogueOf("en") };
    export const useLocalisation = () => localisation;
    export const currentLocalisation = () => localisation;
  `),
  "./relatedSongs": stubModule(`
    const songs = ${JSON.stringify(SONGS)};
    const shown = { status: "loaded", answer: { songs, artists: [] } };
    export const useRelatedSongs = () => ({ shown: ${shared}.loading ? { status:"loading" } : shown, retry: () => {} });
  `),
  "@/ytmusic/libraryFinder": stubModule(`
    const none = () => null;
    export const useLibraryFinder = () => none;
  `),
  "./RelatedCarousel": stubModule(`
    const scope = ${shared};
    export const relatedHeadingHeight = () => 52;
    export const RelatedHeading = () => null;
    export const RelatedCarousel = (props) => { scope.carousel = props; return null; };
  `),
  "./RelatedPanel": stubModule(`export const RelatedDragArea = ({ children }) => children;`),
  "./sheet": stubModule(nothing("closeNowPlayingForLink failNowPlayingLink")),
  "@/catalog/ArtistImage": stubModule(nothing("ArtistImage")),
  "@/catalog/Artwork": stubModule(nothing("Artwork")),
  "@/catalog/cards/CardParts": stubModule(nothing("CardTile")),
  "@/catalog/CoverRow": stubModule(nothing("CoverRow")),
  "@/catalog/Skeletons": stubModule(nothing("CompactTrackSkeletons")),
  "@/library/dragSelectPreview": stubModule(nothing("useDragSelectPreview")),
  "@/motion/Press": stubModule(nothing("Press")),
  "@/components/IconButton": stubModule(`
    import { createElement } from ${react};
    export const IconButton = (props) => createElement("plus", props);
  `),
  "@/components/RecommendationsFailed": stubModule(nothing("RecommendationsFailed")),
  "@/playback/actions": stubModule(`export const playListedNow = async () => {};`),
  "@/songs/mixedSongs": stubModule(`
    export const mixedSongEntry = () => null;
    export const openMixedSongActions = () => {};
    export const runMixedSongSwipe = () => {};
  `),
  "@/playback/actionTargets": stubModule(`
    export const listedTrackItem = (entry) =>
      entry.source === "library" ? { song: entry.track } : { ytSong: entry.song };
    export const tracksTarget = (items) => ({ kind: "track", items });
  `),
  "@/lib/timing": stubModule(nothing("activeTiming beginTiming timingLinkNavigated")),
  "@/library/openFollowedArtist": stubModule(nothing("openFollowedArtist")),
  "@/overlay/alert": stubModule(nothing("showError")),
  "@/overlay/back": stubModule(`export const addScreenBackHandler = () => () => {};`),
  "@/chrome/chrome": stubModule(`export const chrome = { selectionBar: 64, gap: 8 };`),
});

const ITEM = { title: "Playing", artist: "Someone" } as never;
const PAGES = { send: () => {}, screen: "related" } as never;

/** Related, laid out so its songs show: one page of six rows fits. */
const mount = async (): Promise<ReactTestRenderer> => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(RelatedView, {
        item: ITEM,
        videoId: "playing",
        findAgain: () => {},
        pages: PAGES,
        inUse: true,
      }),
    );
  });
  const scroll = renderer!.root.findByType("scrollview" as never);
  await act(() =>
    (scroll.props as { onLayout: (event: unknown) => void }).onLayout({
      nativeEvent: { layout: { width: 360, height: 2000 } },
    }),
  );
  return renderer!;
};

/** What [hook] reads from the selection store, through a probe. */
const probe = async <R>(hook: () => R): Promise<R> => {
  let read: { value: R } | undefined;
  const Probe = () => {
    read = { value: hook() };
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Probe));
  });
  await act(() => renderer!.unmount());
  return read!.value;
};
const target = (): Promise<ActionItems | null> => probe(selection.useSelectedTarget);

const scrollContent = (renderer: ReactTestRenderer) =>
  (
    renderer.root.findByType("scrollview" as never).props as {
      contentContainerStyle: { paddingBottom: number };
    }
  ).contentContainerStyle;

test("Related's rows can be selected in Now Playing, with Select All, and act on every checked song", async () => {
  const renderer = await mount();
  try {
    const carousel = () => scope().carousel!;
    assert.equal(carousel().data.length, 6, "six related songs show");
    const sel = () => carousel().selection;
    assert.ok(sel() !== undefined, "Related's rows are selectable, so their menu offers Select");
    assert.equal(sel()!.selecting, false);
    const before = scrollContent(renderer).paddingBottom;
    const hasPlus = () => {
      const row = carousel().decorateRow!(createElement("row"), carousel().data[1]!, 1);
      assert.ok(isValidElement<{ accessory: ReactElement<{ shown: boolean }> }>(row));
      return row.props.accessory.props.shown;
    };
    assert.equal(hasPlus(), true, "outside selection, a row has its +");

    // The menu's Select on the second song.
    await act(() => sel()!.start(carousel().data[1]!));
    assert.equal(sel()!.selecting, true);
    assert.equal(sel()!.isChecked(carousel().data[1]!), true, "the held row is checked");
    assert.equal(sel()!.isChecked(carousel().data[0]!), false);
    assert.equal((await probe(selection.useSelectionSummary))?.count, 1);

    // A tap toggles another row.
    await act(() => sel()!.toggle(carousel().data[3]!));
    assert.equal(sel()!.isChecked(carousel().data[3]!), true);
    assert.deepEqual(
      await target(),
      { kind: "track", items: [{ ytSong: SONGS[1] }, { ytSong: SONGS[3] }] },
      "the bar acts on every checked streamed song, in the list's order",
    );

    // While selecting, rows lose their + and the songs clear the selection bar.
    assert.equal(hasPlus(), false, "no + while selecting");
    assert.ok(
      scrollContent(renderer).paddingBottom >= before + 64,
      "the last row clears the selection bar",
    );

    // Select All checks the whole list.
    await act(() => selection.selectAllInList());
    assert.equal(((await target()) as { items: readonly unknown[] }).items.length, 6);

    // Back on the player, the checked rows are out of sight: selection ends.
    await act(() =>
      renderer.update(
        createElement(RelatedView, {
          item: ITEM,
          videoId: "playing",
          findAgain: () => {},
          pages: { send: () => {}, screen: "player" } as never,
          inUse: false,
        }),
      ),
    );
    assert.equal(sel()!.selecting, false);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("Related fills the skeletons inside the same scroll and keeps the new page through another render", async () => {
  scope().loading = true;
  const renderer = await mount();
  try {
    const scroll = renderer.root.findByType("scrollview" as never);
    const update = async () =>
      act(() =>
        renderer.update(
          createElement(RelatedView, {
            item: ITEM,
            videoId: "playing",
            findAgain: () => {},
            pages: PAGES,
            inUse: true,
          }),
        ),
      );
    scope().loading = false;
    await update();
    const answer = scroll.find((node) => typeof node.type === "string" && !!node.props.entering);
    assert.equal(scope().carousel?.data.length, 6);
    await update();
    assert.equal(
      scroll.find((node) => typeof node.type === "string" && !!node.props.entering),
      answer,
    );
  } finally {
    scope().loading = false;
    await act(() => renderer.unmount());
  }
});
