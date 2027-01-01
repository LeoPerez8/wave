// Reads what adb and dumpsys print on the phone into the values the runner records
// (docs/performance/README.md). Each reader takes the command's whole output and is
// lenient: a field Android didn't print comes back null (or is left out), never invented.

/** gfxinfo's totals since its last reset (`dumpsys gfxinfo <package> reset`). */
export interface GfxSummary {
  readonly totalFrames: number | null;
  readonly jankyFrames: number | null;
  readonly p50Ms: number | null;
  readonly p90Ms: number | null;
  readonly p95Ms: number | null;
  readonly p99Ms: number | null;
  readonly missedVsync: number | null;
  readonly highInputLatency: number | null;
  readonly slowUiThread: number | null;
  readonly slowBitmapUploads: number | null;
  readonly slowIssueDrawCommands: number | null;
  readonly frameDeadlineMissed: number | null;
  /** CPU frame-time histogram: [bucket ms, frames]. */
  readonly histogram: readonly (readonly [number, number])[];
}

/** One frame gfxinfo kept (it keeps the last 120 per window). Times in ms, CLOCK_MONOTONIC. */
export interface GfxFrame {
  readonly window: string | null;
  /** Non-zero for frames Android flags as unusual (first draw, window change). */
  readonly flags: number;
  readonly inputEventId: number;
  readonly intendedVsyncMs: number;
  readonly completedMs: number;
  /** Android's surface frame identifier, including when DisplayPresentTime is zero. */
  readonly vsyncId?: string;
  /** Optional display timestamp. Never substitute GPU completion for presentation. */
  readonly presentation?: { readonly token: string; readonly atMs: number };
  /** When the frame was due; null before Android 12. */
  readonly deadlineMs: number | null;
  readonly intervalMs: number | null;
  /** Where the frame's time went; a part is null when Android left its timestamps empty. */
  readonly parts: FrameParts;
  /**
   * The frame's work on each thread, in ms (#2258): the UI thread from HandleInputStart to
   * SyncQueued (input, animation, layout, recording), the RenderThread from SyncStart to
   * FrameCompleted. Null when Android left a timestamp empty.
   */
  readonly work?: { readonly uiMs: number | null; readonly renderMs: number | null };
}

/**
 * A frame's parts, in ms, from gfxinfo's framestats timestamps (the same FrameInfo
 * that FrameMetrics reports). Glass shows up in them: recording its backdrop runs
 * in a pre-draw listener (`traversalMs`), its blur and refraction layers render
 * on the RenderThread (`issueMs`) and the GPU (`gpuMs`).
 */
export interface FrameParts {
  /** UI thread, PerformTraversalsStart to DrawStart: measure, layout and pre-draw listeners. */
  readonly traversalMs: number | null;
  /** UI thread, DrawStart to SyncQueued: recording the views' display lists. */
  readonly drawMs: number | null;
  /** RenderThread, SyncStart to IssueDrawCommandsStart: syncing the tree, preparing layers. */
  readonly syncMs: number | null;
  /** RenderThread, IssueDrawCommandsStart to SwapBuffers: drawing, offscreen layers included. */
  readonly issueMs: number | null;
  /** SwapBuffers to GpuCompleted: how long the GPU still worked after the RenderThread was done. */
  readonly gpuMs: number | null;
}

export const FRAME_PARTS = ["traversalMs", "drawMs", "syncMs", "issueMs", "gpuMs"] as const;

const number = (text: string, pattern: RegExp): number | null => {
  const match = pattern.exec(text);
  return match?.[1] === undefined ? null : Number(match[1]);
};

const NS_PER_MS = 1_000_000;

