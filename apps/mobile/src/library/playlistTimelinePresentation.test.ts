import assert from "node:assert/strict";
import { test } from "node:test";

import { visiblePlaylistTimelineActions } from "./playlistTimelinePresentation.ts";
import type { StoredTimelineRecord } from "@wave/client";

const record = (
  id: string,
  kind: StoredTimelineRecord["kind"],
  complete = true,
): StoredTimelineRecord => ({
  id,
  at: 10,
  kind,
  authorId: null,
  complete,
  before: [],
  after: [],
});

test("visible timeline changes omit the baseline, incomplete legacy records, and private hides", () => {
  assert.deepEqual(
    visiblePlaylistTimelineActions(
      [
        record("baseline", "baseline"),
        record("legacy", "legacy", false),
        record("hidden", "remove"),
        record("shown", "add"),
      ],
      ["hidden"],
    ).map(({ id }) => id),
    ["shown"],
  );
});
