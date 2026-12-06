import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import { ytArtistOpeningState, ytArtistSectionView, YT_ARTIST_SECTION_START } from "@wave/core";
import { artistOpeningRequest } from "@wave/client/ytArtistFetch";

test("artist shows offline before settlement and bypasses a YouTube API that never answers", async () => {
  let requests = 0;
  const request = Effect.promise(() => {
    requests++;
    return new Promise<never>(() => {});
  });
  const note = ytArtistSectionView(ytArtistOpeningState(YT_ARTIST_SECTION_START, false), {
    enabled: true,
    now: 1000,
    name: "Justice",
    integrated: true,
    inLibrary: () => true,
  })?.note;
  assert.equal(note, "offline", "rendering the note waits for no saved-answer read or finder");
  // The production execution boundary also handles a network loss after scheduling.
  let connected = true;
  const guarded = artistOpeningRequest(() => connected, request);
  connected = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1000);
  try {
    const result = await Effect.runPromise(Effect.flip(guarded), { signal: controller.signal });
    assert.deepEqual(result, { reason: "offline" });
    assert.equal(requests, 0);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
});