/** Accept only component and popup titles seen in framestats, including older saved runs. */
export const surfaceTitle = (window: string | null): string | null => {
  if (!window) return null;
  const title = window.replace(/\/android\.view\.ViewRootImpl@[\da-fA-F]+$/, "");
  const [pkg, component, extra] = title.split("/");
  if (extra !== undefined || !pkg || !component || !/^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+$/.test(pkg))
    return null;
  return /^(?:\.?[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*|PopupWindow:[\da-fA-F]+)$/.test(component)
    ? title
    : null;
};

// Android 15 repeats the ViewRoot title in a Window: line before the per-window
// statistics. Android 14 can put just the ViewRoot directly before PROFILEDATA.
export const profileWindow = (before: string): string | null => {
  let title: string | undefined;
  let root: string | undefined;
  const lines = before.trimEnd().split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (line.startsWith("Window:")) {
      if (title) return null;
      title = line.slice("Window:".length).trim();
      if (!surfaceTitle(title)) return null;
      continue;
    }
    const labelled = line.includes("(visibility=") || line.includes("/android.view.ViewRootImpl@");
    if (!labelled && !line.includes("/")) continue;
    const name = line.replace(/\s+\(visibility=\d+\)$/, "");
    if (!surfaceTitle(name)) {
      if (labelled) return null;
      continue;
    }
    if (root || (!labelled && index !== lines.length - 1)) return null;
    root = name;
  }
  if (title && root && surfaceTitle(root) !== title) return null;
  return title ?? root ?? null;
};

const parseFrames = (text: string): GfxFrame[] => {
  const frames: GfxFrame[] = [];
  const blocks = text.split("---PROFILEDATA---");
  // Only the text since the preceding closing delimiter belongs to this block.
  for (let i = 1; i < blocks.length; i += 2) {
    const window = profileWindow(blocks[i - 1] ?? "");
    const lines = (blocks[i] ?? "").split(/\r?\n/).filter((line) => line.trim() !== "");
    const header = (lines[0] ?? "").split(",");
    const column = (name: string): number => header.indexOf(name);
    const tokenColumn = column("FrameTimelineVsyncId");
    const presentColumn = column("DisplayPresentTime");
    const [flags, input, intended, completed, deadline, interval] = [
      "Flags",
      "InputEventId",
      "IntendedVsync",
      "FrameCompleted",
      "FrameDeadline",
      "FrameInterval",
    ].map(column);
    const handleInput = column("HandleInputStart");
    const [traversal, draw, queued, sync, issue, swap, gpu] = [
      "PerformTraversalsStart",
      "DrawStart",
      "SyncQueued",
      "SyncStart",
      "IssueDrawCommandsStart",
      "SwapBuffers",
      "GpuCompleted",
    ].map(column);
    if (intended === undefined || completed === undefined || intended < 0 || completed < 0)
      continue;
    for (const line of lines.slice(1)) {
      const cells = line.split(",").map(Number);
      const at = (index: number | undefined): number | null =>
        index === undefined || index < 0 || !Number.isFinite(cells[index])
          ? null
          : (cells[index] ?? null);
      const intendedNs = at(intended);
      const completedNs = at(completed);
      if (intendedNs === null || completedNs === null || completedNs === 0) continue;
      // A frame still on the GPU when dumpsys ran keeps the completion its FrameInfo slot held
      // from an earlier frame, seconds before this one began (#2258): it hasn't completed yet.
      const swapNs = at(swap);
      if (completedNs < Math.max(intendedNs, swapNs ?? 0)) continue;
      const token = at(tokenColumn);
      const display = at(presentColumn);
      const deadlineNs = at(deadline);
      const intervalNs = at(interval);
      /** [from] to [to] in ms; null when either timestamp is missing or they're out of order. */
      const span = (from: number | undefined, to: number | undefined): number | null => {
        const start = at(from);
        const end = at(to);
        if (start === null || end === null || start <= 0 || end <= 0 || end < start) return null;
        return Math.round((end - start) / 10_000) / 100;
      };
      frames.push({
        window,
        flags: at(flags) ?? 0,
        inputEventId: at(input) ?? 0,
        intendedVsyncMs: intendedNs / NS_PER_MS,
        completedMs: completedNs / NS_PER_MS,
        ...(token !== null && token > 0 && Number.isSafeInteger(token)
          ? { vsyncId: String(token) }
          : {}),
        ...(token !== null &&
        token > 0 &&
        Number.isSafeInteger(token) &&
        window !== null &&
        display !== null &&
        display >= completedNs &&
        Number.isSafeInteger(display)
          ? { presentation: { token: String(token), atMs: display / NS_PER_MS } }
          : {}),
        deadlineMs: deadlineNs === null || deadlineNs === 0 ? null : deadlineNs / NS_PER_MS,
        intervalMs: intervalNs === null || intervalNs === 0 ? null : intervalNs / NS_PER_MS,
        parts: {
          traversalMs: span(traversal, draw),
          drawMs: span(draw, queued),
          syncMs: span(sync, issue),
          issueMs: span(issue, swap),
          gpuMs: span(swap, gpu),
        },
        work: { uiMs: span(handleInput, queued), renderMs: span(sync, completed) },
      });
    }
  }
  return frames;
};

