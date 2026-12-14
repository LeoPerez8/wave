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

Both devices keep verified playback links separately in `sound_streams` (0082).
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

## Isolated desktop run on 2026-12-13

At 9668206c0, Node SQLite online backup took a consistent snapshot from a read-only
connection to the current desktop Library. Only the temporary copy went through
desktop `libraryLayer` and production migrations. SQLite quick_check passed on both
opens. The original had no feature cache, so earlier provider history is unknown.
The migrated, empty cache is the measurable baseline.

We ran `createSoundWorker.run()` with the copied online preference (enabled), no
explicit demand and a counting transport that would refuse any network call.
We stopped it, closed the database, reopened it and repeated. No app, audio,
provisional research matches or tag scan participated. The private copy was removed.
The #2152 reader and strict identity grouping returned the same cohort before
migration, before work and after each pass.

| Origin                 | Copies | Identified recordings | Eligible | Complete before / after | Still missing | Requests | Provider misses observed |
| ---------------------- | -----: | --------------------: | -------: | ----------------------: | ------------: | -------: | -----------------------: |
| File                   |  2,339 |                 2,334 |        0 |                   0 / 0 |         2,334 |        0 |                        0 |
| Saved stream           |    277 |                   277 |        0 |                   0 / 0 |           277 |        0 |                        0 |
| Distinct Library total |  2,616 |                 2,578 |        0 |                   0 / 0 |         2,578 |        0 |                        0 |

The rows overlap on 33 recordings. There were 2,301 file-only and 244 stream-only
recordings, 36 extra identified copies and two unresolved file copies in one group.
Counting both unresolved copies as additional gaps gives 0/2,580 complete before
and after (change 0 percentage points). This is a census of one snapshot. The
saved-stream category means pathless under #2152, with a video ID on only 47 rows.
All files had video IDs (2,336 distinct). A separate read-only check with the desktop
download journal reproduced all cohort counts. It identified 2,329 downloaded
files (2,325 recordings) and 10 imports (9 recordings). There were 2,292
download-only recordings, 33 with both a download and a saved stream, 9
import-only and 244 saved-stream-only. One unresolved group spans both file
origins. Since no recording qualified, all four groups had zero requests and
zero profile additions. The journal was used only for attribution.

Both origins had zero direct or inherited codes. There were no candidate rows,
verified stream links or cached DJ video answers. The full due set was empty
before and after both passes. Zero repeated requests and zero provider misses
were observed because nothing qualified. Provider availability, miss rate,
per-origin latency and HTTP latency are unmeasured. Elapsed worker time including
the initial yield was 4.26 ms cold and 16.17 ms reopened (one observation each,
excluding migration and measurement queries). These timings describe empty
passes only. No real cold hit or warm reuse was possible. Reaching the sound
target still needs a qualified source for recordings without codes.

## Paired worker fixtures

A local Node replay ran desktop `createSoundWorker` and mobile
`startDjLibraryMoodLookup` against separate migrated test databases per case.
Both used the desktop sound test's fixture builder, the real Client store functions
and simulated HTTP. Mobile used a foreground, connected host adapter with immediate
free turns, fixed demand and no separate legacy DJ search. This checks the Library
workers only. Native lifecycle delivery, phone data and actual playback remain untested.

Each fixture had 45 distinct tagged files, an exact untagged copy of the first,
a bare video file, two candidate sightings and a stream matching the first file.
The last 40 tagged paths and both videos were requested. Ordered request pages,
file and video feature maps and due counts agreed in all seven cases.

| Response or action during first request | Codes per request | Files / streams with DJ features | Due immediately / after six hours |
| --------------------------------------- | ----------------- | -------------------------------- | --------------------------------- |
| Complete answers                        | 40, 5             | 46 / 1                           | 0 / 0                             |
| Transport failure                       | 40                | 0 / 0                            | 5 / 45                            |
| Empty successful answers                | 40, 5             | 0 / 0                            | 0 / 0                             |
| Opt out                                 | 40                | 0 / 0                            | 45 / 45                           |
| Remove all tags in test data            | 40                | 0 / 0                            | 0 / 0                             |
| Stop worker                             | 40                | 0 / 0                            | 45 / 45                           |
| HTTP 429                                | 40                | 0 / 0                            | 45 / 45                           |

Due counts measure scheduler eligibility independent of provider cooldown. All older
work finished on success, the bare candidate stayed unknown and changing identity
discarded the late answers. The separate desktop restart test served a download
and stream from one cold request and issued zero further requests on restart.
