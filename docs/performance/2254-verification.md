# Isolated Android verification (#2254)

## Lab — preparation, no verdict yet

The weak emulator is the lab. The checks below establish the inputs for paired runs. A clean
build or a successful simulated run supplies no evidence of a speedup. Keep Android presentation,
JS commit and route response in distinct columns. Keep tracing, fault injection, payload size
and ordinary timing in separate datasets.

### Arm manifest

Use a clean lane at the experimental revision. Run `node scripts/perf/isolation.ts tabs` to inspect
the plan. Append `timing <new-receipt.json> <executable> ...args` to run a synchronous build, for
example `node scripts/perf/isolation.ts tabs timing ../tabs.json bash scripts/perf/lab-x86.sh ../tabs.apk`
from Git Bash. Choose an
output directory outside the lane. The build command must use the inherited environment, reset
Metro's cache, and recreate the release bundle. Use the Windows Android build guide for x86_64.
Record the signed APK SHA-256 together with the receipt, which identifies the exact revision,
bundle variables and every changed source hash. The script restores the lane after the command
returns and reports a conflict instead of overwriting concurrent edits. Never run two builds or
edit the lane during these temporary substitutions.

To reuse a native APK while varying JS, use the same Git Bash command with
`scripts/perf/lab-repack.sh <native-receipt.json> <native.apk> <new.apk>` in place of
`scripts/perf/lab-x86.sh <native.apk>`. Supply the same APK path as the original build.
The runner checks for changes to application code, dependencies and native instrumentation
between revisions and rejects mixing a normal APK with a controlled download build. The script
rebuilds only Hermes, aligns and signs the APK, verifies its signature and prints both hashes.
Repack the control as well as the candidate to use the same packaging procedure.

The lab build temporarily traces ACTION_UP in the generated Activity. The trace gives the
MotionEvent down time, lift time and Activity dispatch entry. Only a single tap with an exact,
unique down-time match and dispatch before content can resolve a fallback lift. A rapid burst
requires all ten touches and a matching native and app lift timestamp for the last tap.
Swipes and ambiguous matches stay unresolved. This does not relax the separate requirements for an
actionable content timestamp, exact draw completion and matching presented surface token.

| Control       | Candidate     | Difference under test                                              |
| ------------- | ------------- | ------------------------------------------------------------------ |
| react         | tabs          | JS vs UI tab switch with the React Library column on both          |
| tabs          | library       | React vs native Library column                                     |
| tabs          | menus         | Song and Magic Queue targets that honor the menu switch            |
| library       | library-menus | Menu targets with the native Library column present                |
| tabs          | list          | Playlists list viewport and its own scroll retention               |
| list          | detail        | Detail viewport on eligible ordinary playlists                     |
| tabs          | shows         | Upcoming Shows shelf only                                          |
| tabs          | magic         | Magic Queue shelf only                                             |
| tabs          | home          | Both native shelves within React Home                              |
| old-threshold | tabs          | Visibility worklets with identical native code                     |
| old-related   | tabs          | Mount on show vs pre-mounted Related content                       |
| old-search    | tabs          | Previous search catalog, follower and scheduling vs indexed search |
| old-dates     | tabs          | Previous KV reads vs SQLite migration and batched reads            |

Every row compares two arms within the same experimental revision. The `react` arm contains
other new code. Separately run the actual baseline and the combined candidate to measure total
cost. The native layer is common within each row, so the worklet comparison cannot attribute
Kotlin accessibility changes. The Home and playlist viewports include their built-in menu plans.
A menu-switch comparison cannot establish a win on those paths. A release-date sort still takes
the React detail path. Use both local and eligible mixed playlists in the detail comparison.

Use `stall` for the 250 ms JS stall and `bytes` only for payload audits. Run
`node scripts/perf/viewportCosts.ts <run.jsonl> ...` on each dataset separately. Home measures
JSON encoding. The typed playlist stream measures delta creation and synchronous dispatch, with
an optional JSON size estimate. Ack latency includes scheduling back to JS. Report native
decode, diff and apply separately. Missing replies and superseded revisions remain visible.

### Query and cache audit

The #2248 keystroke looks up a prepared JS catalog on both arms. There is no SQL statement
to explain for this lookup. The postings and the catalog updates stay on JS, so the proposed
off-JS search requirement remains open. Measure indexing work during full scan, incremental
rescan and a tag edit, and verify removals and renamed songs against the reference results.
The [desktop catalog measurements](2248-indexed-search.md) cannot establish Android scan cost.

