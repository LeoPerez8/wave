import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import {
  madeForYouPlaylists,
  parseSmartRules,
  smartRulesOriginal,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
  type SmartRules,
  type SmartRulesId,
  type SmartSong,
  type StoredSmartRules,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

// Local days around a daylight-saving change: New York moved its clocks on 8 March 2026.
const NEW_YORK = "America/New_York";
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const at = (month: number, day: number, hour = 0, minute = 0, year = 2026) =>
  zoned(NEW_YORK, () => new Date(year, month - 1, day, hour, minute).getTime());

const NOW = at(12, 17, 15);

/** A Library song's light row: added a year back, never played, no star, 3 minutes. */
const song = (id: number, over: Partial<SmartSong> = {}): SmartSong => ({
  id,
  addedAt: at(1, 1, 12, 0, 2025),
  recordingKey: `key-${id}`,
  lastCountedAt: null,
  countedBeforeToday: false,
  starredAt: null,
  durationMs: 180_000,
  ...over,
});

const rowsOf = (songs: readonly SmartSong[]) => new Map(songs.map((one) => [one.id, one]));

const inputs = (
  songs: readonly SmartSong[],
  rules: Partial<Record<SmartRulesId, StoredSmartRules>>,
  over: Partial<MadeForYouInputs<SmartSong>> = {},
): MadeForYouInputs<SmartSong> => ({
  now: NOW,
  arrived: [],
  listening: [],
  rows: rowsOf(songs),
  disliked: () => false,
  dislikedStream: () => false,
  ytMusic: true,
  releases: null,
  chart: null,
  chartCopies: { byVideo: new Map(), byRecording: new Map() },
  smartRules: rules,
  smartSongs: songs,
  ...over,
});

const edited = (rules: SmartRules): StoredSmartRules => ({ kind: "rules", rules });

const playlist = (id: SmartRulesId, given: MadeForYouInputs<SmartSong>) =>
  madeForYouPlaylists(given).find((list) => list.id === id)!;

const ids = (list: MadeForYouPlaylist<SmartSong>) =>
  list.songs.map((entry) => (entry.source === "library" ? entry.track.id : null));

test("Forgotten favorites follows the owner's rules: 3 months instead of 6", () => {
  const songs = [
    song(1, { starredAt: at(1, 1), lastCountedAt: at(8, 1) }),
    song(2, { starredAt: at(1, 1), lastCountedAt: at(9, 17, 23, 59) }),
    song(3, { starredAt: at(1, 1), lastCountedAt: at(9, 18) }),
    song(4, { lastCountedAt: at(8, 1) }),
  ];
  const rules: SmartRules = {
    ...smartRulesOriginal("forgotten-favorites"),
    rules: [
      { field: "favorite", op: "is", value: null },
      { field: "lastPlayed", op: "moreThan", value: { count: 3, unit: "month" } },
    ],
  };
  const list = playlist(
    "forgotten-favorites",
    inputs(songs, { "forgotten-favorites": edited(rules) }),
  );
  assert.equal(list.status, "ready");
  assert.deepEqual(ids(list), [1, 2]);
});

test("rules stored as text read back as they were", () => {
  const rules = smartRulesOriginal("forgotten-favorites");
  assert.deepEqual(parseSmartRules(JSON.stringify({ version: 1, ...rules })), edited(rules));
});
