import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const harness = {
  settled: false,
  online: true,
  asked: [] as string[],
  known: undefined as unknown,
  mix: undefined as { listed: { song?: { title: string } }[]; loading: boolean } | undefined,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __followedMix: harness });
const shared = "globalThis.__followedMix";
const stub = (code: string) => stubModule(code);

const [{ useFollowedMix }] = await loadWithStubs<[typeof import("./followedMix.ts")]>(
  [import.meta.resolve("./followedMix.ts")],
  {
    "@/lib/screenTiming": stub(`export const useScreenSettled = () => ${shared}.settled;`),
    "@/native/waveNative": stub(`export const online = () => ${shared}.online;`),
    "@/settings/followCountry": stub(`export const currentFollowCountry = () => "BR";`),
    "@/settings/dontPlayExplicit": stub(`export const dontPlayExplicit = () => false;`),
    "@/settings/followedArtists": stub(`export const followedArtistsEnabled = () => true;`),
    "@/settings/ytMusic": stub(`export const ytMusicEnabled = () => true;`),
    "@/ytmusic/beenOnline": stub(`export const useBeenOnline = () => ${shared}.online;`),
    "./knownHomeFollow": stub(`export const knownHomeFollow = { get: () => ${shared}.known };`),
    "./playNewReleases": stub(`export const releaseSongsOf = async (source, title) => {
      ${shared}.asked.push(source.key);
      return [{ source: "stream", song: { videoId: "v-" + source.key, title } }];
    };`),
  },
);

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const release = (key: string, ago: number, more: object = {}) => ({
  key,
  artistKey: "ana",
  title: key,
  type: "single",
  releaseDate: day(ago),
  artworkUrl: null,
  explicit: false,
  browseId: `MPREb_${key}`,
  videoIds: [`v-${key}`],
  recordingKeys: [],
  ...more,
});
const kept = (title: string) => ({
  songs: [{ videoId: `v-${title}`, title, artists: ["Ana"], durationMs: 1, artworkUrl: null }],
});

function Probe({ onMix }: { onMix: (mix: never) => void }) {
  const mix = useFollowedMix();
  useEffect(() => onMix(mix as never), [mix, onMix]);
  return null;
}
const probe = () =>
  createElement(Probe, {
    onMix: (mix) => {
      harness.mix = mix;
    },
  });
const titles = () => harness.mix!.listed.map((entry) => entry.song!.title);

test("kept songs show at once; the rest join in release order once settled and online", async () => {
  harness.known = {
    follows: [
      { key: "ana", name: "Ana", level: "releases", followedAt: 0, deezerId: 1, ytBrowseId: null },
    ],
    releases: [
      release("old", 6, kept("old")),
      release("middle", 4),
      release("new", 2, kept("new")),
    ],
    shows: [],
    country: "BR",
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(probe());
  });
  assert.deepEqual(titles(), ["new", "old"]);
  assert.equal(harness.mix!.loading, true);
  assert.deepEqual(harness.asked, [], "nothing is asked before the screen settles");

  harness.online = false;
  harness.settled = true;
  await act(async () => tree.update(probe()));
  assert.deepEqual(harness.asked, [], "nothing is asked offline");
  assert.equal(harness.mix!.loading, false);

  harness.online = true;
  await act(async () => tree.update(probe()));
  assert.deepEqual(harness.asked, ["middle"]);
  assert.deepEqual(titles(), ["new", "middle", "old"]);
  assert.equal(harness.mix!.loading, false);
  await act(async () => tree.unmount());
});
