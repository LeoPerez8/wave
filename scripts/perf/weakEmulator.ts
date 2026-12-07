// Boots the weak-phone emulator profile (#1559, docs/agents/emulator-checks.md): a read-only
// instance of an AVD whose CPU and GPU are held down, meant to make tab switches, pushes and
// long-presses cost about what they cost on the weak reference phone (the Xiaomi 25118PC98G).
//   node scripts/perf/weakEmulator.ts [--avd wave-marquee] [--port 5560] [--cores <n>]
//        [--host-cpus <n, at least 2>] [--gpu swiftshader_indirect|host|...] [--memory <MB>]
//
// The guest gets --cores virtual CPUs, and the whole emulator (its virtual CPUs and the
// SwiftShader threads that draw for the guest) runs on --host-cpus of the PC's logical CPUs,
// one per physical core, through Windows' process affinity. Every result from it is an
// emulator result: label it so, with the profile's line this prints.
//
// The guest keeps its audio device, so a run can keep a song playing; once booted, this mutes the
// instance's qemu process in the Windows mixer (mute-emulators.ps1) so the PC plays nothing. It
// exits 1 when the mute didn't take.
import { execFileSync, spawn } from "node:child_process";
import { cpus } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

export interface EmulatorProfile {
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
  cores: 2,
  hostCpus: 2,
  gpu: "swiftshader_indirect",
  memoryMb: 4096,
};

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

/** The emulator's arguments for [avd] on [port] under [profile]. */
export const emulatorArgs = (avd: string, port: number, profile: EmulatorProfile): string[] => [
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
 * even ones, with two threads a core), leaving the first core to the PC.
 */
export const affinityMask = (count: number, logical: number): number => {
  if (!Number.isInteger(count) || count < 1) throw new Error("The emulator needs at least one CPU");
  const spare = Math.floor(logical / 2) - 1;
  if (count > Math.min(spare, 7))
    throw new Error(`${count} CPUs: the PC can spare ${Math.min(spare, 7)} cores`);
  let mask = 0;
  for (let k = 1; k <= count; k += 1) mask |= 1 << (2 * k);
  return mask;
};

const positive = (text: string | undefined, fallback: number, what: string): number => {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`Not a ${what}: ${text}`);
  return value;
};

/** [WEAK_PROFILE], with the values the options give. */
export const parseProfile = (options: {
  readonly cores?: string;
  readonly "host-cpus"?: string;
  readonly gpu?: string;
  readonly memory?: string;
}): EmulatorProfile => {
  const gpu = options.gpu ?? WEAK_PROFILE.gpu;
  if (!(GPU_MODES as readonly string[]).includes(gpu))
    throw new Error(`Not an emulator GPU mode: ${gpu} (${GPU_MODES.join(", ")})`);
  const hostCpus = positive(options["host-cpus"], WEAK_PROFILE.hostCpus, "CPU count");
  // On one host CPU the emulator's System UI stops responding (#1559's calibration).
  if (hostCpus < MIN_HOST_CPUS)
    throw new Error(`The emulator needs at least ${MIN_HOST_CPUS} host CPUs, not ${hostCpus}`);
  return {
    cores: positive(options.cores, WEAK_PROFILE.cores, "core count"),
    hostCpus,
    gpu,
    memoryMb: positive(options.memory, WEAK_PROFILE.memoryMb, "memory size"),
  };
};

/** What a results doc names the profile by. */
export const describeProfile = (avd: string, profile: EmulatorProfile): string =>
  `${avd}, weak profile: ${profile.cores} cores on ${profile.hostCpus} host CPUs, ` +
  `GPU ${profile.gpu}, ${profile.memoryMb} MB`;

const main = async (): Promise<void> => {
  const { values } = parseArgs({
    options: {
      avd: { type: "string", default: "wave-marquee" },
      port: { type: "string", default: "5560" },
      cores: { type: "string" },
      "host-cpus": { type: "string" },
      gpu: { type: "string" },
      memory: { type: "string" },
    },
  });
  const profile = parseProfile(values);
  const port = positive(values.port, 5560, "port");
  const mask = affinityMask(profile.hostCpus, cpus().length);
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
  powershell(hiddenStartCommand(emulator, emulatorArgs(values.avd, port, profile)));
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

  let booted = false;
  for (let tries = 0; tries < 300 && !booted; tries += 1) {
    booted = adb("shell", "getprop", "sys.boot_completed") === "1";
    if (!booted) await sleep(2_000);
  }
  if (!booted) throw new Error(`${serial} didn't finish booting in 10 minutes`);

  const script = fileURLToPath(new URL("mute-emulators.ps1", import.meta.url));
  for (let attempt = 1; ; attempt += 1) {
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
