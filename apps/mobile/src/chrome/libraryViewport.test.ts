import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { pressedRect } from "../motion/pressedRect.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const library = { shelf: "recent", count: 3, calls: [] as string[] };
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
  "@/catalog/sections": stubModule("export const LIBRARY_SECTIONS = [{slug:'playlists'}]"),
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
  "@/playback/ActionsMenu": stubModule(
    "export const openLibrarySectionActions = ({slug}) => globalThis.__librarySurface.calls.push(slug)",
  ),
  "@/motion/menuRequest": stubModule("export const openArmedAnchoredMenu = () => {}"),
  "@/selection/useHomeSelection": stubModule(
    "export const useHomeSelection = () => ({end:()=>globalThis.__librarySurface.calls.push('end')})",
  ),
  expo: stubModule('export const requireNativeView = () => "entries"'),
  "react-native": stubModule("export const processColor = () => 42"),
  "@/theme/useThemeColor": stubModule("export const useThemeColor = () => ['a','b','c','d']"),
  "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs = () => 110"),
  "@/library/routes": stubModule("export const useCurrentPath = () => '/library'"),
  "@/motion/pressedRect": stubModule(
    `export * from ${JSON.stringify(import.meta.resolve("../motion/pressedRect.ts"))}`,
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
          onLongPress: () => calls.push(pressedRect()),
        },
        { id: "followed", label: "Followed artists", onPress: () => calls.push("followed") },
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
    assert.equal(beforeContent.rows[1].hold, false);
    // 48 dp entry rows (#2367), drawn natively; the column holds that room until native measures.
    assert.equal(beforeContent.row, 48);
    assert.deepEqual(host.props.style, { height: 96 });
    await act(() => tree.update(screen(3)));
    assert.equal(host.props.snapshot, before);
    const old = host.props.onAction;
    await act(() => tree.update(screen(4)));
    const rect = { left: 24, top: 100, right: 340, bottom: 156 };
    const event = { revision: 2, id: "playlists", requestId: 2, action: "press", ...rect };
    old({ nativeEvent: { ...event, revision: 1 } });
    const send = (props: object) => host.props.onAction({ nativeEvent: { ...event, ...props } });
    send({});
    send({});
    send({ requestId: 3, action: "hold" });
    send({ requestId: 4, id: "followed", action: "hold" });
    send({ requestId: 5, id: "followed" });
    assert.deepEqual(calls, [4, rect, "followed"]);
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
    action: "press",
    id: "playlists",
  };
  assert.equal(host("scroll").refreshControl.type, "refresh");
  assert.equal(host("shelf").id, "recent");
  assert.equal(host("shelf").compact, true);
  host("scroll").titleLongPress.open();
  first.onAction({ nativeEvent: press });
  first.onAction({ nativeEvent: { ...press, requestId: 2, action: "hold" } });
  await act(() => tree.unmount());
  library.shelf = "none";
  library.count = 0;
  await mount();
  try {
    first.onAction({ nativeEvent: { ...press, requestId: 3 } });
    assert.equal(tree.root.findAllByType("shelf" as never).length, 0);
    assert.equal(JSON.parse(host("entries").snapshot).rows[0].detail, "0");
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
      "playlists",
      "end",
      "folder",
      "/settings/followed-artists",
    ]);
  } finally {
    await act(() => tree.unmount());
  }
});
