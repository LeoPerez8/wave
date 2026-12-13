# Local sound profiles (#2158)

The phone worker runs only with Fix songs online, foreground activity and connectivity.
Fix Song, Fix Songs and the whole-Library command wake it even if the file needs no tag
changes. The current streaming entry, Magic Queue seed and radio candidates feed a
deduplicated priority set on a free turn. These triggers never fetch audio or wait on a
provider. They do not change DJ mood selection or enable transition ordering.

An ISRC tag can serve another copy with the same video, exact title, credit and duration
when the tag is unambiguous. A video alone is never a provider code. Existing DJ video
answers require compatible current credits, title, duration and no conflicting tag. The
existing DJ catalog can prioritize its own pending entries. Demand never inserts a new
metadata search candidate. An untagged recording without trusted copy evidence or a
compatible cached answer can remain unknown. The general metadata path is still
unqualified under the [recording audit](recording-match-audit.md).

The recording key includes edition-bearing title, credit, duration and code. Migration
0079 imports current file answers and their original dates. New answers fill missing
dimensions only. Library tags, edits and intentional clears are outside this store.
Only energy, acousticness and valence count toward completeness. Legacy DJ reads still
require mode. A failed page waits six hours, then thirty days on the third consecutive
failure. A miss or partial answer waits thirty days. The worker interleaves older
recordings with recent and requested ones.

## Evidence on 2026-12-13

The authorized #2152 desktop snapshot had 2,583 copies (2,339 files and 244 saved
streams), 2,575 identified recordings and one unresolved group of two copies. A read-only
recheck found the same copy counts and no ISRC column or feature tables. The frozen
sample had 7,484 identified recordings and no feature cache. No phone database was
provided. Coverage change, remaining provider misses and repeat attempts are therefore
**unavailable**. Neither sample supports a zero estimate or a confidence interval for
the change. No live metadata lookup was made on these data.

With authorized before and after copies, run the #2152 Library baseline separately for
each and retain the aggregates locally. Compare the same cohort and report current
Library growth separately. The current reader uses the version-checked views and
distinguishes retrying fields from misses. Count provider work per recording locally
with the following query on the upgraded copy. Attempts count committed recording
lookups, not HTTP batches or responses abandoned on cancellation.

```sql
SELECT count(*) AS attempted_recordings, sum(attempts) AS attempts,
       sum(attempts - 1) AS repeat_attempts,
       sum(failures = 0 AND NOT EXISTS (
         SELECT 1 FROM json_each(evidence) WHERE type = 'object'
       )) AS misses
FROM sound_profiles WHERE attempts > 0;
```
