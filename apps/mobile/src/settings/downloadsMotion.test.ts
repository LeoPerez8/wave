import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  animationCounts,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ RunBar }, { DownloadSongRow }, { FailedDownloadRow }] = await loadWithStubs<
  [
    typeof import("./DownloadRunPanel.tsx"),
    typeof import("./DownloadSongRow.tsx"),
    typeof import("./FailedDownloadsSection.tsx"),
  ]
>(
  ["./DownloadRunPanel.tsx", "./DownloadSongRow.tsx", "./FailedDownloadsSection.tsx"].map((path) =>
    import.meta.resolve(path),
  ) as never,
  {
    ...nativeStubs(),
    "@/catalog/Hairline": stubModule("export const Hairline = () => null"),
    "expo-image": stubModule("export const Image = null"),
    "@/components/Text": stubModule("export const Text = 'text', PlainText = 'text'"),
    "@/settings/SettingsPage": stubModule("export const SECTION_GAP = 40"),
    "@/overlay/alert": stubModule("export const confirmAction = null"),
    "@/ytmusic/YtDownloads": stubModule(
      "export const cancelAllDownloads=null,downloadJournal=null,pauseDownloads=null,resumeDownloads=null,clearFailedDownloads=null,retryFailedDownloads=null",
    ),
  },
);
test("a run starts at its current fraction and retargets only for a new batch count", async () => {
  let tree!: ReactTestRenderer;
  const bar = (fraction: number) => createElement(RunBar, { fraction });
  resetTimedAnimations();
  await act(() => {
    tree = create(bar(0.25));
  });
  try {
    assert.equal(timedAnimations(), 0);
    await act(() => tree.update(bar(0.5)));
    await act(() => tree.update(bar(0.5)));
    assert.equal(timedAnimations(), 1);
    await act(() => tree.update(bar(0.35)));
    assert.equal(timedAnimations(), 2);
    assert.ok(JSON.stringify(tree.toJSON()).includes("-65%"));
  } finally {
    await act(() => tree.unmount());
  }
});

const song = {
  videoId: "yt",
  title: "Wave",
  artists: ["Artist"],
  album: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
  albumId: null,
};

test("hundreds of failed songs mount no press animation, and a finger on one button makes its own", async () => {
  const failed = {
    song,
    line: "No connection",
    detail: null,
    retry: {},
  } as unknown as Parameters<typeof FailedDownloadRow>[0]["failed"];
  let tree!: ReactTestRenderer;
  resetAnimationCounts();
  await act(() => {
    tree = create(
      createElement(
        "view",
        null,
        Array.from({ length: 200 }, (_, key) =>
          createElement(FailedDownloadRow, { key, failed, covers: false }),
        ),
      ),
    );
  });
  try {
    assert.deepEqual({ ...animationCounts() }, { sharedValues: 0, animatedStyles: 0 });
    const button = tree.root.findAll((node) => (node.type as unknown) === "pressable")[0]!;
    await act(() => button.props.onTouchStart({ nativeEvent: {} }));
    assert.equal(animationCounts().animatedStyles, 1);
  } finally {
    await act(() => tree.unmount());
  }
});

test("the progress text changes in place until verification replaces it", async () => {
  const row = (line: string) => createElement(DownloadSongRow, { song, covers: false, line });
  const { downloadStatus } = (await import("@wave/core")).catalogueOf("en");
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(row(downloadStatus.downloadingPercent(98)));
  });
  const texts = () => tree.root.findAll((n) => (n.type as unknown) === "text");
  try {
    const [title, , progress] = texts();
    await act(() => tree.update(row(downloadStatus.downloadingPercent(99))));
    assert.equal(texts()[2], progress);
    await act(() => tree.update(row(downloadStatus.validating)));
    assert.equal(texts()[0], title);
    assert.notEqual(texts()[2], progress);
  } finally {
    await act(() => tree.unmount());
  }
});
