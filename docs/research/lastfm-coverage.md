# Larger Last.fm catalogue pilot (#2566)

**Do not ship this source.** The independently compiled Last.fm Genre Dataset (LFMGD)
added **0** safe fills beyond the existing chain. Its publisher also limits it to
noncommercial research. No recording data, new catalogue or credentials ship
with this report. No personal data left the machine during this comparison.

## Scope and findings

The frozen private sync sample from the #2562 pilot has 2,584 tracks. The
existing chain filled 3 of 170 blanks in simulation, leaving 167. This research
kept the through-2020 rule. Of the blanks, 103 were eligible, 39 were newer and
28 lacked a year. The figures below count Library tracks, including different
tracks by the same artist. An artist hit means an exact full credit.

| Among the 103 eligible blanks | 2020 raw snapshot | LFMGD | LFMGD only |
| ----------------------------- | ----------------: | ----: | ---------: |
| Credit present                |                 9 |     9 |          4 |
| Credit and full title present |                 2 |     2 |          1 |
| Safe genre fills              |                 0 |     0 |          0 |

Both LFMGD title hits had multiple track IDs. Both raw 2020 hits tied on
electronic, pop and dance. Neither artist coverage nor catalogue size predicts
a usable recording match. The 555 tracks dated after 2020 had zero full-title
and credit matches in LFMGD. The 65 undated tracks were excluded.

Across all 1,964 eligible tracks the raw 2020 source had 1,267 credit hits and
883 full keys. LFMGD had 908 and 346 respectively, including 42 credit hits and
37 full keys missing from the old source. Rejecting 175 duplicate keys and 41
duration failures left 130 matches. Two tied on tag strength and one lacked a
positive allowed tag. Of the 127 remaining candidates, 31 already agreed and
96 differed from the stored label. Only 23 of those differences were outside
the currently accepted Last.fm matches. A difference alone does not establish
higher quality.

A second pass checked both rejected blanks. Two of two IDs for one key
and three of five for the other remained within the duration tolerance.
Accepting the first result would risk a wrong recording. Among the first
20 accepted rows in input order, 7 would move from Rap/Hip Hop to Alternative.
These differences need review. Without independently verified
labels the sample cannot establish accuracy.

## Reproducing the comparison locally

1. Use a private snapshot as in #2562 in stable song ID order, with title, artist
   credit, duration in ms, year, stored genre and the three recorded provider
   outcomes per row. Use local, read-only copies. Recompute the baseline union
   over blanks. Never contact a provider with song details. With a different
   library the figures will differ.
2. Read the [2020 parquet](https://huggingface.co/datasets/takarajordan/LastFM_120K)
   pinned by [the existing generator](../../scripts/genre-pilot/build_lastfm.py).
   Count raw keys before tag filtering. Use the recorded production Last.fm
   outcomes for accepted matches, including Wave's aliases.
3. For noncommercial research only, use Hendrik Schreiber's
   [LFMGD archive and licence](https://www.tagtraum.com/msd_genre_datasets.html)
   from _Improving Genre Annotations for the Million Song Dataset_, ISMIR 2015,
   pp. 241-247. Use `msd_lastfm_map.cls.zip`, SHA-256
   `0120ee684313fc1ee63f56d918d5dc7922bab3b67a98bd6018af4987854ae366`.
   Join its first tab-separated field to `songs.track_id` in the
   [2011 Million Song Dataset](https://millionsongdataset.com/) metadata
   [mirror](https://huggingface.co/datasets/RichardErkhov/The_Million_Song_Dataset/tree/927eca58c7056aad4058f5c5935681c979cb1ce9),
   `AdditionalFiles.tar.gz` to `AdditionalFiles/track_metadata.db`, SHA-256
   `7eddb60d19f13999bb44eb11a63b236772bc42e18e1071b9f7a1600b871b7e5a`.
   The metadata mirror supplies a research input and does not grant redistribution
   rights. Check both sources' terms for your intended use before downloading.
   Ignore lines starting with `#` in the tag file. All 505,216 labelled IDs
   joined. Read only `track_id`, `artist_name`, `title` and `duration` from SQLite.
4. Use the generator's `clean` on each credit and title. Keep all guests,
   brackets, punctuation and version names. Reject multiple IDs per key
   before inspecting duration. Require both durations and an absolute gap
   of at most 3,000 ms after multiplying the MSD seconds by 1,000.
5. Ignore the inferred seed genre. From column three read alternating tag
   and strength pairs, requiring a unique maximum positive integer strength
   among the following exact tags. Compare stored and winning labels using
   lowercase alphanumeric characters only. Count a new fill only when the
   stored genre and all three baseline outcomes are empty.

```
rock electronic alternative indie pop metal alternativerock jazz
classicrock ambient folk punk indierock hardrock blackmetal progressiverock
deathmetal heavymetal soul classical rap industrial punkrock blues
thrashmetal metalcore postrock progressivemetal hiphop funk newwave trance
house reggae triphop techno postpunk indiepop rnb country melodicdeathmetal
powermetal emo posthardcore doommetal psychedelicrock synthpop gothicmetal
grunge britpop darkambient symphonicmetal grindcore numetal jpop poprock
bluesrock drumandbass ska
```

## Cost and alternatives

The metadata archive was 758,320,607 bytes. The tag ZIP was 51,338,486 bytes and the SQLite metadata 717,940,736 bytes. A
single desktop run took 11.3 seconds to read the ZIP and 103.3 seconds total
through the join, excluding download. This measures the research scan only. Android
latency remains unmeasured. The local join used no API quota. No assets or runtime work
were added to the device. Redistribution is out of scope under the publisher's
research-only terms.

Keep the current chain and measure safe alias and version-aware matching on
the existing sources first. If seeking broader coverage, request a catalogue
agreement with explicit app distribution and storage rights. The
[official Last.fm API](https://www.last.fm/api) requires prior contact for
research or commercial use. No such access was assumed or tested. A future
approved pilot should use an operator-managed key outside the app, confirm
quotas and retention terms first, and repeat the blank-only comparison before
considering deployment.
