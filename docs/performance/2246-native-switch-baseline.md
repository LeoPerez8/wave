# Native switch baseline (#2246)

## Lab (incomplete)

**Diagnostic snapshot only.** The original tables below predate the fixture audit and
must not be used for promotion. Ten `main+tabs` scenarios in round two used Simple effects
after the app measured 40 slow animation windows during tab switching. The live glass probe
settings alone did not reveal this. Startup on `main+home` and typing on `main+menus` in
round two lacked the metadata needed to confirm the Library and effects. Android closed
the connection during `main+home` Now Playing in round one, after six steps. Repeat those
captures separately with the prebuilt seed's Full glass setting and count the interruptions.

Coverage in the first table belongs to the named source (response mark, menu log or launch).
There were **zero verified Android presentations** in this snapshot. Some frames lacked a
display clock and some stamps used a fallback input or a draw before usable content.
Perfetto correlation requires the same surface, exact frame token, valid input origin
and content ready by that frame. A traced run remains separate from an untraced one.

Two rounds of 13 scenarios across six builds (156 scenario runs). The table pools samples by arm and reports nearest-rank percentiles in milliseconds. Round p50s show run-to-run variation. Missing presentations count as infinite latency. The interrupted third round is excluded. The emulator restarted during Now Playing runs. These builds predate the review fixes.

For the Home card menu, main had round medians of 126 and 90 ms versus 168 and 175 ms with the Home switch alone. The menu switch alone varied from 142 to 746 ms. Neither result supports promotion. No KEEP or REVERT decision is established for the integration build.

Pending work includes the third paired round, the stress library, background scan and download workloads, and trace attribution of input, processing and presentation. Reproduce the table with the perf.ts arms command on the reference-quiet manifest.

wave-marquee, weak profile: 2 cores on 2 host CPUs, GPU swiftshader_indirect, 4096 MB (emulator-5564), 60 Hz

### reference, quiet

