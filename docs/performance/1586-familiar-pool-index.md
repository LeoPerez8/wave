# #1586 A mix finds each seed's known songs through an index by artist

Ticket #1586, part of spec #1577. Branch `feat/1586-familiar-pool-index`, based on the
integration branch `feat/1577-cheaper-computations` at `813a8b163`.

## What changed

- **An index by artist** (`packages/core/src/mixPoolIndex.ts`). It holds the Library songs' plays
  by id, the Library songs by artist (the `identityKey` of an artist row's name, in Library order)
  and the known non-D songs by credited artist (places in `known.nonD`, ascending). Before, each
  seed walked every Library song with a fresh plays Map, normalised every Library artist's name,
  and split and normalised the credits of every non-D song.
- **One per build, kept with the inputs.** `discoverMixesOfRadiosSteps` makes the index once for
  all its seeds. The app's mix inputs carry an empty keep (`mixPoolKeep`). The first Artist build
  fills it, and later builds and reranks reuse it. Each part is made again only when the rows it
  was made of are new arrays (`mixPoolIndexSteps` with the last index). Reading the inputs makes
  no index, so a launch that builds no mix pays nothing for it (see "First emulator run" below).
- **An artist seed** merges its seed artists' lists by their place in `nonD`, so it walks only its
  own songs.
- **Genre seeds** share one walk of the non-D songs per build (`familyNonD`). Each song is
  classified once, when the first walk reaches it, and kept in each of its families' lists. A seed
  walks its family's list and only the songs no earlier walk reached. When a radio page drops a
  song's cached families and an earlier walk had already classified it, the walk resets. Genre
  seeds don't build the by-artist parts, which they don't read.

## Results are equal

- A new test compares every pool, order included, with a brute-force copy of the old order. It
  covers 2,000 streamed songs with co-credits ("A & B", "feat."), names written differently, one
  artist under two rows, multi-artist seeds and three pool sizes. Run against the old Core first,
  the copy gave the old pools.
- A genre test compares the shared family walk with the old per-song check, over several seeds
  that share what earlier shares took.
- Every existing Core test passes (6,821 before the merge of the integration branch), and so do
  the app's mix-input tests.

## Desktop benchmark (Node, not the phone)

`node bench/mixPools.ts` in `packages/core`, `RUNS=21`. The Library is shaped like the fast-again
fixture at 12,000 songs (480 artists, 1,200 albums, credits "Artist N"), with 20,000 known
streamed songs. Before is `813a8b163`'s Core with the same bench file. Five rounds interleaved,
before and after, on a machine loaded by other sessions. The table gives the range of the
medians.

| Step                               | Before          | After       |
| ---------------------------------- | --------------- | ----------- |
| Artist mixes, 10 seeds, build      | 106 to 131 ms   | 23 to 30 ms |
| Artist mixes, 10 seeds, kept index | (no kept index) | 7 to 12 ms  |
| Genre mixes, 5 seeds, build        | 56 to 66 ms     | 51 to 70 ms |
| Genre mixes, 5 seeds, kept index   | (no kept index) | 45 to 58 ms |

The minimums agree: Artist build 78 to 105 ms before and 19 to 21 ms after, Genre build 44 to
48 ms before and 43 to 49 ms after. In this fixture every genre pool fills from the Library before
it reaches the streamed songs, so the genre build changes little.

## Emulator results (weak emulator profile, not the Xiaomi)

These are emulator results. The Xiaomi wasn't measured, so the weak-phone criterion and the
ticket's Xiaomi log criterion ("Artist mixes rerank done after=", "Genre mixes rerank done
after=") are unverified.

- **Instance.** `wave-marquee` on the weak profile (2 cores, `swiftshader_indirect`, 4096 MB), my
  own instance `emulator-5586`, the whole session (boot, install, seed, settle, snapshot,
  measure, shutdown) inside one `~/.wave/weak-slot.sh` slot.
- **APKs.** JS-only repacks onto the kept base APK. Before is `813a8b163`, the integration branch
  before this ticket. 0.93.0 is the released 0.93.0 APK.
- **Method.** As in #1578: `scripts/perf/seed.ts`, settle until the log is quiet, snapshot the app
  data, then for each cold launch restore the snapshot and stay 240 s on Home. Three rounds
  interleave 0.93.0, before and after. Each pass that blocked JS logs "JS blocked … by <work>".
- **What ran.** The instance had no network. Artist and Genre builds ran from the cache, but no
  rerank ran: a rerank needs a slider change, and nothing moves the sliders at launch. So there
  is no "rerank done after=" line in any run, and the comparison is the blocks of the passes this
  ticket touches.

### First emulator run: index built on every inputs read (`09bb1ed4b`)

| Pass (3 rounds × 240 s) | 0.93.0 blocks / mean / max | Before blocks / mean / max | After blocks / mean / max |
| ----------------------- | -------------------------- | -------------------------- | ------------------------- |
| Home mix inputs         | 214 / 83 / 569 ms          | 40 / 106 / 581 ms          | 155 / 118 / 1,300 ms      |
| Genre mixes build       | 78 / 130 / 501 ms          | 2 / 69 / 72 ms             | 26 / 84 / 293 ms          |
| Artist mixes build      | 0                          | 0                          | 0                         |
| Home mixes rerank       | 10 / 61 / 105 ms           | 0                          | 0                         |

**Slower than 0.93.0:** in this first version, Home mix inputs blocked up to 1,300 ms (893,
1,300 and 1,000 ms, one in each round, all early in the launch while Home was rendering), against
569 ms in 0.93.0 and 581 ms before. That version built the index while reading the mix inputs, so
every launch paid for a pass over all the known non-D songs, even launches that built no mix (no
Artist build ran in any of these launches). The second commit (`2493143b3`) moves the index to
the first build that needs it.

### Not measured per ticket: for the family session

The owner moved emulator measurement to one session per family branch (30 November). The second
version (`2493143b3`, index built at the first build) was not measured on the emulator. The
family session should look at:

- **Home mix inputs** (`JS blocked … by Home mix inputs`): the one pass this ticket made slower
  than 0.93.0 in its first version. With the index off the inputs read, it should be back at or
  under 0.93.0 (mean 83 ms, max 569 ms over the three rounds above).
- **Artist mixes build** and **Genre mixes build** blocks, and the WaveTiming lines
  `Artist mixes rerank done after=` and `Genre mixes rerank done after=`. A rerank runs only when
  Discover's sliders change, so the session has to move a slider (Discover, New music or the mix
  sliders) after launch. With no network on the instance, the builds run from the cache.
- Count passes per launch, not sums: how many mix-input passes a launch runs varies a lot between
  rounds (10 to 87 here).

Ready scripts in `C:/w/1577-1586-out/`: `session2.sh` (boot `emulator-5586`, install, seed,
settle, snapshot, three interleaved rounds of 0.93.0, before and after, shut down; run it inside
`weak-slot-fifo.sh`), `measure.sh` (one cold launch from the snapshot, 240 s on Home; it installs
with `-r -d`, because the repacked APKs have version code 8502, below 0.93.0's 9900) and
`parse.sh` (blocks per pass and the "done after=" lines, per run).