For #2249, the previous cold warm-up at `5df930132` enumerates the Expo KV directory for
more than 64 keys and loads each matching value, up to 32 per turn. SQLite on the host
reported these `EXPLAIN QUERY PLAN` steps for a directory enumeration, a representative
point read and the current 1,000-key read, respectively.

- `SCAN storage USING COVERING INDEX sqlite_autoindex_storage_1`
- `SEARCH storage USING INDEX sqlite_autoindex_storage_1 (key=?)`
- Twice, `SEARCH release_answers USING INDEX sqlite_autoindex_release_answers_1 (key=?)`

Reproduce with `node --input-type=module` from `packages/client`, passing this on stdin.
This uses the Expo SQLite Storage schema and statements and the app's current query builder
on an empty migrated sql.js database. A query plan gives no end-to-end latency evidence.

```js
import { sql } from "drizzle-orm";
import { openTestDatabase, traceQueries, closeTestDatabase } from "./src/db/testDatabase.ts";
import { selectReleaseAnswers } from "./src/db/releaseDates.ts";
const db = await openTestDatabase();
db.run(sql`CREATE TABLE storage (key TEXT PRIMARY KEY NOT NULL, value TEXT)`);
const keys = Array.from({ length: 1000 }, (_, i) => String(i));
const { queries } = traceQueries(db, () => {
  db.all(sql`SELECT key FROM storage`);
  db.all(sql`SELECT value FROM storage WHERE key = ${"releaseDates.answer.0"}`);
  selectReleaseAnswers(db, keys);
});
console.log(queries.map(({ plan }) => plan));
closeTestDatabase(db);
```

Core keys release answers by normalized title and artist. A change to either can select a
different key. Account and Library changes keep these device-local answers. The 2,000-entry
memo holds misses too. Puts replace the key, Clear removes the durable value and memoizes
the miss, and an in-flight read skips keys updated while it was pending. Measure legacy
migration separately from opening a playlist after migration.

For #2252, playlist cover keys include size and the artwork hash extracted from each path,
falling back to the path. For #2253, Home uses URI, artwork revision and edge size. Artist
photo revisions can change while the URI stays fixed and trigger Fresco eviction. Same-path
replacement without a revision is unproven. Check visible and recycled rows immediately after
Fix Song and tag edits. Home's native shelves cover Magic Queue and Upcoming Shows. The
vertical scroll and DJ remain React. Release-sorted detail also stays React, so a date-sort
run cannot prove the native playlist detail path.

### Workload proof

Use identical restored seed files on both sides. Pin Full glass and verify
`phoneEffects.effects` on every run. Record supported display modes and actual refresh rate.
Use `node scripts/perf/verifyLoad.ts <condition> <run.jsonl> ...` for input-bearing scenarios.
It rejects incomplete runs, missing observations, non-Full effects and different loads. The
samples are taken when JS handles the touch, typed input or navigation event. A JS stall can
delay that snapshot, so use the trace to establish work at the native input timestamp.

- `quiet` requires paused playback, no scan and zero active transfers or saves.
- `playback-with-scan` requires actual playback while scanning. Restore a stale database for
  every sample batch and use `--playing`. Change the launch settle delay or shorten the batch if
  the scan finished before the input. A scan completion log alone cannot prove overlap.
- `playback-with-download` requires playback while a download is transferring or saving. Use
  `--playing`, a fresh database and the dedicated `download` build mode on both arms. Build
  this native APK separately and use the same native binary for both JS arms. Never ship it.
  The fixture starts one synthetic song via the normal download action when startup settles.
  It supplies local metadata and a controlled stream origin. Range requests, the journal,
  progress, service and writes use Wave's normal code. This tests transfer load. Remote
  resolution, provider failures and external network performance remain outside the experiment.

Generate the audio once and record its hash. From the host, use a serial-specific reverse tunnel
and the loopback-only origin. Remove that tunnel when the load session ends.

```sh
ffmpeg -nostdin -v error -n -f lavfi -i "anoisesrc=color=pink:sample_rate=44100:amplitude=0.0005:seed=2254" -t 180 -c:a aac -b:a 128k -threads 1 lab.m4a
adb -s "$serial" reverse tcp:22254 tcp:22254
node scripts/perf/downloadFixture.ts lab.m4a
# Once the origin is stopped
adb -s "$serial" reverse --remove tcp:22254
```

