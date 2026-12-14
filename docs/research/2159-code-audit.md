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
