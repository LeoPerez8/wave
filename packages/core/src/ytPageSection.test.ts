import assert from "node:assert/strict";
import { test } from "node:test";

import { searchOnlineAlways, ytPageSectionFace } from "./index.ts";

test("on demand, the section offers See on YT Music until asked", () => {
  const asks = searchOnlineAlways("onDemand", { onMobileData: false });
  assert.deepEqual(ytPageSectionFace({ asks, asked: false, note: null }), { kind: "offer" });
  assert.deepEqual(ytPageSectionFace({ asks, asked: true, note: "loading" }), { kind: "loading" });
});

test("Always, and Always on Wi-Fi off mobile data, load by themselves", () => {
  for (const [preference, onMobileData] of [
    ["always", true],
    ["wifi", false],
  ] as const) {
    const asks = searchOnlineAlways(preference, { onMobileData });
    assert.deepEqual(ytPageSectionFace({ asks, asked: false, note: "loading" }), {
      kind: "loading",
    });
  }
  const onData = searchOnlineAlways("wifi", { onMobileData: true });
  assert.deepEqual(ytPageSectionFace({ asks: onData, asked: false, note: null }), {
    kind: "offer",
  });
});

test("offline and no answer offer Try again; the others are just a line", () => {
  const face = (note: "offline" | "failed" | "notFound" | "allInLibrary" | "noSongs") =>
    ytPageSectionFace({ asks: true, asked: true, note });
  assert.deepEqual(face("offline"), { kind: "quiet", note: "offline", retry: true });
  assert.deepEqual(face("failed"), { kind: "quiet", note: "failed", retry: true });
  assert.deepEqual(face("notFound"), { kind: "quiet", note: "notFound", retry: false });
  assert.deepEqual(face("allInLibrary"), { kind: "quiet", note: "allInLibrary", retry: false });
  assert.deepEqual(ytPageSectionFace({ asks: true, asked: true, note: null }), {
    kind: "content",
  });
});