/** `dumpsys gfxinfo <package> framestats`: the totals and the frames it kept. */
export const parseGfxinfo = (text: string): { summary: GfxSummary; frames: GfxFrame[] } => {
  const histogram = /^HISTOGRAM:(.*)$/m.exec(text)?.[1] ?? "";
  return {
    summary: {
      totalFrames: number(text, /^Total frames rendered: (\d+)/m),
      jankyFrames: number(text, /^Janky frames: (\d+)/m),
      p50Ms: number(text, /^50th percentile: (\d+)ms/m),
      p90Ms: number(text, /^90th percentile: (\d+)ms/m),
      p95Ms: number(text, /^95th percentile: (\d+)ms/m),
      p99Ms: number(text, /^99th percentile: (\d+)ms/m),
      missedVsync: number(text, /^Number Missed Vsync: (\d+)/m),
      highInputLatency: number(text, /^Number High input latency: (\d+)/m),
      slowUiThread: number(text, /^Number Slow UI thread: (\d+)/m),
      slowBitmapUploads: number(text, /^Number Slow bitmap uploads: (\d+)/m),
      slowIssueDrawCommands: number(text, /^Number Slow issue draw commands: (\d+)/m),
      frameDeadlineMissed: number(text, /^Number Frame deadline missed: (\d+)/m),
      histogram: [...histogram.matchAll(/(\d+)ms=(\d+)/g)].map(
        (match) => [Number(match[1]), Number(match[2])] as const,
      ),
    },
    frames: parseFrames(text),
  };
};

/**
 * `dumpsys meminfo <package>`: memory in KB, and the counts of the process's
 * objects (its Objects section). Fields Android didn't print are left out.
 */
export interface Meminfo {
  readonly totalPssKb?: number;
  readonly totalRssKb?: number;
  readonly swapPssKb?: number;
  readonly javaHeapKb?: number;
  readonly nativeHeapKb?: number;
  readonly codeKb?: number;
  readonly stackKb?: number;
  readonly graphicsKb?: number;
  readonly privateOtherKb?: number;
  readonly systemKb?: number;
  /** Android views alive in the process: the mounted screens' native views, hidden ones too. */
  readonly views?: number;
  readonly viewRoots?: number;
  readonly activities?: number;
  readonly appContexts?: number;
  readonly localBinders?: number;
  readonly proxyBinders?: number;
  /** Binder death listeners the process holds: a count that grows with leaked registrations. */
  readonly deathRecipients?: number;
}

export const parseMeminfo = (text: string): Meminfo => {
  const summary = text.split(/^\s*App Summary\s*$/m)[1] ?? "";
  const fields: [keyof Meminfo, string, RegExp][] = [
    ["totalPssKb", text, /TOTAL PSS:\s+(\d+)/],
    ["totalRssKb", text, /TOTAL RSS:\s+(\d+)/],
    ["swapPssKb", text, /TOTAL SWAP PSS:\s+(\d+)/],
    ["javaHeapKb", summary, /^\s*Java Heap:\s+(\d+)/m],
    ["nativeHeapKb", summary, /^\s*Native Heap:\s+(\d+)/m],
    ["codeKb", summary, /^\s*Code:\s+(\d+)/m],
    ["stackKb", summary, /^\s*Stack:\s+(\d+)/m],
    ["graphicsKb", summary, /^\s*Graphics:\s+(\d+)/m],
    ["privateOtherKb", summary, /^\s*Private Other:\s+(\d+)/m],
    ["systemKb", summary, /^\s*System:\s+(\d+)/m],
    ["views", text, /\bViews:\s+(\d+)/],
    ["viewRoots", text, /\bViewRootImpl:\s+(\d+)/],
    ["activities", text, /\bActivities:\s+(\d+)/],
    ["appContexts", text, /\bAppContexts:\s+(\d+)/],
    ["localBinders", text, /\bLocal Binders:\s+(\d+)/],
    ["proxyBinders", text, /\bProxy Binders:\s+(\d+)/],
    ["deathRecipients", text, /\bDeath Recipients:\s+(\d+)/],
  ];
  const meminfo: Record<string, number> = {};
  for (const [key, source, pattern] of fields) {
    const value = number(source, pattern);
    if (value !== null) meminfo[key] = value;
  }
  return meminfo;
};

