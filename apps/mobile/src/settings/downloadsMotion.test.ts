import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

const files = ["FailedDownloadsSection.tsx", "DownloadsList.tsx", "DownloadRunPanel.tsx"];

test("virtualized Downloads controls opt out of Press animation styles", () => {
  for (const file of files) {
    const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
    for (const match of source.matchAll(/<TextButton\b([^>]*)/gs))
      assert.match(match[1] ?? "", /\bmotion="none"/, `${file} has an animated TextButton`);
  }
  const groups = readFileSync(
    new URL("../ytmusic/DownloadGroupControls.tsx", import.meta.url),
    "utf8",
  );
  for (const match of groups.matchAll(/<TextButton\b([^>]*)/gs))
    assert.match(
      match[1] ?? "",
      /\bmotion="none"/,
      "DownloadGroupControls has an animated TextButton",
    );
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ RunBar }, { DownloadSongRow }] = await loadWithStubs<
  [typeof import("./DownloadRunPanel.tsx"), typeof import("./DownloadSongRow.tsx")]
>([import.meta.resolve("./DownloadRunPanel.tsx"), import.meta.resolve("./DownloadSongRow.tsx")], {
  ...nativeStubs(),
  "@/catalog/Hairline": stubModule("export const Hairline = () => null"),
  "expo-image": stubModule("export const Image = null"),
  "@/components/TextButton": stubModule("export const TextButton = null"),
  "@/components/Text": stubModule("export const Text = 'text'"),
  "@/overlay/alert": stubModule("export const confirmAction = null"),
  "@/ytmusic/YtDownloads": stubModule(
    "export const cancelAllDownloads=null,downloadJournal=null,pauseDownloads=null,resumeDownloads=null",
  ),
});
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
    assert.ok(JSON.stringify(tree.toJSON()).includes("35%"));
  } finally {
    await act(() => tree.unmount());
  }
});

test("the progress text changes in place until verification replaces it", async () => {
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
