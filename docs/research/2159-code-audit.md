# Offline code audit (#2159, #2166)

## Protocol frozen before the cross-provider join

Use the public recording resolver and aggregate audit as test boundaries. Check
blind decisions, conflicting editions, duplicate evidence and missing labels.
Fixtures cannot establish real precision.

Pool the two existing Deezer track caches by track ID in sorted file order.
Use MusicBrainz recording metadata from the 50,000 benchmark and the Library
candidate extract as queries, reported separately. Take one query per recording
(benchmark first). Require one valid code per recording, not shared with another
recording in either extract. Never select a query by provider code availability.
Use the benchmark album or the first available release by numeric release ID.
Keep the full title and artist credit (case and whitespace folded), positive
durations within one second and Core version compatibility. Accept only one
distinct compatible provider track. Hide all identifiers except opaque row keys.
Score exact withheld code agreement, counting missing output codes as failures.
Report marked versions separately. Stress absent truth by removing every track
with the reference code and retrying where a same-title, same-credit rival remains.
Do not add these trials to precision.

Require at least 100 accepted distinct codes, 30 hard negatives with no false
acceptance, and a two-sided 95% Wilson lower limit of at least 95% per proposed
source and version stratum. This conservative screen cannot certify dependent
catalogue rows or transfer to another provider. Require independent provenance,
full alternatives and a fresh representative sample for a production decision.

On the desktop count distinct recordings with complete singleton research
results and codes present in the unique MusicBrainz reference set. Check how
many also meet the metadata rule against that reference. Neither a code join
nor a Library metadata match establishes independent truth for that Library row.
Keep all identified recordings in the denominator and unresolved copies separate.

## Decision on 2026-12-13

Keep the lookup disabled. Run `node scripts/genre-pilot/measure-profile-reach.ts --codes`
on the private pilot machine. The codeAudit field uses the completed log cut
from [the reach study](profile-coverage.md) and the current read-only Library.
The protocol was committed at c3a03172e. No provider requests or profile writes.

### What the labels mean

In open-check, benchmark.jsonl carries recording IDs and codes directly.
The 7,885 keys.jsonl rows represent 7,484 search groups, not truth labels.
The 14,136 candidates.jsonl recordings link to those groups by id and to
7,756 codes.jsonl and 146,103 editions.jsonl rows by rid. The 22 recording IDs
shared with the benchmark agree on MBID. No candidate code lacked a recording.
An edition supplies album context only. A search group can have multiple
recordings and the first release need not be the actual release.

The reference code belongs to the MusicBrainz query recording independently
of the match decision. Its editorial source is unknown and may share upstream
data with Deezer. Uniqueness holds only within these extracts. The pooled
13,797 Deezer tracks use the first occurrence per ID from deezer-check then
more-sources. Both caches were used in earlier research. This measures
cross-catalogue code agreement on cached alternatives. It cannot establish
independent audio truth or reproduce a fresh ranked provider response.

| Query set          | Queries | Same title and credit | Correct / accepted | Wilson lower limit | False accepts / hard negatives |
| ------------------ | ------: | --------------------: | -----------------: | -----------------: | -----------------------------: |
| Benchmark          |   9,028 |                     6 |                5/5 |              56.6% |                            0/0 |
| Benchmark, marked  |     656 |                     1 |                1/1 |              20.7% |                            0/0 |
| Benchmark, plain   |   8,372 |                     5 |                4/4 |              51.0% |                            0/0 |
| Library candidates |   4,609 |                   347 |            133/204 |              58.4% |                         77/160 |
| Candidates, marked |     271 |                    31 |              10/12 |              55.2% |                           2/18 |
| Candidates, plain  |   4,338 |                   316 |            123/192 |              57.1% |                         75/142 |

Marked means Core version markers or an explicit edit in the title. Hard
negatives include naturally absent codes. All accepted tracks had labels.
The benchmark lacks support. Candidate precision was 65.2%, with 71 different
codes. A different code can describe the same audio. Shared artists and search
selection make intervals descriptive.

### Desktop support

The 679 references from #2155 and 1,895 pc-fix profiles are ReccoBeats
search summaries. The search filter already used title, overlapping artist
and duration within three seconds. The codes came from returned feature rows.
The summaries omit the full alternatives and their credits and versions.
They cannot replay this rule. No independently tagged query is available
([tag scan](profile-coverage.md)). Row IDs can also survive metadata changes.

Of 2,578 identified recordings, 611 had a complete singleton result, 408 of
those had a code in the unique reference set and 357 also matched that
code's recording metadata. This last comparison selects by returned code.
It measures consistency only. Two unresolved copies remain outside the
identified count. Independently scorable desktop matches and qualified
additions were both zero. Desktop coverage remains 0/2,578.

Next obtain a disjoint, authorized set of recordings with traceable independent
file codes and version labels. Hide them before recording full ReccoBeats
search pages on new queries, including same-title competing editions and
missing targets. Preserve candidate metadata and returned codes locally.
Apply the frozen screen per stratum before considering any desktop rollout.
Replaying the existing summaries cannot supply the missing evidence.
