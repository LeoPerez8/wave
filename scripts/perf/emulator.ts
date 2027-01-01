// Boots a read-only emulator instance under a fixed profile (docs/agents/emulator-checks.md):
//   fast (default, #2258): host GPU, 4 cores, 6 GB, for A/B timing. Steady enough that the work
//     an interaction costs (`perf.ts ab`) moves with the build, not with the emulator.
//   weak (#1559): CPU and GPU held down to look like the weak reference phone (the Xiaomi
//     25118PC98G), for visual "does it jank or blank" checks only.
//   node scripts/perf/emulator.ts [--profile fast|weak] [--avd wave-marquee] [--port 5560]
//        [--cores <n>] [--host-cpus <n, at least 2>] [--gpu swiftshader_indirect|host|...]
//        [--memory <MB>] [--no-audio]
//
// The guest gets --cores virtual CPUs, and the whole emulator runs on --host-cpus of the PC's
// logical CPUs, one per physical core, through Windows' process affinity: the weak profile from
// the second core up, the fast one from the last core down, so the two don't share a core. Once
// booted, animations are set to scale 1 and the screen stays on. Every result from it is an
// emulator result: label it so, with the profile's line this prints.
//
// The guest keeps its audio device, so a run can keep a song playing; once booted, this mutes the
// instance's qemu process in the Windows mixer (mute-emulators.ps1) so the PC plays nothing. It
// exits 1 when the mute didn't take. --no-audio boots without an audio device and mutes nothing,
// for runs that play no song (`perf.ts ab`).
import { queue } from "./emulatorQueue.ts";
import { execFileSync, spawn } from "node:child_process";
import { cpus } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

export interface EmulatorProfile {
  readonly name: "fast" | "weak";
  /** Virtual CPUs the guest sees (`-cores`). */
  readonly cores: number;
  /** The PC's logical CPUs the emulator process may run on. */
  readonly hostCpus: number;
  /** `-gpu`: `swiftshader_indirect` draws on the CPU, held down with it. */
  readonly gpu: string;
  readonly memoryMb: number;
}

/**
 * The weak profile, calibrated on 0.98.1 against the Xiaomi (28 November 2026,
 * docs/performance/1559-weak-emulator-profile.md). Of the settings tried, this one alone was
 * measured on every step and shows both of the Xiaomi's 0.98.1 regressions; it draws slower
 * than the phone and its Home-return gap is narrower. 3 host CPUs hid the gap, `host` GPU froze
 * mid-run, and 1 host CPU stopped the emulator's System UI.
 */
export const WEAK_PROFILE: EmulatorProfile = {
  name: "weak",
  cores: 2,
  hostCpus: 2,
  gpu: "swiftshader_indirect",
  memoryMb: 4096,
};

/**
 * The A/B timing profile (#2258): the PC's GPU and four of its cores, so the emulator stays far
 * from its limits and an interaction's work, not the emulator's struggle, sets the numbers.
 */
export const FAST_PROFILE: EmulatorProfile = {
  name: "fast",
  cores: 4,
  hostCpus: 4,
  gpu: "host",
  memoryMb: 6144,
};

const PROFILES = { fast: FAST_PROFILE, weak: WEAK_PROFILE } as const;

const MIN_HOST_CPUS = 2;

const GPU_MODES = ["swiftshader_indirect", "host", "angle_indirect", "guest", "auto"] as const;

/** How often, and how many times, to look for the instance's audio session to mute. */
const MUTE_TRIES = 30;
const MUTE_INTERVAL_MS = 4_000;

/** PowerShell's arguments that run the mixer mute [script] hidden. */
export const muteCommand = (script: string): string[] => [
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy",
  "Bypass",
  "-WindowStyle",
  "Hidden",
  "-File",
  script,
];

/** One run of the mixer mute: the lines it printed, or why it failed. */
type MuteRun = { readonly output: string } | { readonly error: string };

type MuteStep =
  | { readonly kind: "muted"; readonly log: string }
  | { readonly kind: "retry" }
  | { readonly kind: "gave up"; readonly log: string };

/**
 * What follows try [attempt] of [tries] to mute qemu [pid]: done once the script names that
 * process among the sessions it muted. Until qemu opens its audio session there is none to mute,
 * and the script may mute another instance's, so it tries again until the last try.
 */
