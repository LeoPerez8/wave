# Desktop sound profiles (#2159)

The desktop host starts one worker per open Library and stops it before closing the
database. Fix Song and Fix Songs request file paths before filtering for missing tags.
The tag summary counts only tag work. A stream, Magic Queue seed and incoming radio
page can request profiles without waiting for them. Playback and Fix Songs never
insert, refresh or prune recommendation candidates. The worker refreshes the in-memory feature
snapshot for capture or the disabled ordering experiment. Published queues stay intact.

Desktop uses the [same identity and evidence rules as mobile](mobile-sound-profiles.md).
Only trusted ISRCs go to ReccoBeats. Untagged copies need compatible cached video
evidence or an unambiguous tagged copy. A standalone video ID cannot qualify a search.
The [recording audit](recording-match-audit.md) does not qualify general title searches.
The legacy mobile DJ search is not extended to new desktop candidates.

Both devices keep verified playback links separately in `sound_streams` (0081).
An exact video, title, artist credit and positive duration with one distinct file
ISRC can establish the link. A stream can then reuse or retry that recording after
the download leaves the Library. A changed edition invalidates the link. A real
catalog entry uses the catalog's own copy checks. A never-linked stream without
trusted evidence remains unknown. No new provider search by metadata is enabled.

Requests are at least 400 ms apart. A rejected batch is divided by distinct code until
the bad query is isolated. Its failure gets the shared retry policy. A 429 or 503
stops even a split page, leaves the entire page due and saves the provider deadline
in desktop settings. A successful part of an interrupted page can be requested again. The next
wake after that deadline can retry. Scans, playing streams, explicit demand and a
ten-minute timer wake the worker. Offline, disabled and interrupted work cannot publish
late answers. No profiles or retry deadlines sync.

## Evidence on 2026-12-13

The read-only pre-run desktop snapshot contained 2,339 files and 245 tracks without
files. All files had video IDs, with 2,336 distinct values. Fifteen distinct nonempty
video IDs occurred among tracks without files. Video counts cannot identify duplicate
recordings. Without the download journal, imports and downloads cannot be separated.
The snapshot had no ISRC column or sound feature tables. Its companion provisional
research log contained 685 distinct row IDs in 685 rows. Of these, 333 reported three
reference fields and one ISRC. Those unaudited results were neither imported nor
counted as coverage. The log omits prior cached lookups and request timings.

In the isolated desktop tests, one cold HTTP fixture served the stream and download.
Restarting the worker required zero more requests. A two-page run requested 45
distinct codes once each. The first 40 succeeded and the final five became due again
after six hours following a simulated outage. The shared Client tests exercise the
same scheduler, evidence writes and reads used by mobile. No live provider or player
was run. Real coverage changes, recording duplicates, remaining gaps by origin,
request counts, latency and device-to-device replay remain unmeasured. A paired
before/after cohort with a download journal and aggregate request timings is needed.
