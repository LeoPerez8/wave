import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const harness = {
  settled: false,
  online: true,
  disliked: new Set<string>(),
  failing: new Set<string>(),
  asked: [] as string[],
  loadings: [] as boolean[],
  known: undefined as unknown,
  mix: undefined as
    { listed: { song?: { title: string } }[]; loading: boolean; gone: boolean } | undefined,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __followedMix: harness });
const shared = "globalThis.__followedMix";
const stub = (code: string) => stubModule(code);

const [{ useFollowedMix, readFollowedMix }] = await loadWithStubs<
  [typeof import("./followedMix.ts")]
>([import.meta.resolve("./followedMix.ts")], {
  "@/lib/screenTiming": stub(`export const useScreenSettled = () => ${shared}.settled;`),
  "@/native/waveNative": stub(`export const online = () => ${shared}.online;
      export const subscribeConnectivity = () => () => {};`),
  "@/settings/followCountry": stub(`export const currentFollowCountry = () => "BR";`),
  "@/settings/dontPlayExplicit": stub(`export const dontPlayExplicit = () => false;`),
  "@/settings/followedArtists": stub(`export const followedArtistsEnabled = () => true;`),
  "@/settings/ytMusic": stub(`export const ytMusicEnabled = () => true;`),
  "@/library/dislikes": stub(`export const useDislikedSongs = () => ${shared}.disliked;
      export const currentDislikedSongs = async () => ${shared}.disliked;`),
  "./knownHomeFollow": stub(`export const knownHomeFollow = { get: () => ${shared}.known };`),
  "./playNewReleases": stub(`export const releaseSongsOf = async (source, title) => {
      ${shared}.asked.push(source.key);
      if (${shared}.failing.has(source.key)) return null;
      return [{ source: "stream", song: { videoId: "v-" + source.key, title, artists: ["Ana"], album: null } }];
    };`),
});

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
      harness.loadings.push((mix as { loading: boolean }).loading);
    },
  });
const titles = () => harness.mix!.listed.map((entry) => entry.song!.title);

const follow = (...releases: ReturnType<typeof release>[]) => ({
  follows: [
    { key: "ana", name: "Ana", level: "releases", followedAt: 0, deezerId: 1, ytBrowseId: null },
  ],
  releases,
  shows: [],
  country: "BR",
});
const opened = async () => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(probe());
  });
  return tree;
};

test("kept songs show at once; the rest join in release order once settled and online", async () => {
  harness.known = follow(
    release("old", 6, kept("old")),
    release("middle", 4),
    release("new", 2, kept("new")),
  );
  const tree = await opened();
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

test("a release that couldn't be read is asked again when the phone comes back online", async () => {
  Object.assign(harness, { settled: true, online: true, asked: [], failing: new Set(["single"]) });
  harness.known = follow(release("single", 2));
  const tree = await opened();
  assert.deepEqual(harness.asked, ["single"]);
  assert.equal(harness.mix!.loading, false);
  assert.equal(harness.mix!.gone, false);
  harness.failing.clear();
  harness.loadings = [];
  harness.online = false;
  await act(async () => tree.update(probe()));
  harness.online = true;
  await act(async () => tree.update(probe()));
  assert.deepEqual(titles(), ["single"]);
  assert.ok(harness.loadings.includes(true), "the retry shows as loading, not as no answer");
  await act(async () => tree.unmount());
});

test("offline, a Library release still counts as loading until it is read", async () => {
  Object.assign(harness, { settled: false, online: false });
  harness.known = follow(release("owned", 2, { libraryAlbumId: 7 }));
  const tree = await opened();
  assert.equal(harness.mix!.loading, true);
  harness.settled = true;
  await act(async () => tree.update(probe()));
  assert.equal(harness.mix!.loading, false);
  assert.deepEqual(titles(), ["owned"]);
  await act(async () => tree.unmount());
});

test("a repeated recording shows once and a disliked song not at all, on the page and in the menu", async () => {
  harness.settled = false;
  const cards = [
    release("album", 2, {
      songs: ["hit", "deep"].map((title) => ({
        ...kept(title).songs[0]!,
        videoId: `album-${title}`,
      })),
    }),
    release("hit", 6, kept("hit")),
  ];
  harness.known = follow(...cards);
  harness.disliked = new Set(["yt:album-deep"]);
  const tree = await opened();
  assert.deepEqual(titles(), ["hit"]);
  assert.equal((await readFollowedMix(cards as never)).length, 1);
  await act(async () => tree.unmount());
});

test("two parts of a song on one release both stay", async () => {
  harness.settled = false;
  const parts = ["Song (Part 1)", "Song (Part 2)"];
  harness.known = follow(
    release("album", 2, { songs: parts.map((title) => kept(title).songs[0]!) }),
  );
  const tree = await opened();
  assert.deepEqual(titles(), parts);
  await act(async () => tree.unmount());
});

test("a mix with no release left says so instead of blaming the connection", async () => {
  harness.known = follow();
  const tree = await opened();
  assert.equal(harness.mix!.gone, true);
  assert.equal(harness.mix!.loading, false);
  await act(async () => tree.unmount());
});