export const muteStep = (pid: number, attempt: number, tries: number, run: MuteRun): MuteStep => {
  if ("output" in run && new RegExp(`^muted: .*\\(${pid}\\)\\s*$`, "m").test(run.output))
    return { kind: "muted", log: `qemu ${pid} muted in the Windows mixer; the guest keeps audio` };
  if (attempt < tries) return { kind: "retry" };
  const last = "output" in run ? run.output.trim() || "no output" : `failed: ${run.error}`;
  return {
    kind: "gave up",
    log: `qemu ${pid} is not muted after ${tries} tries (last: ${last}); it may play sound`,
  };
};

/** The emulator's arguments for [avd] on [port] under [profile], with an audio device unless not [audio]. */
export const emulatorArgs = (
  avd: string,
  port: number,
  profile: EmulatorProfile,
  { audio = true }: { readonly audio?: boolean } = {},
): string[] => [
  "-avd",
  avd,
  "-read-only",
  "-no-window",
  "-no-snapshot",
  "-no-boot-anim",
  "-port",
  String(port),
  "-cores",
  String(profile.cores),
  "-memory",
  String(profile.memoryMb),
  "-gpu",
  profile.gpu,
  ...(audio ? [] : ["-no-audio"]),
];

/**
 * The PowerShell command that starts [file] with [args] in a hidden console. The emulator starts
 * qemu as a console program; started detached from Node, emulator.exe has no console, so qemu got
 * a new one and Windows Terminal showed it. Started hidden, emulator.exe owns a hidden console
 * that qemu shares, and Start-Process leaves it running after this script exits.
 */
export const hiddenStartCommand = (file: string, args: readonly string[]): string => {
  const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
  return (
    `Start-Process -WindowStyle Hidden -FilePath ${quote(file)} ` +
    `-ArgumentList ${args.map(quote).join(",")}`
  );
};

/**
 * The affinity mask for [count] of [logical] CPUs: one logical CPU per physical core (the
 * even ones, with two threads a core), leaving the first core to the PC. [from] "low" takes the
 * second core up (the weak profile), "high" the last core down (the fast one).
 */
export const affinityMask = (
  count: number,
  logical: number,
  from: "low" | "high" = "low",
): number => {
  if (!Number.isInteger(count) || count < 1) throw new Error("The emulator needs at least one CPU");
  const spare = Math.min(Math.floor(logical / 2) - 1, 15);
  if (count > spare) throw new Error(`${count} CPUs: the PC can spare ${spare} cores`);
  const first = from === "low" ? 1 : spare - count + 1;
  let mask = 0;
  for (let k = first; k < first + count; k += 1) mask += 2 ** (2 * k);
  return mask;
};

const positive = (text: string | undefined, fallback: number, what: string): number => {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`Not a ${what}: ${text}`);
  return value;
};

/** The named profile (fast by default), with the values the options give. */
export const parseProfile = (options: {
  readonly profile?: string;
  readonly cores?: string;
  readonly "host-cpus"?: string;
  readonly gpu?: string;
  readonly memory?: string;
}): EmulatorProfile => {
  const name = options.profile ?? "fast";
  if (name !== "fast" && name !== "weak") throw new Error(`Not a profile: ${name} (fast, weak)`);
  const base = PROFILES[name];
  const gpu = options.gpu ?? base.gpu;
  if (!(GPU_MODES as readonly string[]).includes(gpu))
    throw new Error(`Not an emulator GPU mode: ${gpu} (${GPU_MODES.join(", ")})`);
  const hostCpus = positive(options["host-cpus"], base.hostCpus, "CPU count");
  // On one host CPU the emulator's System UI stops responding (#1559's calibration).
  if (hostCpus < MIN_HOST_CPUS)
    throw new Error(`The emulator needs at least ${MIN_HOST_CPUS} host CPUs, not ${hostCpus}`);
  return {
    name,
    cores: positive(options.cores, base.cores, "core count"),
    hostCpus,
    gpu,
    memoryMb: positive(options.memory, base.memoryMb, "memory size"),
  };
};

/** What a results doc names the profile by. */
export const describeProfile = (avd: string, profile: EmulatorProfile): string =>
  `${avd}, ${profile.name} profile: ${profile.cores} cores on ${profile.hostCpus} host CPUs, ` +
  `GPU ${profile.gpu}, ${profile.memoryMb} MB`;

