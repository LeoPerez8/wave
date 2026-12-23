# Speed after #2691: 2.17.2-ti against 2.23.2-ti

In progress. The timed taps and screens are not measured yet; this holds what is.

- **A**: v2.17.2-ti, `7398f9f70`. **B**: v2.23.2-ti, `fc209e798`.
- The comparison covers every change between the two tags, not only #2691.
- Data: the reference seed (3,000 songs, 900 artists, 1,500 albums, 26,700 entries in 60 playlists,
  the largest with 3,858, and 12,000 plays). It is the same in both versions.

## Database operations, timed on the PC

These ran in Node on the PC, not on the emulator or a phone, so read the ratios and not the
milliseconds. Each value is the median of six runs, with the lowest and highest run in brackets.
A and B alternated. p is an exact Mann-Whitney test on the runs' medians. Two of the eight pairs
ran while the PC was at 89-100% CPU; they were left out and two more were run.

| Operation                                    | A, ms               | B, ms               | Change | p     |
| -------------------------------------------- | ------------------- | ------------------- | ------ | ----- |
| Playlist check after an edit, mid-size       | 109.8 (106.1-176.8) | 1.6 (1.6-1.7)       | -99%   | 0.002 |
| Playlist check after an edit, 3,858 entries  | 112.9 (106.1-148.0) | 16.1 (15.3-17.4)    | -86%   | 0.002 |
| Playlist check, full count                   | 110.2 (106.9-118.1) | 116.8 (109.8-121.6) | +6%    | 0.132 |
| End of a scan, matching every playlist entry | 69.4 (67.7-73.6)    | 2.2 (2.1-2.2)       | -97%   | 0.002 |
| End of a download, matching one new song     | 0.24 (0.23-0.25)    | 0.27 (0.26-0.46)    | +15%   | 0.002 |
| Scan with 150 changed songs, matching them   | 0.85 (0.81-0.88)    | 0.95 (0.94-1.00)    | +12%   | 0.002 |
| Recap of a year, reading plays               | 315.1 (305.7-326.9) | 182.2 (179.6-188.7) | -42%   | 0.002 |
| Recap of a month, reading plays              | 188.0 (184.1-195.9) | 59.9 (58.6-66.0)    | -68%   | 0.002 |

## Work counted, not timed

Rows returned to JavaScript by one operation. Rows SQLite walks inside a query are not counted.

| Operation                                    | Rows, A | Rows, B | Queries, A | Queries, B |
| -------------------------------------------- | ------- | ------- | ---------- | ---------- |
| Playlist check after an edit, mid-size       | 26,700  | 314     | 1          | 2          |
| Playlist check after an edit, 3,858 entries  | 26,700  | 3,918   | 1          | 2          |
| Playlist check, full count                   | 26,700  | 26,760  | 1          | 2          |
| End of a scan, matching every playlist entry | 29,701  | 1       | 4          | 3          |
| End of a download, matching one new song     | 1       | 1       | 2          | 2          |
| Scan with 150 changed songs, matching them   | 150     | 150     | 2          | 2          |
| Recap of a year, reading plays               | 65,159  | 35,282  | 37         | 14         |
| Recap of a month, reading plays              | 30,741  | 6,496   | 27         | 14         |

What one row mounts, from the render harness:

| Row          | Elements, A | Elements, B | Icon paths, A | Icon paths, B |
| ------------ | ----------- | ----------- | ------------- | ------------- |
| Song row     | 35          | 30          | 8             | 3             |
| Playlist row | 22          | 17          | 6             | 1             |
