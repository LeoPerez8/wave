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

let stored: string | null = null;
let now = 0;
let after: (one: MagicDiscovery) => Promise<MagicDiscoveryAfter | null> = async () => NOTHING;
let lines: string[] = [];
const create = () =>
  createMagicDiscoveries({
    storage: {
      getItemSync: () => stored,
      setItemSync: (_key, value) => {
        stored = value;
      },
    },
    after: (one) => after(one),
    now: () => now,
    log: (_level, message) => lines.push(message),
  });

beforeEach(() => {
  stored = null;
  now = 0;
  after = async () => NOTHING;
  lines = [];
});

const LINE =
  "Magic Queue discovery: start=home source=stream genre=fits again=yes favorite=no playlist=no download=no disliked=no";

test("a discovery is told once, seven days on, through a restart", async () => {
  after = async () => ({ ...NOTHING, again: true });
  create().add(found("yt:a"));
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
  discoveries.add(found("yt:fails"));
  discoveries.add(found("yt:lost"));
  now = MAGIC_DISCOVERY_MS;
  after = async ({ trackId }) => {
    if (trackId === "yt:fails") throw new Error("busy");
    discoveries.add(found("yt:new", now));
    return null;
  };
  await discoveries.settle();
  assert.deepEqual(lines, []);
  assert.deepEqual(
    (JSON.parse(stored!) as MagicDiscovery[]).map(({ trackId }) => trackId),
    ["yt:fails", "yt:new"],
  );
});

test("plays ending together tell it once", async () => {
  const discoveries = create();
  discoveries.add(found("yt:a"));
  now = MAGIC_DISCOVERY_MS;
  await Promise.all([discoveries.settle(), discoveries.settle()]);
  assert.equal(lines.length, 1);
});
