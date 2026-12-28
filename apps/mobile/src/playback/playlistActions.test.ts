import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaylistRow } from "@wave/client";
import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";
import type { MenuOptions } from "./ActionsMenu.tsx";

test("the secondary menu opens Timeline once even for an empty playlist", async () => {
  const state: { opened?: Promise<void>; menu?: MenuOptions; route?: unknown } = {};
  Object.assign(globalThis, { playlistActionsTest: state });
  const url = import.meta.resolve("./ActionsMenu.tsx");
  const [{ openPlaylistActions }] = await loadWithStubs<[typeof import("./ActionsMenu.tsx")]>(
    [url],
    {
      ...nativeStubs(),
      ...stubImports([url], /^react$|^@wave\/core$|^\.\/playlistMenuReads$/, {
        "@/overlay/overlay": {
          followUp: "(run) => globalThis.playlistActionsTest.opened = run()",
          openOverlay:
            "({ render }) => globalThis.playlistActionsTest.menu = render(() => {}).props",
        },
        "@/library/runtime": {
          appRuntime: "{ runPromise: async () => ({ downloadable: false, allDownloaded: false }) }",
        },
        "./itemActions": { isSongMenu: "() => false" },
        "@/lib/timingRouter": {
          router: "{ push: route => globalThis.playlistActionsTest.route = route }",
        },
        "@/localisation/localisation": {
          currentLocalisation: '() => ({ strings: { playlists: { timeline: "Timeline" } } })',
        },
      }),
    },
  );
  openPlaylistActions({ id: 42, name: "Drive", trackCount: 0 } as PlaylistRow);
  await state.opened;
  const entries = state.menu?.extraEntries ?? [];
  assert.deepEqual(
    entries.map((entry) => entry.action),
    ["playlistTimeline"],
  );
  entries[0]!.onPress();
  assert.deepEqual(state.route, {
    pathname: "/library/playlist-timeline/[id]",
    params: { id: "42" },
  });
});
