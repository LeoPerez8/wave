# Measuring on the weak reference phone (#1550)

The weak reference phone is the Xiaomi 25118PC98G (`kunzite`, Android 15, "Phone effects:
simple"). It runs the `ti` release from CI and holds its user's real Library, plays, playlists and
settings. Every measurement on it is read-only. Label every number from it as a Xiaomi result,
with the Wave version it ran (`dumpsys package dev.leoperez.wave | grep versionName`).

## Measure here before a PR merges

A change made for speed, or one that touches how screens mount, freeze or render (tabs, stacks,
Home, lists), is measured on this phone with the perf runner before its PR merges. 0.98's
regression came from changes measured only on the S24+ and the emulator: #1535 made the S24+'s
tab switches faster and the Xiaomi's about twice as slow, and the first measurement on the Xiaomi
was the owner's own log, after the `ti` release had reached the phone.

The phone runs only the `ti` release, so a branch can't be installed on it. Measure the current
release here as the baseline, and the branch on the weak emulator profile beside the same release
(`docs/agents/emulator-checks.md` › The weak-phone profile), and once the PR's release reaches the
phone, measure it here again. When the phone can't be reached, use the weak emulator profile
alone and mark the Xiaomi criterion unverified. The PR body gives the numbers, each labelled
Xiaomi or emulator, next to the S24+'s or the emulator's.

## What never happens on it

- No install, uninstall or reinstall. A local build is signed with the debug key, and replacing
  the release with it means an uninstall, which deletes Wave's data. So the phone runs only the
  `ti` release it already has, and no perf build.
- No `pm clear`, no seed (`scripts/perf/seed.ts` refuses anything but an emulator), no file
  pushed into Wave's data, and no `run-as` (a release build isn't debuggable).
- No settings change: no `settings put`, no `cmd package compile`, no animation scales. Developer
  options are the owner's to change.
- No `am force-stop` and no `logcat -c`. Wave keeps its process, its queue and what it's playing.
- Nothing that writes what Wave holds: no play, skip, queue change, favourite, import or search.

