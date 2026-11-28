# #1550's trace tools

What recorded and read `../1550-xiaomi-steps.txt` on the Xiaomi (`docs/agents/weak-phone.md`).

- `drive.sh`: one Perfetto trace while `wave://` links drive Wave, each step marked
  `1550 step <route>`. For example:
  `SERIAL=192.168.15.65:34345 bash drive.sh x1 /library / /playlists / /settings /settings/appearance /`.
- The Python scripts read a trace with the `perfetto` package's `TraceProcessor`
  (`python -m pip install perfetto`). It downloads `trace_processor_shell` the first time.
  Under Git Bash, set `MSYS_NO_PATHCONV=1` so that route arguments stay as written.
  - `table.py <trace>...`: per step, CPU per thread in the first 1.5 s and the longest UI-thread
    frame, split into its prop batch, layout, view creation and draw recording.
  - `ff.py <trace>...`: per step, the first mount and the first frame drawn after it.
  - `tl.py <trace> <route>...`: a 50 ms timeline of the named steps, with their frames.
  - `rt.py <trace>`: what the RenderThread spends per long frame on Home and Settings steps.

Windows start at Wave's `activityNewIntent`. A link pauses and resumes the activity, which a tap
doesn't, so compare link steps with link steps (see the doc's controls).