/** `am start -W`: how the launch went. */
export interface AmStart {
  readonly status: string | null;
  readonly launchState: string | null;
  readonly totalTimeMs: number | null;
  readonly waitTimeMs: number | null;
}

export const parseAmStart = (text: string): AmStart => ({
  status: /^Status: (\S+)/m.exec(text)?.[1] ?? null,
  launchState: /^LaunchState: (\S+)/m.exec(text)?.[1] ?? null,
  totalTimeMs: number(text, /^TotalTime: (\d+)/m),
  waitTimeMs: number(text, /^WaitTime: (\d+)/m),
});

/** Resolves the launcher activity, for `am start`. */
export const RESOLVE_LAUNCHER = (pkg: string): string =>
  `cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${pkg}`;

/**
 * The `am start` target from `RESOLVE_LAUNCHER`'s output: the launcher activity by component,
 * since on an emulator whose data has several launcher-icon aliases enabled `am start -p`
 * resolves none. The package when nothing resolves.
 */
export const launcherTarget = (resolved: string, pkg: string): string => {
  const component = resolved
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith(`${pkg}/`));
  return component === undefined ? `-p ${pkg}` : `-n ${component}`;
};

/** The installed APK, from `dumpsys package <package>`; null when it isn't installed. */
export const parsePackage = (
  text: string,
): {
  versionName: string | null;
  versionCode: number | null;
  lastUpdateTime: string | null;
} | null => {
  const versionCode = number(text, /versionCode=(\d+)/);
  if (versionCode === null) return null;
  return {
    versionName: /versionName=(\S+)/.exec(text)?.[1] ?? null,
    versionCode,
    lastUpdateTime: /lastUpdateTime=(.+)$/m.exec(text)?.[1]?.trim() ?? null,
  };
};

/** How ART compiled the APK (`speed-profile`, `verify`…), from `dumpsys package <package>`. */
export const parseCompilation = (
  text: string,
): { status: string; reason: string | null } | null => {
  const match = /\[status=([^\]]+)\](?:\s*\[reason=([^\]]+)\])?/.exec(text);
  return match?.[1] === undefined ? null : { status: match[1], reason: match[2] ?? null };
};

/** The display's refresh rate in Hz, from `dumpsys display`. */
export const parseRefreshRate = (text: string): number | null => {
  const rate =
    number(text, /mActiveSfDisplayMode=DisplayMode\{[^}]*refreshRate=([\d.]+)/) ??
    number(text, /mRefreshRate=([\d.]+)/) ??
    number(text, /DisplayInfo\{[^}]*renderFrameRate ([\d.]+)/);
  return rate === null ? null : Math.round(rate * 10) / 10;
};

/** `getprop`'s properties. */
export const parseGetprop = (text: string): Record<string, string> =>
  Object.fromEntries(
    [...text.matchAll(/^\[([^\]]+)\]: \[(.*)\]$/gm)].map((match) => [match[1], match[2] ?? ""]),
  );

/** The thermal status (0 none … 6 shutdown), from `dumpsys thermalservice`. */
export const parseThermalStatus = (text: string): number | null =>
  number(text, /^Thermal Status: (\d+)/m);

/** `wm size`: the screen's size in pixels, the override when one is set. */
export const parseWmSize = (text: string): { width: number; height: number } | null => {
  const match =
    /^Override size: (\d+)x(\d+)/m.exec(text) ?? /^Physical size: (\d+)x(\d+)/m.exec(text);
  return match === null ? null : { width: Number(match[1]), height: Number(match[2]) };
};

/** `wm density`: the density the screen is drawn at (dpi; 160 is one px per dp). */
export const parseDensity = (text: string): number | null =>
  number(text, /^Override density: (\d+)/m) ?? number(text, /^Physical density: (\d+)/m);

/** One of the app's threads: its name (`comm`) and its voluntary context switches so far. */
export interface ThreadSwitches {
  readonly name: string;
  readonly switches: number;
}

/**
 * Each of the app's threads by id, from `threadSwitchesCommand`'s lines
 * (`<tid> <voluntary_ctxt_switches> <comm>`). A voluntary switch is the thread
 * going to sleep, so the count's growth is how often it woke. Empty when the
 * app isn't running.
 */