What it may do: `perfetto` (the trace goes to `/data/misc/perfetto-traces/`, is pulled and
deleted), `dumpsys gfxinfo`/`meminfo`/`activity`, `logcat -d`, `uiautomator dump` (a file on
`/sdcard`, outside Wave's data), and screen input through `adb shell input`. Leave Wave on the
screen it was on.

## Connecting over wireless ADB

The PC and the phone are on the same Wi-Fi. Pairing is done once per PC, and only the owner can
do it:

1. On the phone: Settings › Additional settings › Developer options › Wireless debugging, on.
   "Pair device with pairing code" shows an `ip:port` and a six-digit code.
2. The owner gives the code through a secret request, never in chat. On the PC:
   `adb pair <ip:pairing-port> <code>`.
3. `adb connect <ip:connect-port>`, the port on the Wireless debugging screen (not the pairing
   one). `adb devices -l` lists it as `model:25118PC98G`.

The Xiaomi's Wireless debugging turns itself off after a while. During #1550's session it went
off a few minutes after the first trace started, with no command from the PC that could turn it
off, and it stayed off until the owner turned it on again. Each time it comes back, the connect
port is different, and sometimes it needs a fresh pairing (a new code from the owner). To
reconnect, read the new port off the phone's Wireless debugging screen, or run
`adb mdns services` (it lists `_adb-tls-connect._tcp` with the port while Wireless debugging is
on, when the PC's network passes mDNS), then `adb connect <ip:port>`.

When `adb mdns services` finds nothing, scan the phone's ports 30000 to 49999 for an open one and
run `adb connect` on it. That worked on 29 November: a TCP connect scan found two open ports, and
`adb connect` took one of them. Disconnect any earlier entry for the phone that `adb devices`
shows as `offline`. A short Python scan:

```sh
python -c "
import socket, concurrent.futures as f
ip = '<phone-ip>'
def is_open(p):
    s = socket.socket(); s.settimeout(0.3)
    try: return p if s.connect_ex((ip, p)) == 0 else None
    finally: s.close()
with f.ThreadPoolExecutor(400) as x:
    print([p for p in x.map(is_open, range(30000, 50000)) if p])
"
```

If the phone answers ping
but no ADB port is open, Wireless debugging is off, and only someone holding the phone can turn
it on again. A trace that was recording when the connection dropped stays in
`/data/misc/perfetto-traces/`, and it can be hundreds of MB: delete it once the phone is back.

Always pass `-s <ip:port>`: other agents' emulators are attached too.

### Touches

Since 29 November the owner has MIUI's Developer options › **USB debugging (Security settings)**
on, so `adb shell input` works and the runner can tap. That toggle is the owner's: if it is ever
off again, `adb shell input tap` fails with `SecurityException: ... INJECT_EVENTS permission`
and the runner stops with that message (`scripts/perf/adb.ts`). Then ask the owner, and drive
navigations with `wave://` links ("Steps without touches", below) meanwhile.

Taps don't lift the read-only rules above: tap only what navigates or opens a menu and changes
nothing Wave holds, and leave Wave on the screen it was on. The owner uses the phone, so check
that Wave is in front (`topResumedActivity`) before driving it.

## Running the perf runner on it

The runner's read-only mode (`docs/performance/README.md`, `--read-only`) plays the scenarios that
change nothing, on the phone's Portuguese UI:

```sh
node scripts/perf/perf.ts run --read-only --locale pt-BR --serial <ip:port> --perfetto \
  --scenario tab-switch,push-settings,push-appearance,hold-song --song "<a song on Library › Songs>" \
  --label xiaomi-<ticket> --meta phone=xiaomi-25118PC98G
```

The release isn't a perf build, so a run gives gfxinfo frames, frame parts, memory and one
Perfetto trace per scenario, but no latency from the touch. Take those from the trace: the
`deliverInputEvent` slice on Wave's `main` thread is the touch.

The owner may be using the phone during a run. Before each step the runner brings Wave back if
another app is in front. It throws away a step that another app came in front of and plays it
again. A touch of the owner's inside Wave can't be told apart from the runner's, so check each
trace for an extra `deliverInputEvent`, and drop the trace if there is one.

## Steps without touches: `wave://` links

A VIEW intent with one of Wave's own routes navigates as a tap on its tab or row would, and needs
no injected input, and Wave's router handles it like any other `wave://` link
(`library/openedLinks.ts`):

```sh
adb -s <ip:port> shell "am start -a android.intent.action.VIEW -d 'wave:///library' dev.leoperez.wave"
```

The routes are `/` (Home), `/library`, `/playlists`, `/settings` and `/settings/appearance`, and
the rest of the app's file routes. `docs/performance/results/1550-tools/drive.sh` records a trace
while it sends a list of them, and marks each step in the trace.

A link isn't a tap. Delivering it pauses and resumes the activity, and on Home that alone kept
JS busy for about 620 ms (#1550's control steps). The UI-thread and RenderThread work after the
mount is the step's own. JS times and time-to-mount aren't, so compare link steps only with link
steps, and take touch latencies from WaveTiming lines or a runner with touches. A long press
can't be sent this way.

Under Git Bash, set `MSYS_NO_PATHCONV=1`, or it rewrites `/settings` and `/data/...` into Windows
paths. During #1550 an `adb shell rm -f /data/misc/...` silently did nothing because of this.

## A trace without the runner

For a step no scenario covers, or when touches are refused again, record by hand:

```sh
adb -s <ip:port> shell perfetto --txt -c - -o /data/misc/perfetto-traces/<name>.pftrace \
  --background < scripts/perf/perfetto.pbtx      # prints the pid
# ... the steps (adb shell input, or the owner's hands) ...
adb -s <ip:port> shell 'kill -TERM <pid>; while kill -0 <pid> 2>/dev/null; do sleep 0.2; done'
adb -s <ip:port> pull /data/misc/perfetto-traces/<name>.pftrace perf-results/traces/
adb -s <ip:port> shell rm -f /data/misc/perfetto-traces/<name>.pftrace
```

Before each step, check that Wave is in front, and bring it back if it isn't:

```sh
adb -s <ip:port> shell "dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity'"
adb -s <ip:port> shell monkey -p dev.leoperez.wave 1
```

Android 15 prints only `topResumedActivity`.

Read the trace in https://ui.perfetto.dev or with the `perfetto` Python package's
`TraceProcessor`. Use the threads of `dev.leoperez.wave`: `main` (the UI thread), `RenderThread`,
and `mqt_v_js` (JavaScript, `mqt_js` on some builds).
