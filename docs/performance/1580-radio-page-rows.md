# #1580 A cached radio is read on its own

Ticket #1580, part of spec #1577. Branch `feat/1580-radio-page-rows`, based on the integration
branch `feat/1577-cheaper-computations` at `e412fc437`.

## What changed

Before, every cached radio (artist and song radios, read by Home's mixes, the Magic Queue and
playlist suggestions) lived in one key-value entry, `candidateCatalog.radioPages`, up to 5,000
songs. Each lookup read the whole entry with `getItemSync` on the JS thread, parsed it, and checked
every song with a stringify/parse round trip, and three catalog instances each kept a copy.

Now each radio is one row of `radioPages.db` (`apps/mobile/src/ytmusic/radioPageRows.ts`), read
with expo-sqlite's asynchronous API. A lookup reads only the rows it asks for, and a rerank or a
Magic Queue batch asks for all its seeds' rows in one read. Offline mixes still read pages of any
age the cache keeps, and the 60-day expiry and 5,000-song cap are decided in Core
(`radioPagesTrim`). The first open moves the old entry into rows, then deletes it. That one-time
move logs the old entry's size and how long reading it took, for example:

```
I WaveRecommendations: Radio page cache: old value 901068 chars read in <n> ms
```

## Result

**The emulator criterion is unverified.** I have no emulator numbers for the steps the ticket
names ("Home mixes rerank" and "Magic Queue batch"), so I can't say whether any step is slower
than 0.93.0.

The host-only measurement below shows that the cost the ticket removes shrinks by about 25
times for a rerank of six seeds.

## Host proxy (not a phone, not the emulator)

`node` 24 on the build PC, with the same seed as the emulator runs: 100 radios × 50 songs, 901,068
characters. Median of 30 runs after 5 warm-ups, in Core's own code. It leaves out the
synchronous SQLite read of the 901 KB value that the old path also paid on the JS thread, and the
new path's asynchronous read, which runs off it.

| What one lookup parses and checks       |  Median |
| --------------------------------------- | ------: |
| Before: the whole value, any lookup     | 13.1 ms |
| After: 1 radio (a song radio)           | 0.10 ms |
| After: 6 radios (a rerank of six seeds) | 0.52 ms |
| After: 12 radios                        | 0.63 ms |

The weak phone is several times slower than this PC, and the old path paid the 13 ms on each
lookup, so a rerank or a batch that looks up several seeds paid it several times.

## What the emulator runs did and didn't show

Emulator `wave-marquee`, weak profile (`scripts/perf/weakEmulator.ts`: 2 cores on 2 host CPUs,
GPU `swiftshader_indirect`, 4096 MB), its own instance `emulator-5580`, 29 November 2026 from
17:08 to about 18:05 (UTC-3).

The seed was a Library from `scripts/perf/seed.ts` (3,000 songs) and the old single entry at its
cap: 100 radios × 50 songs for the 100 most played artists, read a day earlier. The network was
off, so mixes could only come from the cache. Each build had three cold launches, 90 s on Home
each, with the seed restored before each launch. This is total JS-blocked time per launch, median
of 3:

| Build                                | All JS-blocked time | Longest block |
| ------------------------------------ | ------------------: | ------------: |
| 0.93.0                               |           37,654 ms |      2,900 ms |
| Integration before #1580 (e412fc437) |           27,953 ms |      3,700 ms |
| #1580 (47bdcb2f4)                    |           28,104 ms |      2,000 ms |

**These launches never read the radio cache**, so the table doesn't measure this change:

- The #1580 build never logged the one-time move, which runs on the cache's first read.
- The offline Artist and Genre mix builds started but didn't finish in 90 s.
- The seed had no saved mixes, so no rerank could run. A rerank runs when Home is focused and the
  sliders differ from the ones the saved mixes were ranked at.
- No song played, so no Magic Queue batch ran.

The table only shows that launch to Home isn't slower than 0.93.0 on this emulator.

The longer run meant to reach the mix builds (8 minutes on Home) produced nothing: the emulator
was shut down from outside this session during it. Four other sessions' emulators on the same PC
were pinned to the same two host CPUs (`0x14`). Mine was moved to two idle CPUs (`0x1400`) after
it kept failing to boot.

## How to measure it

On the Xiaomi or a free weak emulator:

1. Seed a Library (`node scripts/perf/seed.ts`).
2. Let Wave build Home's mixes online once, then turn the network off.
3. Save `wave.db` and `ExpoSQLiteStorage` with the old `candidateCatalog.radioPages` entry at its
   cap. The seed script used here is `node seed-radios.mjs <wave.db> <ExpoSQLiteStorage>`.
4. Change a Discover slider so the saved mixes' `rankedWith` differs, then return to Home: that
   runs "Home mixes rerank".
5. Compare its `rerank done after=` line and the JS blocks named "Home mixes rerank" across 0.93.0,
   the integration branch and this branch.
6. Play a song with the Magic Queue on to compare "Magic Queue batch".