| Action                    | Arm           | Source      |   n | Coverage |  p50 |     Range |  p90 |  p99 | Round p50s | Missed deadlines | JS blocks > 50 ms | Peak PSS | p90 ≤ 2 frames | p99 ≤ 50 ms | < 1% missed |
| ------------------------- | ------------- | ----------- | --: | -------: | ---: | --------: | ---: | ---: | ---------- | ---------------: | ----------------: | -------: | -------------- | ----------- | ----------- |
| hold-home-card/menu       | 1.70.0-ti     | menu        |   8 |     100% |  112 |    74–207 |  207 |  207 | 126, 77    |     76.7% of 146 |     71 (≤ 939 ms) |   349 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main          | menu        |   8 |     100% |  121 |    83–216 |  216 |  216 | 126, 90    |     74.8% of 143 |     42 (≤ 729 ms) |   356 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+tabs     | menu        |   8 |      63% |  110 |      70–∞ |    ∞ |    ∞ | ∞, 79      |     33.8% of 142 |   169 (≤ 3500 ms) |   324 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+home     | menu        |   8 |     100% |  175 |   135–386 |  386 |  386 | 168, 175   |     99.1% of 109 |    76 (≤ 1300 ms) |   346 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+viewport | menu        |   8 |     100% |  101 |    86–325 |  325 |  325 | 157, 96    |     69.4% of 144 |     51 (≤ 722 ms) |   335 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+menus    | menu        |   8 |     100% |  151 |  123–1200 | 1200 | 1200 | 142, 746   |     100.0% of 89 |   227 (≤ 1800 ms) |   353 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | 1.70.0-ti     | menu        |   8 |     100% |   84 |    73–436 |  436 |  436 | 393, 77    |     64.5% of 152 |    81 (≤ 1200 ms) |   367 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main          | menu        |   8 |     100% |  118 |    51–737 |  737 |  737 | 405, 80    |     68.2% of 154 |     73 (≤ 996 ms) |   384 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+tabs     | menu        |   8 |      88% |   91 |      70–∞ |    ∞ |    ∞ | 2500, 74   |     35.5% of 138 |   128 (≤ 3100 ms) |   337 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+home     | menu        |   8 |     100% |  325 |   143–855 |  855 |  855 | 385, 202   |     92.7% of 124 |   327 (≤ 2200 ms) |   375 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+viewport | menu        |   8 |     100% |  206 |    74–724 |  724 |  724 | 506, 98    |     67.5% of 151 |   100 (≤ 1400 ms) |   350 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+menus    | menu        |   8 |     100% |  275 |    97–416 |  416 |  416 | 275, 141   |     86.1% of 144 |     93 (≤ 723 ms) |   377 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | 1.70.0-ti     | menu        |   8 |     100% |  444 |    57–819 |  819 |  819 | 696, 65    |     67.5% of 154 |     87 (≤ 935 ms) |   413 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main          | menu        |   8 |     100% |   75 |    39–422 |  422 |  422 | 272, 43    |     72.2% of 158 |    77 (≤ 1300 ms) |   380 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main+tabs     | menu        |   8 |     100% |   70 |   41–4100 | 4100 | 4100 | 3100, 42   |     44.4% of 133 |  190 (≤ 19100 ms) |   354 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main+home     | menu        |   8 |     100% |   77 |    64–539 |  539 |  539 | 371, 65    |     77.2% of 149 |    85 (≤ 1400 ms) |   360 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main+viewport | none        |   8 |       0% |    – |         – |    – |    – | –          |     61.0% of 205 |    48 (≤ 2200 ms) |   321 MB | –              | –           | FAIL        |
| hold-playlist/menu        | main+menus    | menu        |   8 |      75% |  328 |      94–∞ |    ∞ |    ∞ | 312, 463   |      98.9% of 92 |    153 (≤ 992 ms) |   392 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | 1.70.0-ti     | menu        |   8 |     100% |  113 |    72–640 |  640 |  640 | 491, 98    |     71.0% of 155 |    61 (≤ 1400 ms) |   383 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main          | menu        |   8 |     100% |  172 |   110–605 |  605 |  605 | 269, 111   |     80.7% of 150 |     50 (≤ 680 ms) |   388 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+tabs     | menu        |   8 |      50% |   80 |      56–∞ |    ∞ |    ∞ | ∞, 63      |     38.1% of 134 |   203 (≤ 3200 ms) |   350 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+home     | menu        |   8 |     100% |  356 |   171–564 |  564 |  564 | 362, 293   |     96.5% of 142 |    97 (≤ 2300 ms) |   375 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+viewport | menu        |   8 |     100% |  147 |    75–930 |  930 |  930 | 696, 78    |     75.8% of 149 |    74 (≤ 1300 ms) |   379 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+menus    | menu        |   8 |      75% |  233 |     117–∞ |    ∞ |    ∞ | 163, 234   |     87.5% of 120 |   247 (≤ 8300 ms) |   383 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | 1.70.0-ti     | response    |   8 |     100% |  666 |   659–948 |  948 |  948 | 849, 663   |     38.1% of 278 |    72 (≤ 1300 ms) |   371 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main          | response    |   8 |     100% |  672 |  663–1145 | 1145 | 1145 | 881, 665   |     43.2% of 280 |    96 (≤ 1400 ms) |   395 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+tabs     | response    |   8 |     100% |  674 |  663–4622 | 4622 | 4622 | 4350, 670  |     27.6% of 246 |   205 (≤ 3500 ms) |   378 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+home     | response    |   8 |     100% |  743 |  674–1174 | 1174 | 1174 | 954, 685   |     81.3% of 187 |   289 (≤ 2000 ms) |   392 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+viewport | response    |   8 |     100% |  696 |  660–1019 | 1019 | 1019 | 932, 671   |     43.7% of 279 |    90 (≤ 1500 ms) |   377 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+menus    | response    |   8 |     100% |  705 |   667–967 |  967 |  967 | 953, 683   |     57.2% of 250 |    93 (≤ 1100 ms) |   402 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | 1.70.0-ti     | response    |   8 |     100% |   17 |      5–25 |   25 |   25 | 7, 18      |     66.1% of 183 |    72 (≤ 1300 ms) |   371 MB | pass           | pass        | FAIL        |
| now-playing-skipped/open  | main          | response    |   8 |     100% |    8 |      6–18 |   18 |   18 | 6, 8       |     63.7% of 190 |    96 (≤ 1400 ms) |   395 MB | pass           | pass        | FAIL        |
| now-playing-skipped/open  | main+tabs     | response    |   8 |     100% |    6 |     6–220 |  220 |  220 | 155, 6     |     43.8% of 192 |   205 (≤ 3500 ms) |   378 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | main+home     | response    |   8 |     100% |    9 |     6–125 |  125 |  125 | 7, 37      |     90.1% of 142 |   289 (≤ 2000 ms) |   392 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | main+viewport | response    |   8 |     100% |    7 |      5–21 |   21 |   21 | 7, 5       |     54.8% of 208 |    90 (≤ 1500 ms) |   377 MB | pass           | pass        | FAIL        |
| now-playing-skipped/open  | main+menus    | response    |   8 |     100% |    8 |      5–24 |   24 |   24 | 8, 8       |     61.6% of 190 |    93 (≤ 1100 ms) |   402 MB | pass           | pass        | FAIL        |
| now-playing/close         | 1.70.0-ti     | response    |   8 |     100% |  685 |   662–990 |  990 |  990 | 876, 674   |     41.5% of 265 |    95 (≤ 1200 ms) |   383 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main          | response    |   8 |     100% |  739 |  667–1060 | 1060 | 1060 | 999, 675   |     40.7% of 280 |     87 (≤ 744 ms) |   428 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+tabs     | response    |  11 |     100% |  997 |  656–1780 | 1419 | 1780 | 1124, 660  |     41.1% of 348 |   127 (≤ 1400 ms) |   409 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+home     | response    |   7 |     100% |  735 |  663–1182 | 1182 | 1182 | 1163, 690  |     65.9% of 205 |   494 (≤ 3900 ms) |   387 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+viewport | response    |   8 |     100% |  675 |  667–1032 | 1032 | 1032 | 917, 671   |     38.2% of 285 |   100 (≤ 1200 ms) |   399 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+menus    | response    |   8 |     100% |  694 |  672–1063 | 1063 | 1063 | 967, 676   |     59.2% of 240 |   130 (≤ 1100 ms) |   437 MB | FAIL           | FAIL        | FAIL        |
| now-playing/open          | 1.70.0-ti     | response    |   8 |     100% |    7 |      5–49 |   49 |   49 | 6, 7       |     61.9% of 181 |    95 (≤ 1200 ms) |   383 MB | FAIL           | pass        | FAIL        |
| now-playing/open          | main          | response    |   8 |     100% |    8 |      5–28 |   28 |   28 | 8, 7       |     53.2% of 203 |     87 (≤ 744 ms) |   428 MB | pass           | pass        | FAIL        |
| now-playing/open          | main+tabs     | response    |  11 |     100% |   12 |     5–267 |  231 |  267 | 14, 5      |     55.5% of 247 |   127 (≤ 1400 ms) |   409 MB | FAIL           | FAIL        | FAIL        |
| now-playing/open          | main+home     | response    |   7 |     100% |   14 |      6–31 |   31 |   31 | 9, 24      |     81.9% of 149 |   494 (≤ 3900 ms) |   387 MB | pass           | pass        | FAIL        |
| now-playing/open          | main+viewport | response    |   8 |     100% |    7 |      4–12 |   12 |   12 | 7, 7       |     55.8% of 197 |   100 (≤ 1200 ms) |   399 MB | pass           | pass        | FAIL        |
| now-playing/open          | main+menus    | response    |   8 |     100% |   12 |      6–44 |   44 |   44 | 9, 13      |     65.0% of 183 |   130 (≤ 1100 ms) |   437 MB | FAIL           | pass        | FAIL        |
| push-library/pop          | 1.70.0-ti     | response    |   8 |     100% |   64 |    41–118 |  118 |  118 | 77, 52     |     37.6% of 237 |     81 (≤ 910 ms) |   402 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main          | response    |   8 |     100% |   77 |    53–560 |  560 |  560 | 84, 55     |     39.8% of 236 |    84 (≤ 1200 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+tabs     | response    |   8 |     100% |   97 |    43–970 |  970 |  970 | 204, 90    |     35.7% of 129 |   256 (≤ 4300 ms) |   356 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+home     | response    |   8 |     100% |  129 |    72–338 |  338 |  338 | 89, 199    |     93.8% of 128 |   183 (≤ 1400 ms) |   384 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+viewport | response    |   8 |     100% |   64 |    52–201 |  201 |  201 | 58, 65     |     42.2% of 232 |    74 (≤ 1000 ms) |   376 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+menus    | response    |   8 |     100% |   76 |     62–99 |   99 |   99 | 76, 64     |     36.5% of 233 |    82 (≤ 1600 ms) |   393 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | 1.70.0-ti     | response    |   8 |     100% |  259 |   180–426 |  426 |  426 | 317, 184   |     55.5% of 238 |     81 (≤ 910 ms) |   402 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main          | response    |   8 |     100% |  267 |   146–613 |  613 |  613 | 267, 267   |     53.8% of 236 |    84 (≤ 1200 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+tabs     | response    |   8 |     100% |  194 |   95–1509 | 1509 | 1509 | 504, 114   |     42.4% of 125 |   256 (≤ 4300 ms) |   356 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+home     | response    |   8 |     100% |  392 |  366–1084 | 1084 | 1084 | 377, 523   |     91.5% of 164 |   183 (≤ 1400 ms) |   384 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+viewport | response    |   8 |     100% |  282 |   165–492 |  492 |  492 | 257, 282   |     54.4% of 241 |    74 (≤ 1000 ms) |   376 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+menus    | response    |   8 |     100% |  358 |   216–620 |  620 |  620 | 459, 253   |     53.1% of 258 |    82 (≤ 1600 ms) |   393 MB | FAIL           | FAIL        | FAIL        |
| queue/close               | 1.70.0-ti     | none        |   8 |       0% |    – |         – |    – |    – | –          |     40.2% of 209 |    79 (≤ 1400 ms) |   405 MB | –              | –           | FAIL        |
| queue/close               | main          | none        |   8 |       0% |    – |         – |    – |    – | –          |     32.0% of 219 |    68 (≤ 1200 ms) |   374 MB | –              | –           | FAIL        |
| queue/close               | main+tabs     | none        |   8 |       0% |    – |         – |    – |    – | –          |     26.2% of 202 |   152 (≤ 4600 ms) |   329 MB | –              | –           | FAIL        |
| queue/close               | main+home     | none        |   8 |       0% |    – |         – |    – |    – | –          |     76.9% of 156 |   109 (≤ 1500 ms) |   390 MB | –              | –           | FAIL        |
| queue/close               | main+viewport | none        |   8 |       0% |    – |         – |    – |    – | –          |     34.6% of 211 |   102 (≤ 1300 ms) |   365 MB | –              | –           | FAIL        |
| queue/close               | main+menus    | none        |   8 |       0% |    – |         – |    – |    – | –          |     56.5% of 161 |   185 (≤ 1100 ms) |   390 MB | –              | –           | FAIL        |
| queue/open                | 1.70.0-ti     | response    |   8 |     100% |   53 |     40–98 |   98 |   98 | 53, 76     |     33.9% of 310 |    79 (≤ 1400 ms) |   405 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main          | response    |   8 |     100% |   68 |    45–197 |  197 |  197 | 105, 64    |     36.4% of 283 |    68 (≤ 1200 ms) |   374 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+tabs     | response    |   8 |     100% |   89 |    46–701 |  701 |  701 | 344, 58    |     25.3% of 253 |   152 (≤ 4600 ms) |   329 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+home     | response    |   8 |     100% |  198 |   107–404 |  404 |  404 | 248, 127   |     66.1% of 233 |   109 (≤ 1500 ms) |   390 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+viewport | response    |   8 |     100% |   77 |    54–369 |  369 |  369 | 262, 67    |     30.8% of 292 |   102 (≤ 1300 ms) |   365 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+menus    | response    |   8 |     100% |  241 |   65–1267 | 1267 | 1267 | 241, 214   |     50.4% of 250 |   185 (≤ 1100 ms) |   390 MB | FAIL           | FAIL        | FAIL        |
| scroll-songs/fling-down   | 1.70.0-ti     | none        |   6 |       0% |    – |         – |    – |    – | –          |     24.5% of 371 |    74 (≤ 1000 ms) |   396 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main          | none        |   6 |       0% |    – |         – |    – |    – | –          |     24.8% of 322 |     66 (≤ 923 ms) |   394 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+tabs     | none        |   6 |       0% |    – |         – |    – |    – | –          |     15.5% of 277 |   302 (≤ 3600 ms) |   350 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+home     | none        |   6 |       0% |    – |         – |    – |    – | –          |     93.1% of 130 |   107 (≤ 1600 ms) |   377 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+viewport | none        |   6 |       0% |    – |         – |    – |    – | –          |     23.1% of 338 |     64 (≤ 703 ms) |   368 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+menus    | none        |   6 |       0% |    – |         – |    – |    – | –          |     93.7% of 175 |  183 (≤ 15200 ms) |   447 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | 1.70.0-ti     | none        |   6 |       0% |    – |         – |    – |    – | –          |     32.8% of 363 |    74 (≤ 1000 ms) |   396 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main          | none        |   6 |       0% |    – |         – |    – |    – | –          |     25.0% of 364 |     66 (≤ 923 ms) |   394 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+tabs     | none        |   6 |       0% |    – |         – |    – |    – | –          |     17.4% of 264 |   302 (≤ 3600 ms) |   350 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+home     | none        |   6 |       0% |    – |         – |    – |    – | –          |     92.5% of 159 |   107 (≤ 1600 ms) |   377 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+viewport | none        |   6 |       0% |    – |         – |    – |    – | –          |     18.0% of 345 |     64 (≤ 703 ms) |   368 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+menus    | none        |   6 |       0% |    – |         – |    – |    – | –          |     97.2% of 142 |  183 (≤ 15200 ms) |   447 MB | –              | –           | FAIL        |
| search-typing/type        | 1.70.0-ti     | response    |   8 |     100% |  432 |  142–1284 | 1284 | 1284 | 1115, 245  |     55.0% of 220 |    99 (≤ 1300 ms) |   361 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main          | response    |   8 |     100% |  254 |   99–1480 | 1480 | 1480 | 1234, 130  |     52.1% of 215 |    104 (≤ 954 ms) |   349 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+tabs     | response    |   8 |     100% |  344 |  204–7499 | 7499 | 7499 | 6173, 260  |     46.1% of 217 |   271 (≤ 3300 ms) |   341 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+home     | response    |   8 |     100% |  439 |  254–1544 | 1544 | 1544 | 904, 307   |     75.8% of 190 |   127 (≤ 2500 ms) |   362 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+viewport | response    |   8 |     100% |  735 |  277–1824 | 1824 | 1824 | 978, 329   |     56.3% of 229 |   106 (≤ 1900 ms) |   352 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+menus    | response    |   8 |      88% |  859 |     275–∞ |    ∞ |    ∞ | 859, 613   |     93.8% of 211 |   633 (≤ 3400 ms) |   369 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | 1.70.0-ti     | homeContent |   6 |     100% | 2639 | 2253–3668 | 3668 | 3668 | 2937, 2639 |     57.0% of 186 |    64 (≤ 1400 ms) |   292 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main          | homeContent |   6 |     100% | 2676 | 2553–5477 | 5477 | 5477 | 4864, 2562 |     50.0% of 174 |    71 (≤ 2000 ms) |   294 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+tabs     | homeContent |   6 |      50% | 3343 |    2531–∞ |    ∞ |    ∞ | ∞, 2546    |     46.0% of 176 |    87 (≤ 4800 ms) |   284 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+home     | homeContent |   6 |      50% | 5168 |    4286–∞ |    ∞ |    ∞ | 4790, ∞    |    100.0% of 100 |  447 (≤ 45500 ms) |   307 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+viewport | homeContent |   6 |     100% | 2943 | 2532–5184 | 5184 | 5184 | 4486, 2820 |     52.0% of 177 |    61 (≤ 1100 ms) |   289 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+menus    | homeContent |   6 |     100% | 2414 | 2286–5520 | 5520 | 5520 | 3540, 2414 |     46.6% of 193 |    76 (≤ 1300 ms) |   294 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | 1.70.0-ti     | response    |  12 |     100% |   89 |    61–133 |  100 |  133 | 80, 92     |     60.6% of 216 |   230 (≤ 1600 ms) |   352 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main          | response    |  12 |     100% |  123 |    68–401 |  184 |  401 | 83, 150    |     54.9% of 224 |   212 (≤ 1600 ms) |   364 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+tabs     | response    |  12 |     100% |  480 |    90–867 |  850 |  867 | 512, 298   |     63.2% of 190 |   356 (≤ 3500 ms) |   344 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+home     | response    |  12 |     100% |  233 |   80–1643 | 1288 | 1643 | 102, 412   |     94.1% of 153 |   342 (≤ 4200 ms) |   361 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+viewport | response    |  12 |     100% |  108 |    98–414 |  145 |  414 | 104, 112   |     59.1% of 176 |   214 (≤ 1100 ms) |   355 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+menus    | response    |  12 |     100% |   98 |    77–164 |  138 |  164 | 99, 98     |     53.8% of 225 |   234 (≤ 1500 ms) |   389 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | 1.70.0-ti     | response    |  20 |      80% |   85 |      54–∞ |    ∞ |    ∞ | 90, 70     |     50.6% of 395 |    66 (≤ 1300 ms) |   409 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main          | response    |  20 |      80% |  101 |      45–∞ |    ∞ |    ∞ | 107, 56    |     51.0% of 398 |    69 (≤ 1600 ms) |   396 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+tabs     | response    |  20 |      85% |  525 |      90–∞ |    ∞ |    ∞ | 1915, 204  |     52.0% of 406 |  523 (≤ 11100 ms) |   494 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+home     | response    |  20 |      85% |  200 |      60–∞ |    ∞ |    ∞ | 104, 316   |     94.2% of 278 |   322 (≤ 2400 ms) |   408 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+viewport | response    |  20 |      80% |   72 |      44–∞ |    ∞ |    ∞ | 93, 62     |     53.0% of 347 |    70 (≤ 1300 ms) |   367 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+menus    | response    |  20 |      80% |  107 |      67–∞ |    ∞ |    ∞ | 117, 91    |     50.8% of 413 |     90 (≤ 774 ms) |   420 MB | FAIL           | FAIL        | FAIL        |

Where the time went (p50 / p90 ms; frame parts: each attempt's slowest frame):

| Action                    | Arm           | Input delay | Processing | Presentation | Verified presented | Menu JS frame | Menu on screen | UI traversal |  UI draw |  RenderThread sync | RenderThread issue |                GPU |
| ------------------------- | ------------- | ----------: | ---------: | -----------: | -----------------: | ------------: | -------------: | -----------: | -------: | -----------------: | -----------------: | -----------------: |
| hold-home-card/menu       | 1.70.0-ti     |     10 / 23 |          – |            – |                  – |     130 / 309 |      112 / 207 |       2 / 66 |   3 / 14 |             8 / 38 |           21 / 157 |           30 / 134 |
| hold-home-card/menu       | main          |     15 / 20 |          – |            – |                  – |     128 / 218 |      121 / 216 |        1 / 5 |    4 / 7 |             8 / 23 |           30 / 141 |           32 / 164 |
| hold-home-card/menu       | main+tabs     |    23 / 462 |          – |            – |                  – |       123 / ∞ |        110 / ∞ |       3 / 79 |   3 / 65 |             4 / 14 |           9 / 1266 |           26 / 970 |
| hold-home-card/menu       | main+home     |     14 / 32 |          – |            – |                  – |     213 / 505 |      175 / 386 |        4 / 6 |   5 / 42 |            21 / 34 |           76 / 126 |          101 / 169 |
| hold-home-card/menu       | main+viewport |     15 / 24 |          – |            – |                  – |     130 / 441 |      101 / 325 |       2 / 61 |   3 / 38 |             8 / 54 |           19 / 109 |           31 / 208 |
| hold-home-card/menu       | main+menus    |     20 / 77 |          – |            – |                  – |    253 / 1200 |     151 / 1200 |      6 / 151 |   7 / 40 |            33 / 96 |           74 / 180 |           92 / 230 |
| hold-library-row/menu     | 1.70.0-ti     |     12 / 18 |          – |            – |                  – |     100 / 399 |       84 / 436 |       1 / 32 |   7 / 49 |             5 / 22 |           15 / 282 |           56 / 241 |
| hold-library-row/menu     | main          |     15 / 23 |          – |            – |                  – |     104 / 478 |      118 / 737 |        1 / 3 |   9 / 38 |             6 / 46 |           24 / 290 |           37 / 244 |
| hold-library-row/menu     | main+tabs     |    30 / 470 |          – |            – |                  – |        84 / ∞ |         91 / ∞ |        1 / 7 |  8 / 265 |            7 / 147 |          16 / 1154 |           30 / 822 |
| hold-library-row/menu     | main+home     |     14 / 33 |          – |            – |                  – |     306 / 823 |      325 / 855 |       1 / 44 |  17 / 47 |            12 / 20 |          104 / 357 |          107 / 203 |
| hold-library-row/menu     | main+viewport |     15 / 28 |          – |            – |                  – |    220 / 1000 |      206 / 724 |        1 / 4 |  10 / 65 |             5 / 66 |           22 / 215 |           37 / 187 |
| hold-library-row/menu     | main+menus    |     15 / 31 |          – |            – |                  – |     163 / 515 |      275 / 416 |        3 / 9 |  14 / 41 |             8 / 41 |           71 / 148 |          149 / 188 |
| hold-playlist/menu        | 1.70.0-ti     |     10 / 16 |          – |            – |                  – |     353 / 876 |      444 / 819 |        1 / 5 |   9 / 23 |             7 / 36 |           17 / 186 |           34 / 239 |
| hold-playlist/menu        | main          |     11 / 21 |          – |            – |                  – |     296 / 904 |       75 / 422 |        2 / 7 |   7 / 52 |             6 / 13 |           17 / 286 |           37 / 254 |
| hold-playlist/menu        | main+tabs     |    23 / 468 |          – |            – |                  – |       339 / ∞ |      70 / 4100 |       2 / 49 |   7 / 66 |            8 / 178 |           12 / 859 |           26 / 711 |
| hold-playlist/menu        | main+home     |      9 / 18 |          – |            – |                  – |     357 / 577 |       77 / 539 |       1 / 95 |  15 / 79 |             8 / 73 |           29 / 150 |           41 / 203 |
| hold-playlist/menu        | main+viewport |     11 / 58 |          – |            – |                  – |             – |              – |     20 / 345 |    1 / 4 |             5 / 33 |           16 / 188 |           82 / 299 |
| hold-playlist/menu        | main+menus    |     15 / 32 |          – |            – |                  – |       529 / ∞ |        328 / ∞ |        4 / ∞ |    8 / ∞ |             23 / ∞ |            100 / ∞ |            115 / ∞ |
| hold-song/menu            | 1.70.0-ti     |      9 / 19 |          – |            – |                  – |      65 / 415 |      113 / 640 |        1 / 3 |   9 / 57 |             6 / 54 |           15 / 237 |           39 / 293 |
| hold-song/menu            | main          |     13 / 45 |          – |            – |                  – |      82 / 284 |      172 / 605 |       3 / 54 |   8 / 61 |             5 / 35 |           26 / 160 |           46 / 263 |
| hold-song/menu            | main+tabs     |   24 / 1200 |          – |            – |                  – |        69 / ∞ |         80 / ∞ |        1 / 2 | 11 / 285 |            6 / 163 |           10 / 658 |          28 / 1168 |
| hold-song/menu            | main+home     |     15 / 19 |          – |            – |                  – |     144 / 197 |      356 / 564 |       2 / 56 |  16 / 48 |            14 / 48 |           48 / 117 |           53 / 287 |
| hold-song/menu            | main+viewport |     13 / 21 |          – |            – |                  – |      82 / 550 |      147 / 930 |        1 / 4 |   8 / 44 |             5 / 76 |           21 / 224 |           41 / 258 |
| hold-song/menu            | main+menus    |     15 / 65 |          – |            – |                  – |       287 / ∞ |        233 / ∞ |        1 / 9 |  21 / 37 |             9 / 43 |           86 / 329 |           92 / 601 |
| now-playing-skipped/close | 1.70.0-ti     |     12 / 29 |  658 / 933 |            – |                  – |             – |              – |        2 / 5 |   8 / 36 |             7 / 34 |            14 / 48 |           37 / 129 |
| now-playing-skipped/close | main          |     13 / 21 | 659 / 1137 |            – |                  – |             – |              – |       2 / 46 |   0 / 10 |             7 / 54 |            12 / 65 |           36 / 251 |
| now-playing-skipped/close | main+tabs     |    21 / 179 | 658 / 4472 |            – |                  – |             – |              – |       2 / 20 |   7 / 13 |             5 / 43 |           10 / 132 |           41 / 698 |
| now-playing-skipped/close | main+home     |     17 / 84 | 725 / 1102 |            – |                  – |             – |              – |       6 / 27 |   0 / 49 |            21 / 42 |            48 / 82 |           38 / 175 |
| now-playing-skipped/close | main+viewport |     12 / 66 | 676 / 1006 |            – |                  – |             – |              – |       2 / 64 |   2 / 54 |             6 / 34 |            24 / 65 |           31 / 150 |
| now-playing-skipped/close | main+menus    |     14 / 28 |  689 / 957 |            – |                  – |             – |              – |       3 / 23 |   8 / 15 |            10 / 40 |           20 / 110 |           32 / 157 |
| now-playing-skipped/open  | 1.70.0-ti     |    17 / 169 |   -22 / 15 |            – |                  – |             – |              – |       6 / 32 |    1 / 3 |            14 / 42 |           39 / 156 |           28 / 210 |
| now-playing-skipped/open  | main          |    18 / 228 |    -15 / 5 |            – |                  – |             – |              – |      11 / 74 |  21 / 66 |            11 / 61 |           18 / 101 |           55 / 179 |
| now-playing-skipped/open  | main+tabs     |    36 / 297 |  -13 / 133 |            – |                  – |             – |              – |       6 / 13 |   5 / 52 |            7 / 103 |           10 / 153 |           32 / 538 |
| now-playing-skipped/open  | main+home     |    25 / 102 |   -16 / 22 |            – |                  – |             – |              – |       9 / 71 |  25 / 57 |            20 / 47 |            44 / 73 |          119 / 188 |
| now-playing-skipped/open  | main+viewport |     17 / 41 |    -11 / 6 |            – |                  – |             – |              – |       5 / 22 |  17 / 73 |             6 / 60 |             9 / 87 |           34 / 151 |
| now-playing-skipped/open  | main+menus    |     17 / 37 |    -12 / 7 |            – |                  – |             – |              – |       7 / 41 |  16 / 25 |             8 / 51 |           20 / 140 |           34 / 155 |
| now-playing/close         | 1.70.0-ti     |     11 / 22 |  671 / 982 |            – |                  – |             – |              – |        3 / 6 |  11 / 41 |            10 / 77 |            12 / 59 |           36 / 141 |
| now-playing/close         | main          |     15 / 20 | 727 / 1045 |            – |                  – |             – |              – |       2 / 11 |    0 / 1 |             8 / 39 |           17 / 136 |           85 / 206 |
| now-playing/close         | main+tabs     |     15 / 61 | 980 / 1395 |            – |                  – |             – |              – |       5 / 37 |   2 / 28 |            40 / 79 |           94 / 151 |          136 / 185 |
| now-playing/close         | main+home     |     16 / 25 | 712 / 1171 |            – |                  – |             – |              – |       4 / 12 |   3 / 13 |            13 / 73 |           29 / 111 |           44 / 155 |
| now-playing/close         | main+viewport |     15 / 32 | 659 / 1017 |            – |                  – |             – |              – |       2 / 16 |   0 / 30 |             9 / 58 |           15 / 127 |           28 / 128 |
| now-playing/close         | main+menus    |     18 / 47 | 669 / 1048 |            – |                  – |             – |              – |        2 / 9 |   2 / 31 |            17 / 47 |            20 / 85 |           87 / 187 |
| now-playing/open          | 1.70.0-ti     |     20 / 58 |   -14 / 16 |            – |                  – |             – |              – |       5 / 28 |    0 / 8 |             8 / 40 |            14 / 82 |           33 / 165 |
| now-playing/open          | main          |     18 / 36 |     -9 / 7 |            – |                  – |             – |              – |       4 / 34 |  13 / 18 |             7 / 85 |            9 / 107 |           33 / 137 |
| now-playing/open          | main+tabs     |    24 / 210 |    -14 / 4 |            – |                  – |             – |              – |       6 / 32 |   3 / 19 |           38 / 113 |           89 / 155 |          141 / 216 |
| now-playing/open          | main+home     |     42 / 78 |    -28 / 8 |            – |                  – |             – |              – |       7 / 28 | 21 / 174 |            18 / 83 |            31 / 98 |           76 / 186 |
| now-playing/open          | main+viewport |     20 / 26 |    -14 / 6 |            – |                  – |             – |              – |       7 / 48 |  11 / 25 |            12 / 56 |             9 / 83 |           33 / 164 |
| now-playing/open          | main+menus    |     36 / 86 |    -25 / 7 |            – |                  – |             – |              – |       8 / 72 |  16 / 86 |            10 / 66 |            13 / 76 |           35 / 164 |
| push-library/pop          | 1.70.0-ti     |      9 / 25 |   50 / 110 |            – |                  – |             – |              – |       1 / 11 |   4 / 10 |             3 / 35 |            12 / 79 |           38 / 201 |
| push-library/pop          | main          |     10 / 17 |   66 / 555 |            – |                  – |             – |              – |        1 / 4 |   4 / 38 |             4 / 21 |           12 / 100 |           30 / 219 |
| push-library/pop          | main+tabs     |    38 / 242 |   63 / 728 |            – |                  – |             – |              – |       1 / 12 | 15 / 141 |            8 / 327 |           10 / 205 |          26 / 1072 |
| push-library/pop          | main+home     |     27 / 90 |  102 / 265 |            – |                  – |             – |              – |       1 / 36 |  13 / 76 |            11 / 34 |            48 / 83 |          119 / 174 |
| push-library/pop          | main+viewport |     14 / 30 |   45 / 195 |            – |                  – |             – |              – |        1 / 2 |   7 / 54 |             4 / 21 |            13 / 82 |           41 / 223 |
| push-library/pop          | main+menus    |     14 / 21 |    55 / 87 |            – |                  – |             – |              – |        1 / 5 |   5 / 23 |             5 / 60 |           14 / 102 |           35 / 256 |
| push-library/push         | 1.70.0-ti     |     20 / 73 |  248 / 402 |            – |                  – |             – |              – |        1 / 6 |  29 / 99 |             8 / 43 |           25 / 110 |           41 / 182 |
| push-library/push         | main          |     15 / 59 |  254 / 606 |            – |                  – |             – |              – |        1 / 3 |  20 / 37 |            10 / 70 |            29 / 70 |           41 / 238 |
| push-library/push         | main+tabs     |    17 / 279 | 177 / 1230 |            – |                  – |             – |              – |        1 / 3 | 39 / 525 |           23 / 425 |            8 / 278 |           28 / 441 |
| push-library/push         | main+home     |    30 / 112 | 374 / 1054 |            – |                  – |             – |              – |       2 / 42 |  43 / 79 |            17 / 55 |           60 / 256 |          123 / 483 |
| push-library/push         | main+viewport |     28 / 93 |  254 / 399 |            – |                  – |             – |              – |       2 / 30 |  19 / 44 |             6 / 47 |            21 / 71 |           37 / 233 |
| push-library/push         | main+menus    |    20 / 116 |  337 / 599 |            – |                  – |             – |              – |       5 / 49 |  30 / 73 |             8 / 43 |            16 / 73 |           44 / 175 |
| queue/close               | 1.70.0-ti     |     19 / 59 |          – |            – |                  – |             – |              – |        1 / 3 |    0 / 1 |             5 / 44 |            12 / 70 |           32 / 185 |
| queue/close               | main          |     16 / 29 |          – |            – |                  – |             – |              – |        1 / 3 |    0 / 3 |             5 / 12 |             7 / 41 |           30 / 147 |
| queue/close               | main+tabs     |    17 / 192 |          – |            – |                  – |             – |              – |        2 / 5 |    0 / 4 |            3 / 140 |            5 / 118 |           28 / 465 |
| queue/close               | main+home     |     22 / 25 |          – |            – |                  – |             – |              – |       1 / 78 |    0 / 2 |             9 / 39 |            46 / 61 |          108 / 175 |
| queue/close               | main+viewport |     13 / 24 |          – |            – |                  – |             – |              – |       3 / 35 |    0 / 9 |             9 / 16 |            7 / 111 |           31 / 193 |
| queue/close               | main+menus    |     14 / 50 |          – |            – |                  – |             – |              – |       1 / 14 |    0 / 2 |             7 / 43 |            27 / 67 |           95 / 193 |
| queue/open                | 1.70.0-ti     |     11 / 25 |    44 / 90 |            – |                  – |             – |              – |       2 / 20 |   7 / 13 |            10 / 49 |            10 / 49 |           31 / 200 |
| queue/open                | main          |    64 / 195 |     5 / 52 |            – |                  – |             – |              – |       1 / 43 |   9 / 87 |             3 / 26 |            14 / 60 |           37 / 154 |
| queue/open                | main+tabs     |    74 / 345 |    6 / 574 |            – |                  – |             – |              – |        2 / 5 |   8 / 16 |             5 / 22 |           11 / 182 |           40 / 590 |
| queue/open                | main+home     |    21 / 248 |   42 / 383 |            – |                  – |             – |              – |       6 / 34 | 15 / 109 |            10 / 62 |           20 / 106 |           44 / 143 |
| queue/open                | main+viewport |    63 / 268 |    8 / 241 |            – |                  – |             – |              – |       2 / 50 |   7 / 67 |             5 / 63 |            7 / 107 |           29 / 179 |
| queue/open                | main+menus    |   123 / 357 |  19 / 1143 |            – |                  – |             – |              – |       3 / 25 | 18 / 119 |             7 / 45 |            36 / 96 |          121 / 192 |
| scroll-songs/fling-down   | 1.70.0-ti     |     14 / 23 |          – |            – |                  – |             – |              – |        3 / 9 |   6 / 74 |             6 / 46 |            30 / 74 |            28 / 98 |
| scroll-songs/fling-down   | main          |     16 / 20 |          – |            – |                  – |             – |              – |        1 / 6 |   2 / 31 |             3 / 36 |            28 / 68 |            40 / 82 |
| scroll-songs/fling-down   | main+tabs     |    18 / 461 |          – |            – |                  – |             – |              – |        0 / 1 |  4 / 306 |             3 / 76 |           11 / 437 |           27 / 777 |
| scroll-songs/fling-down   | main+home     |     14 / 24 |          – |            – |                  – |             – |              – |       5 / 23 |   4 / 39 |            13 / 54 |           52 / 171 |           67 / 144 |
| scroll-songs/fling-down   | main+viewport |     13 / 28 |          – |            – |                  – |             – |              – |        0 / 1 |   4 / 42 |             6 / 10 |           14 / 121 |           34 / 129 |
| scroll-songs/fling-down   | main+menus    |     16 / 30 |          – |            – |                  – |             – |              – |       1 / 10 |  10 / 84 |            20 / 30 |            51 / 70 | 99 / 1297034255489 |
| scroll-songs/fling-up     | 1.70.0-ti     |     10 / 32 |          – |            – |                  – |             – |              – |        2 / 8 |   5 / 52 |             6 / 37 |           18 / 125 |           35 / 149 |
| scroll-songs/fling-up     | main          |     15 / 20 |          – |            – |                  – |             – |              – |       1 / 44 |   7 / 66 | 12 / 2362172312674 |     51 / 844437815 |    96 / 4503668348 |
| scroll-songs/fling-up     | main+tabs     |   14 / 4185 |          – |            – |                  – |             – |              – |        1 / 7 |  5 / 489 |            3 / 150 |           17 / 535 |           30 / 867 |
| scroll-songs/fling-up     | main+home     |     19 / 35 |          – |            – |                  – |             – |              – |       2 / 50 |   9 / 42 |             9 / 23 |            52 / 91 |           71 / 132 |
| scroll-songs/fling-up     | main+viewport |      8 / 20 |          – |            – |                  – |             – |              – |        1 / 8 |   5 / 18 |             3 / 38 |            12 / 57 |            26 / 96 |
| scroll-songs/fling-up     | main+menus    |     14 / 54 |          – |            – |                  – |             – |              – |        1 / 6 | 43 / 192 |            49 / 87 |           56 / 281 |           95 / 228 |
| search-typing/type        | 1.70.0-ti     |           – |          – |            – |                  – |             – |              – |       3 / 22 | 14 / 108 |             4 / 70 |           12 / 217 |           36 / 367 |
| search-typing/type        | main          |           – |          – |            – |                  – |             – |              – |        3 / 8 |   2 / 99 |             5 / 90 |           12 / 139 |           34 / 482 |
| search-typing/type        | main+tabs     |           – |          – |            – |                  – |             – |              – |      4 / 162 | 19 / 874 |           10 / 207 |           13 / 429 |          26 / 1016 |
| search-typing/type        | main+home     |           – |          – |            – |                  – |             – |              – |       5 / 13 |   2 / 41 |             4 / 25 |           38 / 160 |          101 / 329 |
| search-typing/type        | main+viewport |           – |          – |            – |                  – |             – |              – |       5 / 21 |  14 / 34 |             6 / 66 |           20 / 106 |           53 / 317 |
| search-typing/type        | main+menus    |           – |          – |            – |                  – |             – |              – |      10 / 30 | 10 / 139 |            16 / 76 |           33 / 142 |          100 / 216 |
| startup/cold              | 1.70.0-ti     |           – |          – |            – |                  – |             – |              – |      14 / 66 |  45 / 91 |            17 / 54 |        1215 / 2283 |           70 / 284 |
| startup/cold              | main          |           – |          – |            – |                  – |             – |              – |      15 / 55 | 54 / 148 | 26 / 1015295380117 |  1560 / 1125917087 |   213 / 5629585435 |
| startup/cold              | main+tabs     |           – |          – |            – |                  – |             – |              – |     33 / 279 | 68 / 115 |             5 / 99 |        1055 / 4172 |           58 / 327 |
| startup/cold              | main+home     |           – |          – |            – |                  – |             – |              – |       71 / ∞ |   25 / ∞ |             83 / ∞ |           2190 / ∞ |            216 / ∞ |
| startup/cold              | main+viewport |           – |          – |            – |                  – |             – |              – |     32 / 204 |  37 / 99 |            16 / 47 |        1482 / 2456 |           92 / 225 |
| startup/cold              | main+menus    |           – |          – |            – |                  – |             – |              – |      17 / 87 |  36 / 60 |  130 / 72057286999 |   1333 / 846825817 |           91 / 363 |
| tab-first/first           | 1.70.0-ti     |     23 / 42 |    63 / 73 |            – |                  – |             – |              – |        1 / 3 |   1 / 14 |            10 / 14 |            34 / 90 |           76 / 170 |
| tab-first/first           | main          |     21 / 38 |  100 / 142 |            – |                  – |             – |              – |        1 / 5 |  10 / 88 |            10 / 46 |            32 / 80 |           70 / 174 |
| tab-first/first           | main+tabs     |    66 / 157 |  324 / 769 |            – |                  – |             – |              – |        1 / 6 |   7 / 25 |           17 / 103 |           48 / 218 |           88 / 324 |
| tab-first/first           | main+home     |     39 / 49 | 209 / 1240 |            – |                  – |             – |              – |       1 / 14 |  9 / 363 |            15 / 35 |           89 / 134 |          128 / 174 |
| tab-first/first           | main+viewport |     18 / 31 |   87 / 137 |            – |                  – |             – |              – |        1 / 4 |   3 / 14 |             7 / 21 |           62 / 122 |           73 / 115 |
| tab-first/first           | main+menus    |     15 / 31 |   78 / 107 |            – |                  – |             – |              – |        1 / 5 |   6 / 11 |             5 / 11 |           45 / 100 |           79 / 140 |
| tab-switch/tab            | 1.70.0-ti     |     13 / 20 |     75 / ∞ |            – |                  – |             – |              – |        1 / 5 |   4 / 30 |             3 / 33 |            37 / 59 |           53 / 168 |
| tab-switch/tab            | main          |     11 / 16 |     85 / ∞ |            – |                  – |             – |              – |        1 / 2 |   9 / 49 |             7 / 35 |            36 / 66 |           52 / 126 |
| tab-switch/tab            | main+tabs     |     30 / 89 |    497 / ∞ |            – |                  – |             – |              – |       1 / 20 | 30 / 212 |            20 / 96 |           16 / 177 |           33 / 209 |
| tab-switch/tab            | main+home     |     17 / 56 |    172 / ∞ |            – |                  – |             – |              – |       3 / 16 |  17 / 86 |            20 / 48 |            45 / 77 |           83 / 128 |
| tab-switch/tab            | main+viewport |     12 / 21 |     59 / ∞ |            – |                  – |             – |              – |        1 / 6 |   2 / 20 |             4 / 12 |            28 / 49 |           52 / 112 |
| tab-switch/tab            | main+menus    |     14 / 22 |     99 / ∞ |            – |                  – |             – |              – |       1 / 22 |  10 / 34 |             8 / 36 |            15 / 64 |           38 / 141 |

Scans (the app log's "Scan done" lines):

| Fixture, condition | Scan                      | Arm           |   n | Files read (max) | p50 s |  Range s | p90 s | Round p50s s | Saves p50 s |
| ------------------ | ------------------------- | ------------- | --: | ---------------: | ----: | -------: | ----: | ------------ | ----------: |
| reference, quiet   | incremental, nothing read | 1.70.0-ti     |  25 |                0 |   4.6 |  2.6–8.9 |   6.7 | 4.6, 4.3     |         0.0 |
| reference, quiet   | incremental, nothing read | main          |  25 |                0 |   3.2 |  2.6–9.4 |   5.2 | 3.2, 3.3     |         0.0 |
| reference, quiet   | incremental, nothing read | main+tabs     |  13 |                0 |   2.9 |  2.7–6.9 |   4.4 | 2.9          |         0.0 |
| reference, quiet   | incremental, nothing read | main+home     |  20 |                0 |   5.0 | 2.9–11.1 |  10.5 | 5.5, 4.7     |         0.0 |
| reference, quiet   | incremental, nothing read | main+viewport |  24 |                0 |   3.3 |  2.7–9.5 |   6.4 | 3.9, 2.9     |         0.0 |
| reference, quiet   | incremental, nothing read | main+menus    |  23 |                0 |   4.5 | 2.9–28.0 |   8.5 | 3.5, 5.4     |         0.0 |

## What the baseline taught

The first attempt at round three on 1.70.0-ti ran during high host activity. Android recorded
an input dispatch ANR at 18:31:43 UTC on 15 December during the Home card hold. The launcher
replaced Wave and the runner skipped the remaining holds despite returning exit code zero.
The playlist hold then failed to find the Playlists tab. The harness archived this attempt
under `discarded/reference-quiet/1.70.0-ti-r3-attempt1` and restarted the entire arm.
Count this as a failed session even if its replacement succeeds. It cannot establish whether
the integration build has the same problem.

The reference data includes missing presentations and restarts. A successful process exit alone
does not establish that Android presented the requested screen. Preserve failed attempts in the
denominator and check the presented content against the trace before interpreting a gain.
The switches here compare variants built from 5df930132. They cannot isolate subsequent changes
to Library, Related, Search or release-date reads.

## KEEP or REVERT

Compare each isolated change with its control on the same fixture and workload for at least three
paired rounds. Use each control's minimum and maximum round medians as the observed baseline
range. Report the paired differences and the pooled nearest-rank tails alongside that range.
Revert a change whose gain stays inside run-to-run variation or that regresses memory, scan speed
or smoothness. A missing comparison remains pending and blocks promotion.

## Field

Pending per-device ti logs.
