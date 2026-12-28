import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaylistRow } from "@wave/client";
import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";
import { createContext, type ReactElement } from "react";
import { act, create } from "react-test-renderer";

test("the secondary menu opens Timeline once even for an empty playlist", async () => {
  const state: { opened?: Promise<void>; menu?: ReactElement; routes: unknown[] } = { routes: [] };
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    playlistActionsTest: state,
    playlistOverlayId: createContext(null),
  });
  const url = import.meta.resolve("./ActionsMenu.tsx");
  const [{ openPlaylistActions }] = await loadWithStubs<[typeof import("./ActionsMenu.tsx")]>(
    [url],
    {
      ...nativeStubs(),
      ...stubImports(
        [url],
        /^react$|^@wave\/core$|^\.\/playlistMenuReads$|localisation$|MenuChoices$|menuSheet$/,
        {
          "@/overlay/overlay": {
            followUp: "(run) => globalThis.playlistActionsTest.opened = run()",
            openOverlay: "({ render }) => globalThis.playlistActionsTest.menu = render(() => {})",
            OverlayId: "globalThis.playlistOverlayId",
          },
          "@/library/runtime": {
            appRuntime:
              "{ runPromise: async () => ({ downloadable: false, allDownloaded: false }) }",
          },
          "./itemActions": {
            isSongMenu: "() => false",
            useItemActions: "() => []",
            menuReadsSongs: "() => false",
          },
          "./actionTargets": { targetHeading: "() => undefined" },
          "@/ytmusic/DownloadGroupControls": { useDownloadGroupMenuEntries: "() => []" },
          "@/ytmusic/YtDownloads": {
            useYtPlaylistDownload: "() => ({line:null, actions:[]})",
            downloadGroupControlsNow: "() => null",
          },
          "@/lib/timingRouter": {
            router: "{ push: route => globalThis.playlistActionsTest.routes.push(route) }",
          },
        },
      ),
      "./overlay": stubModule(
        `import {createContext} from ${JSON.stringify(import.meta.resolve("react"))}; export const OverlayContentWidth = createContext(360);`,
      ),
      "./CardEntries": stubModule('export const CardEntries = "entries";'),
      "./MenuRow": stubModule('export const MenuRow = "row";'),
      "@/components/IconButton": stubModule('export const IconButton = "card";'),
      "@/playback/actionIcons": stubModule("export const ACTION_ICONS = {};"),
      "@/nowPlaying/ShuffleMenu": stubModule(
        'export const useShuffleControl = () => ({ label: "Shuffle" });',
      ),
      "react-native-gesture-handler": stubModule(
        'export const ScrollView = "scroll", GestureDetector = "detector", usePanGesture = value => value;',
      ),
      "react-native-svg": stubModule('export default "svg"; export const Path = "path";'),
      "@tabler/icons-react-native/IconDots": stubModule('export default "dots";'),
    },
  );
  openPlaylistActions({ id: 42, name: "Drive", trackCount: 0 } as PlaylistRow);
  await state.opened;
  assert.ok(state.menu);
  let host!: ReturnType<typeof create>;
  await act(() => {
    host = create(state.menu!);
  });
  const timeline = host.root.findByProps({ label: "Timeline" });
  assert.deepEqual(state.routes, []);
  await act(() => timeline.props.onPress());
  assert.deepEqual(state.routes, [
    {
      pathname: "/library/playlist-timeline/[id]",
      params: { id: "42" },
    },
  ]);
  await act(() => host.unmount());
});