export const parseThreadSwitches = (text: string): ReadonlyMap<string, ThreadSwitches> =>
  new Map(
    text.split("\n").flatMap((line): [string, ThreadSwitches][] => {
      const match = /^(\d+) (\d+) (.+)$/.exec(line.trim());
      return match === null
        ? []
        : [[match[1] ?? "", { name: match[3] ?? "", switches: Number(match[2]) }]];
    }),
  );

/** Prints each thread of [pkg]'s process as `parseThreadSwitches` reads it. */
export const threadSwitchesCommand = (pkg: string): string =>
  `p=$(pidof ${pkg}) && for t in /proc/$p/task/*; do echo "\${t##*/} $(awk '/^voluntary_ctxt_switches/ {print $2}' $t/status) $(cat $t/comm)"; done`;

/** The app's threads' CPU time so far, from `threadCpuCommand` (#2258). */
export interface ThreadCpu {
  /** The process id: its main (UI) thread has this id. */
  readonly pid: string;
  /** The device's uptime when read, in ms: the clock to take rates by. Null when not printed. */
  readonly uptimeMs: number | null;
  /** Each thread by id: its name (`comm`) and the time it ran on a CPU, in ns. */
  readonly threads: ReadonlyMap<string, { readonly name: string; readonly cpuNs: number }>;
}

/**
 * Prints the app's pid, the device's uptime (`up <s>`), then each thread as
 * `<tid> <ns on CPU> <comm>`: the first field of `/proc/<pid>/task/<tid>/schedstat`, the
 * scheduler's own count in ns, so a frame's few milliseconds of work show (utime and stime count
 * in 10 ms ticks). The loop reads with the shell's `read`, starting no process per thread: with a
 * `cut` and a `cat` each, Wave's 72 threads took 9.4 s to read on the fast emulator (#2258).
 */
export const threadCpuCommand = (pkg: string): string =>
  `p=$(pidof ${pkg}) && echo "pid $p" && read up rest < /proc/uptime && echo "up $up" && ` +
  `cd /proc/$p/task && for t in *; do read ns rest < $t/schedstat && read c < $t/comm && echo "$t $ns $c"; done`;

/** `threadCpuCommand`'s output; null when the app wasn't running or the kernel keeps no schedstat. */
export const parseThreadCpu = (text: string): ThreadCpu | null => {
  const pid = /^pid (\d+)\s*$/m.exec(text)?.[1];
  if (pid === undefined) return null;
  const up = /^up (\d+(?:\.\d+)?)\s*$/m.exec(text)?.[1];
  const threads = new Map<string, { name: string; cpuNs: number }>();
  for (const line of text.split("\n")) {
    const match = /^(\d+) (\d+) (.+)$/.exec(line.trim());
    if (match !== null)
      threads.set(match[1] ?? "", { name: match[3] ?? "", cpuNs: Number(match[2]) });
  }
  return threads.size === 0
    ? null
    : { pid, uptimeMs: up === undefined ? null : Math.round(Number(up) * 1000), threads };
};

/** What the runner taps, found in a `uiautomator dump`. */
export type Target =
  | { readonly desc: string }
  | { readonly descPrefix: string }
  | { readonly descSuffix: string }
  | { readonly text: string };

const decode = (value: string): string =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");

const attribute = (node: string, name: string): string | null => {
  const match = new RegExp(` ${name}="([^"]*)"`).exec(node);
  return match?.[1] === undefined ? null : decode(match[1]);
};

const matches = (node: string, target: Target): boolean => {
  if ("desc" in target) return attribute(node, "content-desc") === target.desc;
  if ("descPrefix" in target)
    return attribute(node, "content-desc")?.startsWith(target.descPrefix) ?? false;
  if ("descSuffix" in target)
    return attribute(node, "content-desc")?.endsWith(target.descSuffix) ?? false;
  return attribute(node, "text") === target.text;
};

/** The centre of the first node in [xml] (a `uiautomator dump`) that [target] names. */
export const findNode = (xml: string, target: Target): { x: number; y: number } | null => {
  for (const match of xml.matchAll(/<node\b[^>]*>/g)) {
    const node = match[0];
    if (!matches(node, target)) continue;
    const bounds = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(node);
    if (bounds === null) continue;
    const [left, top, right, bottom] = bounds.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
    ];
    if (right <= left || bottom <= top) continue;
    return { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) };
  }
  return null;
};