The origin serves 4 KiB every 125 ms. Use the same bytes and fresh app state for each arm.
A failed job, a queued job and an idle journal do not count as active load.

### Scenario checks and experiment log

- `push-release-playlist` uses the `releasePlaylist.ts` copy of the reference seed, including
  the companion ExpoSQLiteStorage. Restore both before each independent migration comparison.
  The last of 1,000 custom rows should become first. Check that identity on screen. Measure
  `playlist.releaseAll` at the sorted React commit separately from the route and presentation.
  Reopening the same database measures a different, migrated condition.
- `queue-swipe` and `related-drag` check the accessibility tree after each gesture outside the
  measurement window. A missed second swipe on the simulated device exposed why coordinates
  from a previous success cannot serve as evidence. Verify which panel appeared on the device.
- `now-playing-skipped` waits for the unmeasured skip to flush, allowing the closed player
  to catch up. `now-playing-immediate` sends Next and Open together and measures the second
  tap. Require exactly two touches less than 400 ms apart and a completed queue sync between
  them, so a late opening or a skip that did not take effect cannot count as the immediate case.
- A simulated failed build restored the previous files. A mock old-search command exercised all
  six substitutions. The local origin passed length, resumed range and invalid range tests.
  Earlier lab JSONL lacks the per-input load samples and fails the workload check as expected.

Before any promotion decision, collect at least three randomized paired rounds, at least 100
attempts per action, on reference and 10,000-song fixtures. Core's `compareInteractions` also
requires at least 1,000 eligible attempts per arm for warm actions. The paired report records
both sample minima separately. It reports candidate minus control for each matched round.
A contract pass alone cannot decide whether a change beats variation. Report round medians and ranges and
nearest-rank percentiles. For slow actions separate input delay, processing and presentation
including layout, RenderThread, GPU and WindowManager work. Report unobserved phases explicitly.
Require the #2209 coverage, freeze, frame, memory and write-tax checks. Record visual and
functional QA separately. No slice has earned a KEEP decision from these preparation steps.

### QA evidence

After restoring the disposable English reference seed with `--qa-tabs`, launch on Home.
Run `node scripts/perf/qaTabs.ts <serial> <new-directory>`. It captures screenshots and
accessibility trees for five tab switches, a burst ending in Search, and the return to Home.
The selected-state checks do not establish spoken TalkBack behavior. Test that separately.

On Home with the default list layout, run
`node scripts/perf/qaMenus.ts <serial> <new-directory> "Breathing Again 10"`.
It exercises Back, outside cancellation and an action on Home, Library, Playlists and Songs.
Check the screenshots, accessibility trees and window dumps. Every open menu must leave only
the Activity's base window visible for Wave. The action opens the playlist picker, or selection
on Playlists, and Back returns to the original item. These scripts are QA only. Do not combine
their capture overhead with timing results.

### Build record

The controlled-origin x86_64 APK at `02000ced9` built successfully. Gradle recorded 21 min 7 s.
APK SHA-256 `785cea1e201d69fd891b85b81d69d65c770fcfeaafa7798a50f27bf993248a04`.
Generated M4A SHA-256 `b8782e4ce059e5af7929902ac38e4c96e896d2944c8bb5e31bf4585b75a41d76`.
The ordinary timing APK at `0722f09f1` built successfully. Gradle recorded 13 min 33 s.
APK SHA-256 `33a4059909a598b58c31a8a3eb7eb1c11bdbb94bae81a4a313ea263da2ec9d8c`.
Both APKs predate `fb8ad5113`, which changed native code and launch resources. Rebuild both
from the updated revision before collecting paired evidence.

### Presentation coverage check

The first quiet reference round on main (`reference-quiet/main/r1`) contained 56 settled
interaction marks and three superseded marks. Seventeen settled marks had fallback input
origins. In 21 settled marks the recorded draw preceded content readiness, including six of
eight Now Playing opens. These groups can overlap. An exact native lift can resolve the
input origin for a tap, but the earlier draw still cannot verify actionable presentation.
Keep these failures visible in coverage even when a later frame appears in Perfetto.

## Field — Pending

Collect post-release `ti` logs per physical device, version and workload. No emulator samples
belong in this section.
