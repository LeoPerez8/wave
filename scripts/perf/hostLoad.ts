// How busy the PC was while a measurement ran (#2258). A Gradle build, a gate in WSL or another
// emulator working takes CPU time and memory bandwidth from the emulator being measured and
// moves its numbers, so a round run beside one is flagged and left out of the A/B call.
import { execFileSync } from "node:child_process";

/** Each process's CPU seconds so far, by id, with its name. */
export type ProcessTimes = ReadonlyMap<number, { readonly name: string; readonly cpuS: number }>;

/** PowerShell's command printing `<id>,<name>,<CPU seconds>` for every process it may read. */
const SNAPSHOT =
  "Get-Process | ForEach-Object { if ($_.CPU -ne $null) { '{0},{1},{2}' -f $_.Id, $_.ProcessName, $_.CPU } }";

export const parseProcessTimes = (text: string): ProcessTimes =>
  new Map(
    text.split(/\r?\n/).flatMap((line): [number, { name: string; cpuS: number }][] => {
      const match = /^(\d+),([^,]+),([\d.]+)\s*$/.exec(line.trim());
      return match === null
        ? []
        : [[Number(match[1]), { name: match[2] ?? "", cpuS: Number(match[3]) }]];
    }),
  );

/** The PC's processes' CPU times now; empty off Windows. */
export const readProcessTimes = (): ProcessTimes => {
  if (process.platform !== "win32") return new Map();
  try {
    return parseProcessTimes(
      execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", SNAPSHOT], {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    return new Map();
  }
};

/** The process id of the emulator serving [port], or null. */
export const emulatorPid = (port: number): number | null => {
  if (process.platform !== "win32") return null;
  try {
    const pid = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `(Get-CimInstance Win32_Process -Filter "Name like 'qemu-system-%'" | ` +
          `Where-Object { $_.CommandLine -match '-port ${port}\\b' } | Select-Object -First 1).ProcessId`,
      ],
      { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return /^\d+$/.test(pid) ? Number(pid) : null;
  } catch {
    return null;
  }
};

/** The processes that belong to the measurement: the runner's own tools, never a competitor. */
const OURS = new Set(["adb", "Idle", "powershell", "conhost"]);

export interface HostLoad {
  /** The other processes' CPU time over the window, in cores kept busy on average. */
  readonly cores: number;
  /** The busiest of them, most first (five at most). */
  readonly top: readonly { readonly name: string; readonly cores: number }[];
}

/**
 * What the PC's other processes ran between [before] and [after], [seconds] apart: everything but
 * the measured emulator ([ignore], its qemu process and this runner) and the runner's tools.
 */
export const hostLoad = (
  before: ProcessTimes,
  after: ProcessTimes,
  seconds: number,
  ignore: readonly number[],
): HostLoad => {
  const byName = new Map<string, number>();
  for (const [pid, { name, cpuS }] of after) {
    if (ignore.includes(pid) || OURS.has(name)) continue;
    const ran = cpuS - (before.get(pid)?.cpuS ?? 0);
    if (ran > 0) byName.set(name, (byName.get(name) ?? 0) + ran);
  }
  const cores = (s: number) => Math.round((s / seconds) * 100) / 100;
  const total = [...byName.values()].reduce((sum, s) => sum + s, 0);
  return {
    cores: seconds > 0 ? cores(total) : 0,
    top: [...byName]
      .toSorted(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, s]) => ({ name, cores: seconds > 0 ? cores(s) : 0 })),
  };
};

/** Above this many cores of other work, a round counts as run on a busy PC. */
export const BUSY_CORES = 1.5;

export const formatLoad = (load: HostLoad): string =>
  `${load.cores} cores of other work` +
  (load.top.length === 0
    ? ""
    : ` (${load.top
        .filter((p) => p.cores >= 0.05)
        .map((p) => `${p.name} ${p.cores}`)
        .join(", ")})`);
