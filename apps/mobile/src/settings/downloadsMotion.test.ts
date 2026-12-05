import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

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
