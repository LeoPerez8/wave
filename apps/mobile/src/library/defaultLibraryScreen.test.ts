import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  defaultLibraryScreenTest: {
    entries: [
      { id: "songs", label: "Songs", count: 2486, onPress: () => {} },
      { id: "playlists", label: "Playlists", count: 38, onPress: () => {} },
      { id: "albums", label: "Albums", count: 214, onPress: () => {} },
      { id: "artists", label: "Artists", count: 162, onPress: () => {} },
      { id: "favorites", label: "Favorites", count: 309, onPress: () => {} },
      { id: "genres", label: "Genres", count: 27, onPress: () => {} },
      { id: "recognized", label: "Recognized songs", count: 5, onPress: () => {} },
      { id: "followed", label: "Followed artists", onPress: () => {} },
    ],
  },
});

const [{ default: LibraryScreen }] = await loadWithStubs<
  [typeof import("../app/(tabs)/library.tsx")]
>([import.meta.resolve("../app/(tabs)/library.tsx")], {
  ...nativeStubs(),
  "@/localisation/localisation": stubModule("export const useLocalisation=()=>({language:'en'});"),
  "@tabler/icons-react-native/IconCheck": stubModule("export default 'check';"),
  "react-native": stubModule(
    "export const View='view', useWindowDimensions = () => ({ width: 400, height: 800 });",
  ),
  "react-native-svg": stubModule('const Svg="svg"; export default Svg; export const Path="path";'),
  "@/components/Text": stubModule("export const Text='text';"),
  "./cards/CardParts": stubModule("export const ChangedDot='dot';"),
  "@/motion/Press": stubModule("export const Press='press';"),
  "@/lib/screenSight": stubModule("export const useScreenSight=()=>undefined;"),
  "@/theme/useThemeColor": stubModule("export const useThemeColor=()=> 'runtime-accent';"),
  "./EntryLine": stubModule("export const EntryLine='line';"),
  "./Hairline": stubModule("export const Hairline='hairline';"),
  "@/motion/MotionRow": stubModule("export const MotionRow=({children})=>children;"),
  "@/library/LibraryShell": stubModule(`
    export const LibraryShell=({children})=>children;
    export const useLibraryEntries=()=>({entries:globalThis.defaultLibraryScreenTest.entries});
  `),
});

test("the default Library keeps accent icons and counts on optional rows too", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(LibraryScreen));
  });
  try {
    const rows = tree.root.findAll((node) => node.props.accessibilityRole === "button");
    assert.deepEqual(
      rows.map((row) => row.props.accessibilityLabel),
      [
        "Songs, 2,486",
        "Playlists, 38",
        "Albums, 214",
        "Artists, 162",
        "Favorites, 309",
        "Genres, 27",
        "Recognized songs, 5",
        "Followed artists",
      ],
    );
    assert.deepEqual(
      rows.map((row) => row.findByType("svg").props.width),
      Array(8).fill(22),
    );
    assert.deepEqual(
      rows.slice(0, 6).map((row) => row.findByType("path").props.d),
      [
        "M9 18V5l11-2v13M9 9l11-2M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
        "M3 6h12M3 11h12M3 16h7M18 17V9l4 1M18 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
        "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
        "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2q0-5 8-5t8 5v2",
        "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
        "M4 10v4m4-9v14m4-16v18m4-14v10m4-7v4",
      ],
    );
    assert.deepEqual(
      rows.slice(6).map((row) => row.findByType("path").props.d),
      [rows[0]!, rows[3]!].map((row) => row.findByType("path").props.d),
    );
    assert.deepEqual(
      rows.map((row) => row.findByType("path").props.stroke),
      Array(8).fill("runtime-accent"),
    );
    assert.deepEqual(
      rows.map((row) => row.findByType("path").props.strokeWidth),
      Array(8).fill(1.65),
    );
    assert.deepEqual(
      rows.map(
        (row) =>
          row.findAll(
            (node) => node.type === "view" && node.props.style?.marginRight !== undefined,
          )[0]?.props.style.marginRight,
      ),
      Array(8).fill(12),
    );
    assert.deepEqual(
      rows.map(
        (row) =>
          row.findAll(
            (node) => node.type === "view" && node.props.style?.minHeight !== undefined,
          )[0]?.props.style.minHeight,
      ),
      Array(8).fill(48),
    );
  } finally {
    await act(() => tree.unmount());
  }
});

test("the playlist tabs keep their English labels and use the approved Brazilian Portuguese labels", () => {
  assert.deepEqual(
    [catalogueOf("en").playlists.personalTab, catalogueOf("en").playlists.smartTab],
    ["Personal", "Smart"],
  );
  assert.deepEqual(
    [catalogueOf("pt-BR").playlists.personalTab, catalogueOf("pt-BR").playlists.smartTab],
    ["Suas playlists", "Inteligentes"],
  );
});