const main = async (): Promise<void> => {
  const { values } = parseArgs({
    options: {
      profile: { type: "string", default: "fast" },
      avd: { type: "string", default: "wave-marquee" },
      port: { type: "string", default: "5560" },
      cores: { type: "string" },
      "host-cpus": { type: "string" },
      gpu: { type: "string" },
      memory: { type: "string" },
      "no-audio": { type: "boolean", default: false },
    },
  });
  const profile = parseProfile(values);
  const port = positive(values.port, 5560, "port");
  const mask = affinityMask(
    profile.hostCpus,
    cpus().length,
    profile.name === "fast" ? "high" : "low",
  );
  const sdk =
    process.env.ANDROID_HOME ??
    process.env.ANDROID_SDK_ROOT ??
    join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
  const emulator = join(sdk, "emulator", "emulator");
  const serial = `emulator-${port}`;
  const powershell = (command: string): string =>
    execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", command], {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
  const audio = !values["no-audio"];
  if (values.avd !== "wave-marquee" || queue("renew") !== "scratch")
    throw new Error("Reserve wave-marquee with emulatorQueue.ts scratch first");
  if (powershell("(Get-Process -Name 'qemu-system-*' -ErrorAction SilentlyContinue).Id; exit 0"))
    throw new Error("An emulator is already running. Wait for shutdown before booting");
  powershell(hiddenStartCommand(emulator, emulatorArgs(values.avd, port, profile, { audio })));
  console.log(`Booting ${describeProfile(values.avd, profile)} as ${serial}`);
  const adb = (...args: string[]): string => {
    try {
      return execFileSync("adb", ["-s", serial, ...args], {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return "";
    }
  };
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  // The qemu process the emulator starts for this port: hold it to the profile's CPUs.
  let pinned: number | null = null;
  for (let tries = 0; tries < 120 && pinned === null; tries += 1) {
    await sleep(1_000);
    const pid = powershell(
      `(Get-CimInstance Win32_Process -Filter "Name like 'qemu-system-%'" | ` +
        `Where-Object { $_.CommandLine -match '-port ${port}\\b' } | Select-Object -First 1).ProcessId`,
    );
    if (/^\d+$/.test(pid)) {
      powershell(`(Get-Process -Id ${pid}).ProcessorAffinity = ${mask}`);
      console.log(`Pinned qemu ${pid} to CPUs mask 0x${mask.toString(16)}`);
      pinned = Number(pid);
    }
  }
  if (pinned === null) throw new Error(`No emulator process for port ${port} after 2 minutes`);

  queue("boot", undefined, undefined, Date.now(), serial + "/" + pinned);
  let booted = false;
  for (let tries = 0; tries < 300 && !booted; tries += 1) {
    booted = adb("shell", "getprop", "sys.boot_completed") === "1";
    if (!booted) await sleep(2_000);
  }
  if (!booted) throw new Error(`${serial} didn't finish booting in 10 minutes`);

  // A known animation scale and a screen that stays on: the same frames every run.
  for (const scale of [
    "window_animation_scale",
    "transition_animation_scale",
    "animator_duration_scale",
  ])
    adb("shell", "settings", "put", "global", scale, "1");
  adb("shell", "svc", "power", "stayon", "true");

  const script = fileURLToPath(new URL("mute-emulators.ps1", import.meta.url));
  for (let attempt = 1; audio; attempt += 1) {
    const step = muteStep(pinned, attempt, MUTE_TRIES, await runMute(script));
    if (step.kind === "retry") {
      await sleep(MUTE_INTERVAL_MS);
      continue;
    }
    if (step.kind === "muted") console.log(step.log);
    else {
      console.error(`${step.log}. Shut it down before it plays: adb -s ${serial} emu kill`);
      process.exitCode = 1;
    }
    break;
  }
  console.log(`${serial} booted. Label results: ${describeProfile(values.avd, profile)}`);
};

/** Runs the mixer mute [script] in a hidden PowerShell. */
const runMute = (script: string): Promise<MuteRun> =>
  new Promise((resolve) => {
    const child = spawn("powershell", muteCommand(script), {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (errors += chunk.toString()));
    child.on("error", (error) => resolve({ error: error.message }));
    child.on("close", (code) =>
      resolve(code === 0 ? { output } : { error: errors.trim() || `exit code ${code}` }),
    );
  });

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1])
  await main();
