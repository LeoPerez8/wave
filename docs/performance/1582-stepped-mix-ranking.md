# #1582 Mix rows rank their seeds in slices and skip popularity the slider doesn't use

Ticket #1582, part of spec #1577. Branch `feat/1582-stepped-mix-ranking`, based on the integration
branch `feat/1577-cheaper-computations` at `e412fc437`.

## What changed

- **A step per song, seed after seed.** `rankedDiscoverMixesSteps` ranked each seed with the
  finished `rankedDiscoverMixRead`, so one slice held a whole seed's ranking. It now delegates to
  `rankedDiscoverMixReadSteps`, which yields per song (`rankRadioSongsSteps`). The ranking itself
  is the same code, so it gives the same mixes.
- **No popularity at the default slider.** Popularity weighs `(3 - step) / 2`, zero at step 3.
  `rankRadioSongsSteps` no longer asks `popularityOf` then (Core's `popularityLean` and
  `popularityWanted`), and the genre mixes no longer build the catalog's popularity Map.
- **One grouped count otherwise.** Artist mixes counted popularity from the catalog snapshot's
  `radios`. They now read `candidateRadioCounts` (client): one `count(*) … GROUP BY video_id` over
  `candidate_radios` for the songs being ranked. `candidate_radios` has one row per (video, seed),
  so the count equals the catalog entry's `radios.length`. The shared helper is
  `rankingPopularity` (`apps/mobile/src/library/radioPopularity.ts`). It returns nothing at the
  default slider and Core's `radioCountPopularity` over the counts otherwise. #1584 and #1585 reuse
  it for the Magic Queue.
- **Artist-mix builds don't read the catalog.** `readMixBuildInputs` no longer passes the
  snapshot's catalog, so a build waits for no `read Home's mix catalog`. The genre mixes still read
  it for their own pools.
- **An unchanged rerank saves nothing.** `rerankedDiscoverMixes` returns the saved mixes
  themselves when the rerank made the same mixes in the same order. The reranker then neither
  saves nor re-renders. A changed rerank is saved through `persistedSetting`'s new `asyncWrite`:
  the stringify and the key-value write run after the turn, chained and flushed on leave, instead
  of a synchronous write in the save.

## Rankings are equal

Core tests (`node --test` in `packages/core`, 6,801 pass):

- At the default slider the ranking equals a ranking with no popularity at all, and `popularityOf`
  is never called.
- At step 1, a song's score is its plain score plus `(3 - 1) × popularity / 2`, as before.
- The first step of a two-seed build scores at most one song (it scored all 40 before).
- A rerank that made the same mixes returns the same object; a reordered mix gives a new one.
- The client test checks that the grouped counts equal the catalog's `radios.length`, that a radio
  without a seed isn't counted, and that empty input reads nothing.

The one difference: the catalog read gave popularity 0 to a song whose cached JSON couldn't be
parsed, while the count still counts its radios. Such rows are broken cache entries, and the only
effect is on popularity away from the default slider.

## Measurements

### Emulator: not measured, criterion unverified

I booted my own weak-profile instance (`wave-marquee`, `emulator-5584`, 29 November 2026) with
two JS repacks on the #1566 base APK (`/c/w/b66`): the integration branch before the change
(`e412fc437`) and this branch. The base is compatible: since #1566 the only native additions are
the optional timing functions `startTimingFrames` and `awaitTimingFirstFrame`, which the JS
checks for.

The instance has no network (`ping 8.8.8.8`: `Network is unreachable`, and DNS doesn't resolve).
The reference seed (`scripts/perf/seed.ts`) holds no radio pages, no candidate catalog and no saved
mixes. So no Artist or Genre mix is built and there is nothing for a slider move to rerank: the
"Home mixes rerank" work and an Artist-mix build never run there. I measured nothing on the
emulator, against neither 0.93.0 nor main. The ticket's emulator criterion and its Xiaomi
criteria (no "Home mixes rerank" block over 50 ms, no `read Home's mix catalog` before an
Artist-mix build) are **unverified**. Check them on the Xiaomi with the `ti` release after the
merge. A seed that writes radio pages and saved mixes would let the emulator measure this; it
doesn't exist yet.

### Node: the ranking's longest step (not a phone)

The Core ranking alone, on a PC under Node 24: 12 artist seeds, one 50-song radio page each, 400
distinct songs, faithfulness 3. 50 runs after 10 warm-ups, two rounds each. "Before" is Core at
`e412fc437`, "after" is this branch. These are not phone timings. The weak phone runs JS roughly
20 times slower, so they show the ratio, not the phone's milliseconds.

| Popularity  | Longest step, before | Longest step, after | Whole ranking, before | Whole ranking, after |
| ----------- | -------------------: | ------------------: | --------------------: | -------------------: |
| 3 (default) |        1.44, 1.49 ms |       0.05, 0.07 ms |         5.29, 5.55 ms |        6.68, 6.17 ms |
| 1           |        1.24, 1.42 ms |       0.04, 0.04 ms |         5.04, 6.05 ms |        6.06, 6.03 ms |

Medians. The worst step of any run was 2.95 ms before and 0.70 ms after. The longest step is
about 25 times shorter. The whole ranking costs about the same: the yields add about a tenth, which
the slices spread across turns. This bench doesn't cover what the app saves: the catalog popularity
Map, the catalog wait and the synchronous save of the mixes on every rerank, all three gone at the
default slider.

<details>
<summary>The bench</summary>

```ts
// node bench.ts <file URL of packages/core/src/index.ts>
const core = await import(process.argv[2]!);
const song = (videoId: string, artist: string) => ({
  videoId,
  title: `Song ${videoId}`,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const seeds = Array.from({ length: 12 }, (_, s) => ({
  kind: "artist",
  id: `artist:a${s}`,
  name: `Artist ${s}`,
  from: "plays",
}));
const reads = seeds.map((seed, s) => ({
  seed,
  pages: [
    {
      id: seed.name,
      artists: [seed.name],
      songs: Array.from({ length: 50 }, (_, n) =>
        song(`v${(s * 37 + n) % 400}`, `Other ${(s + n) % 60}`),
      ),
    },
  ],
}));
const library = { artists: seeds.map((s, i) => ({ id: i, name: s.name })), songs: [] };
const known = core.mixKnownSongs({
  library: [],
  playedRecordingKeys: [],
  streamed: [],
  playlisted: [],
});
const counts = new Map(Array.from({ length: 400 }, (_, i) => [`v${i}`, 1 + (i % 5)]));
const popularityOf = (id: string) => 1 - 0.5 ** (counts.get(id) ?? 0);
for (const popularity of [3, 1]) {
  const longest: number[] = [];
  const totals: number[] = [];
  for (let run = 0; run < 60; run++) {
    const steps = core.rankedDiscoverMixesSteps(
      reads,
      { library, known, popularityOf },
      { faithfulness: 3, popularity },
    );
    let max = 0;
    const start = performance.now();
    for (;;) {
      const t = performance.now();
      const r = steps.next();
      max = Math.max(max, performance.now() - t);
      if (r.done) break;
    }
    if (run >= 10) {
      longest.push(max);
      totals.push(performance.now() - start);
    }
  }
  const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!.toFixed(2);
  console.log(`popularity ${popularity}: longest ${med(longest)} ms, total ${med(totals)} ms`);
}
```

</details>
