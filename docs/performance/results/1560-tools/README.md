# #1560's trace tools

What read `../1560-xiaomi-holds.txt` from the Xiaomi's long-press traces (`docs/agents/weak-phone.md`).
Both read a trace with the `perfetto` package's `TraceProcessor` (`python -m pip install perfetto`).
A long press is found by its `ACTION_DOWN` on Wave's main thread, and the delay is added to it (the
owner's setting, 110 ms in #1560's session). The menu's views are the first
`createViewUnsafe(RNSVGSvgViewAndroid)` after it, since the menu's icons are the only SVGs that mount then.

- `menu_frame.py <trace> [delay]`: per hold, when the frame that mounts the menu starts, when the
  RenderThread finishes the frame after it (the menu's first pixels), the JS and main CPU before it,
  and what the mounting frame spends (premount, mount, `Record View#draw` self time, text, sync, RT,
  glass layers).
- `before_menu.py <trace> [delay]`: CPU per thread before the menu, split at the first large mount
  before it (Library › Songs' list commit).
