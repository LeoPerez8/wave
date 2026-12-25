import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { GeniusLyricsHit } from "@wave/core";

import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Asked {
  readonly title: string;
  readonly signal: AbortSignal;
  readonly answer: (reply: unknown) => void;
}
const askedModule = stubModule("export const asked = [];");
const builds = await reactCompilerBuilds<typeof import("./playableGeniusHits.ts")>(
  new URL("./playableGeniusHits.ts", import.meta.url).href,
  {
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled = () => true;"),
    "./GeniusHitActions": stubModule(
      `import { asked } from ${JSON.stringify(askedModule)};
       export const geniusHitLookup = {
         library: async () => [],
         ytMusic: () => true,
         search: (asker, query, signal, song) =>
           new Promise((answer) => asked.push({ title: song.title, signal, answer })),
       };`,
    ),
  },
);
const { asked } = (await import(askedModule)) as { asked: Asked[] };

const hits = (...ids: number[]): GeniusLyricsHit[] =>
  ids.map((id) => ({
    id,
    title: `Song ${id}`,
    artist: "Artist",
    credit: "Artist",
    url: `https://genius.com/${id}`,
    artworkUrl: null,
  }));
const found = (title: string) => ({
  ok: true,
  songs: [{ videoId: title, title, artists: ["Artist"], album: null, durationMs: null }],
});
const settle = (title: string, reply: unknown) =>
  act(async () => {
    asked.findLast((each) => each.title === title)!.answer(reply);
    await new Promise((resolve) => setImmediate(resolve));
  });

for (const [build, { usePlayableGeniusHits }] of Object.entries(builds)) {
  test(`${build}: looks up five, keeps lookups going as others answer, and retries failures`, async () => {
    asked.length = 0;
    const seen: ReturnType<typeof usePlayableGeniusHits>[] = [];
    const Probe = (props: { query: string; list: GeniusLyricsHit[]; all: boolean }) => {
      const { query, list, all } = props;
      seen.push(usePlayableGeniusHits(query, list, { find: null, all, mayAsk: true }));
      return null;
    };
    const shown = () => seen.at(-1)!;
    const six = hits(1, 2, 3, 4, 5, 6);
    let tree: ReactTestRenderer | undefined;
    const render = (query: string, list: GeniusLyricsHit[], all = false) =>
      act(async () => {
        const probe = createElement(Probe, { query, list, all });
        if (tree === undefined) tree = create(probe);
        else tree.update(probe);
        await new Promise((resolve) => setImmediate(resolve));
      });
    const ids = () => shown().hits.map((hit) => hit.id);

    await render("a", six);
    assert.equal(asked.length, 5);
    assert.equal(shown().more, true);
    await settle("Song 1", found("Song 1"));
    await settle("Song 2", { ok: true, songs: [] });
    await settle("Song 3", found("Song 3"));
    assert.deepEqual(ids(), [1, 3]);
    // The missing one's place goes to the sixth; the others weren't asked again.
    assert.equal(asked.length, 6);
    assert.equal(asked[3]!.signal.aborted, false);

    await render("a", six, true);
    assert.equal(asked.length, 6);

    // Another search: what it doesn't want stops, and a failure alone offers Try Again.
    await render("b", hits(7));
    assert.equal(asked[3]!.signal.aborted, true);
    await settle("Song 7", { ok: false, reason: "failed" });
    assert.equal(shown().failed, true);
    await act(async () => shown().retry());
    assert.equal(shown().failed, false);
    await settle("Song 7", { ok: false, reason: "failed" });
    // The next search asks again by itself.
    await render("c", hits(7));
    assert.equal(shown().failed, false);
    await settle("Song 7", found("Song 7"));
    assert.deepEqual(ids(), [7]);
    await act(async () => tree?.unmount());
  });
}
