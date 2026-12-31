import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

const batch = {
  line: { paused: false, text: "1 of 10" } as { paused: boolean; text: string } | null,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, waveBatch: batch });
const importState = { trying: false, summary: true, reduced: false, exporting: true };
Object.assign(globalThis, { waveImportStatus: importState });
const [
  { ImportBatchLine },
  { ImportProgressLine },
  { PlaylistImportLine },
  { YtLibraryReadLine },
  { FavoritesExportLine },
] = await loadWithStubs<
  [
    typeof import("./ImportBatchLine.tsx"),
    typeof import("./ImportProgressLine.tsx"),
    typeof import("./PlaylistImportLine.tsx"),
    typeof import("./YtLibraryReadLine.tsx"),
    typeof import("./FavoritesExportLine.tsx"),
  ]
>(
  [
    import.meta.resolve("./ImportBatchLine.tsx"),
    import.meta.resolve("./ImportProgressLine.tsx"),
    import.meta.resolve("./PlaylistImportLine.tsx"),
    import.meta.resolve("./YtLibraryReadLine.tsx"),
    import.meta.resolve("./FavoritesExportLine.tsx"),
  ],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      "export const View='view',ScrollView='scroll',ActivityIndicator='spinner'",
    ),
    "react-native-reanimated": stubModule(`
 export * from "${countingReanimated}";
 export { default } from "${countingReanimated}";
 const fade={delay:()=>fade,duration:()=>fade,reduceMotion:()=>fade}; export const FadeIn=fade, FadeOut=fade, ReduceMotion={Never:0};
 export const useReducedMotion = () => globalThis.waveImportStatus.reduced;
 `),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'gray'"),
    "@/catalog/CatalogLine": stubModule("export const CatalogLine='text'"),
    "@/components/Text": stubModule("export const Text='text'"),
    "@/components/TextButton": stubModule(
      `import {createElement} from "${import.meta.resolve("react")}"; export const TextButton=({children,...props})=>createElement("button",props,children?.("gray"))`,
    ),
    "@/overlay/overlay": stubModule("export const presentOverlay=null"),
    "@/perf/perf": stubModule("export const useRenderCount=()=>{}"),
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>true"),
    "./importProgress": stubModule(
      "export const useImportBatchLine = () => globalThis.waveBatch.line; export const useImportProgress = () => globalThis.waveProgress; export const useFavoritesExportProgress=()=>globalThis.waveImportStatus.exporting?{phase:'exporting',done:4,total:5}:null",
    ),
    "./playlistImports":
      stubModule(`export const usePlaylistImports=()=>globalThis.waveImportStatus.summary?[{playlistId:8,state:{kind:"done"},leftOut:[],finds:[],cut:10,service:"spotify"}]:[];
 export const cancelPlaylistImport=()=>{globalThis.waveImportStatus.summary=false;};`),
    "./ytLibraryImport": stubModule(
      `export const useReadingAgain=()=>globalThis.waveImportStatus.trying,useYtLibraryBatch=()=>({reads:[{playlistId:8,state:"failed"}]}),readYtLibraryPlaylistAgain=()=>{globalThis.waveImportStatus.trying=true;};`,
    ),
  },
);

test("batch counts stay in place, pause swaps the line and completion closes its space once", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(ImportBatchLine));
  });
  const update = async (line: typeof batch.line) => {
    batch.line = line;
    await act(() => tree.update(createElement(ImportBatchLine)));
  };
  const measure = (height: number) =>
    tree.root
      .find((n) => typeof n.type === "string" && n.props.onLayout != null)
      .props.onLayout({ nativeEvent: { layout: { height } } });
  try {
    resetTimedAnimations();
    measure(38);
    const initial = tree.root.find((n) => n.type === ("text" as string));
    await update({ paused: false, text: "2 of 10" });
    assert.equal(
      tree.root.find((n) => n.type === ("text" as string)),
      initial,
    );
    await update({ paused: true, text: "Offline" });
    assert.notEqual(
      tree.root.find((n) => n.type === ("text" as string)),
      initial,
    );
    measure(38);
    assert.equal(timedAnimations(), 0);
    await update(null);
    measure(0);
    measure(0);
    assert.equal(timedAnimations(), 1);
    await update({ paused: false, text: "3 of 10" });
    measure(52);
    assert.equal(timedAnimations(), 2);
  } finally {
    await act(() => tree.unmount());
  }
});

test("a playlist retains its line through read ticks, swaps at matching and clears on completion", async () => {
  let tree!: ReactTestRenderer;
  const render = (waveProgress: unknown) => {
    Object.assign(globalThis, { waveProgress });
    return createElement(ImportProgressLine, { playlistId: 8 });
  };
  await act(() => {
    tree = create(render({ phase: "reading", done: 1, total: 8 }));
  });
  try {
    const line = () => tree.root.find((n) => n.type === ("text" as string));
    const first = line();
    await act(() => tree.update(render({ phase: "reading", done: 2, total: 8 })));
    assert.equal(line(), first);
    await act(() => tree.update(render({ phase: "matching" })));
    assert.notEqual(line(), first);
    await act(() => tree.update(render(null)));
    assert.equal(tree.root.findAll((n) => n.type === ("text" as string)).length, 0);
  } finally {
    await act(() => tree.unmount());
  }
});

test("retry disables the same focused button while reading, then allows another attempt", async () => {
  const line = () => createElement(YtLibraryReadLine, { playlistId: 8 });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(line());
  });
  const button = () => tree.root.find((n) => (n.type as unknown) === "button");
  try {
    const first = button();
    const original = first.props.label;
    await act(() => {
      first.props.onPress();
      tree.update(line());
    });
    assert.equal(button(), first);
    assert.equal(first.props.disabled, true);
    assert.notEqual(first.props.label, original);
    importState.trying = false;
    await act(() => tree.update(line()));
    assert.equal(first.props.disabled, false);
    assert.equal(first.props.label, original);
  } finally {
    await act(() => tree.unmount());
  }
});

test("dismissing the summary and finishing a Favorites export release their space even with motion removed", async () => {
  for (const reduced of [false, true]) {
    importState.reduced = reduced;
    importState.summary = true;
    importState.exporting = true;
    const content = () =>
      createElement(
        "view",
        null,
        createElement(PlaylistImportLine, { playlistId: 8 }),
        createElement(FavoritesExportLine),
      );
    let tree!: ReactTestRenderer;
    await act(() => {
      tree = create(content());
    });
    try {
      const measure = (height: number) =>
        tree.root
          .findAll((n) => typeof n.type === "string" && n.props.onLayout != null)
          .forEach((n) => n.props.onLayout({ nativeEvent: { layout: { height } } }));
      resetTimedAnimations();
      measure(64);
      await act(() => {
        tree.root.find((n) => (n.type as unknown) === "button").props.onPress();
        importState.exporting = false;
        tree.update(content());
      });
      measure(0);
      assert.equal(tree.root.findAll((n) => (n.type as unknown) === "text").length, 0);
      assert.equal(timedAnimations(), reduced ? 0 : 2);
    } finally {
      await act(() => tree.unmount());
    }
  }
});
