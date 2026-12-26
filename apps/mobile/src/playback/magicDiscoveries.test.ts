import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MAGIC_DISCOVERY_MS, type MagicDiscovery, type MagicDiscoveryAfter } from "@wave/core";

import { createMagicDiscoveries } from "./magicDiscoveries.ts";

const NOTHING: MagicDiscoveryAfter = {
  again: false,
  favorite: false,
  playlist: false,
  download: false,
  disliked: false,
};
const found = (trackId: string, startedAt = 0): MagicDiscovery => ({
  trackId,
  startedAt,
  start: "home",
  source: "stream",
  fit: "fits",
});

let stored = new Map<string, string>();
let reads = 0;
let now = 0;
let after: (
  one: MagicDiscovery,
  chosen: ReadonlySet<number>,
) => Promise<MagicDiscoveryAfter | null> = async () => NOTHING;
let lines: string[] = [];
const create = () =>
  createMagicDiscoveries({
    storage: {
      getItemSync: (key) => {
        reads++;
        return stored.get(key) ?? null;
      },
      setItemSync: (key, value) => void stored.set(key, value),
    },
    after: (one, chosen) => after(one, chosen),
    turn: async () => {},
    now: () => now,
    log: (_level, message) => lines.push(message),
  });

beforeEach(() => {
  stored = new Map();
  now = 0;
  after = async () => NOTHING;
  lines = [];
});

const LINE =
  "Magic Queue discovery: start=home source=stream genre=fits again=yes favorite=no playlist=no download=no disliked=no";

test("a discovery is told once, seven days on, through a restart", async () => {
  after = async () => ({ ...NOTHING, again: true });
  await create().add(found("yt:a"));
  now = MAGIC_DISCOVERY_MS - 1;
  await create().settle();
  assert.deepEqual(lines, []);
  now = MAGIC_DISCOVERY_MS;
  await create().settle();
  await create().settle();
  assert.deepEqual(lines, [LINE]);
});

test("one that can't be read waits, one the Library lost leaves, and one found meanwhile stays", async () => {
  const discoveries = create();
  void discoveries.add(found("yt:fails"));
  void discoveries.add(found("yt:lost"));
  now = MAGIC_DISCOVERY_MS;
  after = async ({ trackId }) => {
    if (trackId === "yt:fails") throw new Error("busy");
    added = discoveries.add(found("yt:new", now));
    return null;
  };
  let added = Promise.resolve();
  await discoveries.settle();
  await added;
  assert.deepEqual(lines, []);
  assert.deepEqual(
    (JSON.parse(stored.get("playback.magicDiscoveries")!) as MagicDiscovery[]).map(
      ({ trackId }) => trackId,
    ),
    ["yt:fails", "yt:new"],
  );
});

test("plays ending together tell it once", async () => {
  const discoveries = create();
  void discoveries.add(found("yt:a"));
  now = MAGIC_DISCOVERY_MS;
  await Promise.all([discoveries.settle(), discoveries.settle()]);
  assert.equal(lines.length, 1);
});

test("the plays chosen since a song was found are told when its days are over, through a restart", async () => {
  const seen: number[][] = [];
  after = async (_one, chosen) => {
    seen.push([...chosen]);
    return NOTHING;
  };
  const discoveries = create();
  await discoveries.chose(1);
  await discoveries.add(found("yt:a", 10));
  await discoveries.chose(20);
  now = 10 + MAGIC_DISCOVERY_MS;
  await create().settle();
  assert.deepEqual(seen, [[20]]);
});

test("a play that ends with nothing due reads the storage once at most", async () => {
  const discoveries = create();
  const before = reads;
  void discoveries.settle();
  assert.equal(reads, before, "never as the play ends");
  await discoveries.settle();
  const once = reads;
  await discoveries.settle();
  assert.equal(reads, once);
});
