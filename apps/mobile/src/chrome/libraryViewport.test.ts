import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const library = {
  shelf: "recent",
  count: 3,
  entries: ["playlists", "followed"],
  calls: [] as string[],
  window: { fontScale: 1, scale: 3 },
};
Object.assign(globalThis, { __librarySurface: library });
const [{ LibraryViewport }, { LibrarySurface }] = await loadWithStubs<
  [typeof import("./LibraryViewport.tsx"), typeof import("./LibrarySurface.tsx")]
>([import.meta.resolve("./LibraryViewport.tsx"), import.meta.resolve("./LibrarySurface.tsx")], {
  ...nativeStubs(),
  "@/lib/renderCost": stubModule("export const useRenderCost = () => {}"),
  "@/lib/screenTiming": stubModule("export const useScreenContent = () => {}"),
  "expo-router": stubModule(
    `import {useEffect} from ${JSON.stringify(import.meta.resolve("react"))}; export const useFocusEffect = fn => useEffect(fn,[fn])`,
  ),
  "@tabler/icons-react-native/IconStack2": stubModule("export default 'stack'"),
  "@/lib/timingRouter": stubModule(
    "export const router = {push: path => globalThis.__librarySurface.calls.push(path)}",
  ),
  "@/catalog/Hairline": stubModule("export const Hairline = 'line'"),
  "@/collaboration/invites": stubModule("export const useInvitesWaiting = () => false"),
  "@/components/EmptyState": stubModule("export const EmptyState = 'empty'"),
  "@/components/LargeTitleScreen": stubModule("export const LargeTitleScreen = 'scroll'"),
  "@/components/ScanProgressBanner": stubModule("export const ScanProgressBanner = 'scan'"),
  "@/components/TextButton": stubModule("export const TextButton = 'button'"),
  "@/home/HomeSection": stubModule("export const HomeSection = 'shelf'"),
  "@/library/folderPhrase": stubModule("export const folderPhrase = () => 'Music'"),
  "@/library/hooks": stubModule(`
      export const useHome = () => ({}), useLibraryCounts = () => ({playlists:globalThis.__librarySurface.count}),
      useScanRoots = () => [], useScanStatus = () => "done";`),
  "@/library/nothingToShow": stubModule(
    "export const useNothingToShow = () => globalThis.__librarySurface.count === 0",
  ),
  "@/library/libraryEntriesSetting": stubModule(
    "export const libraryEntries = {useValue: () => globalThis.__librarySurface.entries}",
  ),
  "@/library/libraryShelf": stubModule(
    `export const libraryShelfTitleLongPress = {open:()=>globalThis.__librarySurface.calls.push("title")}, useLibraryShelf = () => globalThis.__librarySurface.shelf`,
  ),
  "@/library/promptForMusicFolder": stubModule(
    "export const promptForMusicFolder = () => globalThis.__librarySurface.calls.push('folder')",
  ),
  "@/library/RescanRefreshControl": stubModule("export const RescanRefreshControl = 'refresh'"),
  "@/library/recognizedSongs": stubModule(
    "export const RECOGNIZED_SONGS_PATH = '/library/recognized'; export const useRecognizedSongs = () => []",
  ),
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({language:"en",strings:{tabs:{library:"Library",playlists:"Playlists"}, settings:{followedArtists:"Followed"}, library:{noAudioIn:x=>x}}})`,
  ),
  "@/perf/perf": stubModule("export const useRenderCount = () => {}"),
  "@/motion/MotionSlot": stubModule("export const MotionSlot = ({children}) => children"),
  "@/motion/menuRequest": stubModule("export const openArmedAnchoredMenu = () => {}"),
  "@/selection/useHomeSelection": stubModule(
    "export const useHomeSelection = () => ({end:()=>globalThis.__librarySurface.calls.push('end')})",
  ),
  expo: stubModule('export const requireNativeView = () => "entries"'),
  "react-native": stubModule(`export const processColor = Number;
    export const useWindowDimensions = () => ({ ...globalThis.__librarySurface.window });`),
  "@/theme/useThemeColor": stubModule(
    "export const useThemeColor = keys => keys.map(key => ({foreground:1, secondary:2, accent:3, separator:4})[key])",
  ),
});

test("one Library viewport keeps real entries on return and accepts current actions only once", async () => {
  const calls: unknown[] = [];
  const screen = (count: number) =>
    createElement(LibraryViewport, {
      language: "en",
      entries: [
        {
          id: "playlists",
          label: "Playlists",
          count,
          changed: "Invite",
          onPress: () => calls.push(count),
        },
        { id: "followed", label: "Followed artists", onPress: () => calls.push("followed") },
        { id: "recognized", label: "Recognized songs", count: 5, onPress: () => {} },
      ],
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(screen(3));
  });
  try {
    const host = tree.root.findByType("entries" as never);
    const before = host.props.snapshot as string;
    const beforeContent = JSON.parse(before);
    assert.equal(beforeContent.rows[0].description, "Playlists, 3, Invite");
    assert.equal(beforeContent.accent, 3);
    assert.equal(beforeContent.ink, 1);
    assert.deepEqual(
      beforeContent.rows
        .slice(1)
        .map(({ description, iconPath }: { description: string; iconPath: string }) => [
          description,
          iconPath,
        ]),
      [
        ["Followed artists", "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2q0-5 8-5t8 5v2"],
        [
          "Recognized songs, 5",
          "M9 18V5l11-2v13M9 9l11-2M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
        ],
      ],
    );
    // 48 dp entry rows (#2367), drawn natively; the column holds that room until native measures.
    assert.equal(beforeContent.row, 48);
    assert.deepEqual(host.props.style, { height: 144 });
    await act(() => tree.update(screen(3)));
    assert.equal(host.props.snapshot, before);
    const old = host.props.onAction;
    await act(() => tree.update(screen(4)));
    const event = { revision: 2, id: "playlists", requestId: 2 };
    old({ nativeEvent: { ...event, revision: 1 } });
    const send = (props: object) => host.props.onAction({ nativeEvent: { ...event, ...props } });
    send({});
    send({});
    send({ requestId: 3, id: "followed" });
    assert.deepEqual(calls, [4, "followed"]);
  } finally {
    await act(() => tree.unmount());
  }
});

test("the live Library shell restores changed entries, empty state and shelf choice after eviction", async () => {
  let tree!: ReactTestRenderer;
  const mount = () =>
    act(() => {
      tree = create(createElement(LibrarySurface));
    });
  const host = (type: string) => tree.root.findByType(type as never).props;
  await mount();
  const first = host("entries");
  const press = {
    revision: 1,
    requestId: 1,
    id: "playlists",
  };
  assert.equal(host("scroll").refreshControl.type, "refresh");
  assert.equal(host("shelf").id, "recent");
  assert.equal(host("shelf").compact, true);
  host("scroll").titleLongPress.open();
  first.onAction({ nativeEvent: press });
  await act(() => tree.unmount());
  library.shelf = "none";
  library.entries = ["followed", "albums", "playlists"];
  library.count = 0;
  await mount();
  try {
    first.onAction({ nativeEvent: { ...press, requestId: 3 } });
    assert.equal(tree.root.findAllByType("shelf" as never).length, 0);
    assert.equal(JSON.parse(host("entries").snapshot).rows.at(-1).detail, "0");
    // The owner's order (Edit Library), Albums out while it counts nothing (#2452).
    assert.deepEqual(
      JSON.parse(host("entries").snapshot).rows.map(({ id }: { id: string }) => id),
      ["followed", "playlists"],
    );
    host("empty").action.props.onPress();
    const current = host("entries");
    current.onAction({
      nativeEvent: {
        ...press,
        requestId: 4,
        id: "followed",
      },
    });
    assert.deepEqual(library.calls, [
      "title",
      "/library/playlists",
      "end",
      "folder",
      "/settings/followed-artists",
    ]);
  } finally {
    await act(() => tree.unmount());
  }
});

test("a new text or display size makes the native rows again, and their taps still count", async () => {
  Object.assign(library, { count: 3, entries: ["playlists", "followed"], shelf: "recent" });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(LibrarySurface));
  });
  const rows = () => tree.root.findByType("entries" as never);
  try {
    for (const window of [
      { fontScale: 1.3, scale: 3 },
      { fontScale: 1.3, scale: 3.5 },
    ]) {
      const before = rows();
      library.window = window;
      await act(() => tree.update(createElement(LibrarySurface)));
      assert.notEqual(rows(), before);
      library.calls.length = 0;
      // A view just made counts its revisions and taps from one.
      rows().props.onAction({ nativeEvent: { revision: 1, requestId: 1, id: "playlists" } });
      assert.equal(library.calls.length, 1);
    }
  } finally {
    await act(() => tree.unmount());
  }
});
