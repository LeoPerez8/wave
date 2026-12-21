# Last.fm 2020 index audit (#2565)

Keep the exact index. The family experiment gained **0** safe fills across 2,584 files.
No aliases qualified for use. The generated index was identical to the previous index.
The phone keeps its exact replacements, Leave as Is and online fallback.

## Reproduce

Use the repository Node version, Python and DuckDB (pilot run with Python 3.10.6 and DuckDB 1.5.6).
Download [train.parquet](https://huggingface.co/datasets/takarajordan/LastFM_120K/resolve/main/train.parquet).
The generator and audit reject any change to the pinned SHA-256.

```sh
python -B -m unittest discover -s scripts/genre-pilot -p test_lastfm.py
python -B scripts/genre-pilot/build_lastfm.py train.parquet
git diff --exit-code -- packages/client/src/lastfm2020.ts
python -B scripts/genre-pilot/audit_lastfm.py train.parquet
```

For the file comparison append a private UTF-8 JSON array path to the audit command.
Each object has artist, title, album, durationMs, year and genre. Keep the input outside Git.
The audit uses Core locally for song and artist normalization and family lookup.
It prints counts only. The source-only run leaves file counts empty.

## Losses

All 122,877 source rows had a credit and title. There were 0 duplicate keys.
The baseline keeps a unique label at the highest applicable specificity.
For ties, require one Core family across all recognized genre flags and exclude flagged covers.
Count a family candidate only for an empty field. Each row or file appears in one category.

| Outcome                          | Source keys | Tagged files | Empty files |
| -------------------------------- | ----------: | -----------: | ----------: |
| Exact label                      |      86,004 |          658 |           0 |
| No recognized label              |      10,751 |           13 |           0 |
| Mixed families at highest level  |      14,305 |          155 |           2 |
| Same-family tie flagged as cover |         177 |            0 |           0 |
| Conflict at lower level          |       2,140 |           36 |           0 |
| Consistent family                |       9,500 |           19 |           0 |
| Full artist credit absent        |             |          603 |          92 |
| Full title absent for credit     |             |          377 |           9 |
| Unknown year                     |             |           37 |          28 |
| After 2020                       |             |          516 |          39 |

Among 1,964 eligible files, 639 exact labels differed and 19 already agreed.
Neither empty field with a tied label had family consensus. All 19 consistent family
matches had existing genres and therefore remained untouched.

As a diagnostic, retaining only alphanumeric characters separately in artist and title
produced 177 colliding keys. Among eligible misses this found 15 labeled and 3 mixed
candidates, all already tagged. None had independent identity evidence in the paired
inputs. The source has no duration and the files lack a shared recording ID.
Keep full guests and named versions. The folded counts overlap the misses above.
