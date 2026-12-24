// The rounds of `perf.ts ab` (#2258): builds A and B installed in turn on one emulator, A then B
// in odd rounds and B then A in even ones, so a drift over the run (the emulator warming, a
// background job finishing) weighs on both alike. Before each arm the app's data goes back to the
// state it had when the run started, so both builds start from the same Library, and the PC's
// load over the arm is read so a round beside a build or a gate can be left out.
import type { Device } from "./runner.ts";
import { BUSY_CORES, formatLoad, type HostLoad } from "./hostLoad.ts";

export type Arm = "A" | "B";

/** The arms' order in round [round] (from 1): A first in odd rounds, B first in even ones. */
export const armOrder = (round: number): readonly [Arm, Arm] =>
  round % 2 === 1 ? ["A", "B"] : ["B", "A"];

export interface ArmRun {
  readonly round: number;
  readonly arm: Arm;
  /** The runner's results file for this arm and round. */
  readonly out: string;
  readonly load: HostLoad | null;
  readonly busy: boolean;
}

const SNAPSHOT = "/data/local/tmp/wave-ab-data.tar";

/** Runs [command] as root on an emulator (`su 0`), quoted for the device's shell. */
const asRoot = (command: string): string => `su 0 sh -c '${command.replace(/'/g, `'\\''`)}'`;

/** Saves the app's data as it is now, Wave stopped, to put back before each arm. */
export const snapshotData = async (device: Device, pkg: string): Promise<void> => {
  await device.shell(`am force-stop ${pkg}`);
  const out = await device.shell(asRoot(`tar -cf ${SNAPSHOT} -C /data/data ${pkg} && echo saved`));
  if (!out.includes("saved"))
    throw new Error(`Couldn't save ${pkg}'s data (needs an emulator with su): ${out.trim()}`);
};

/**
 * Puts back the data [snapshotData] saved, or the tar at [snapshot] on the device, owned by the
 * app's user as installed now.
 */
export const restoreData = async (
  device: Device,
  pkg: string,
  snapshot: string = SNAPSHOT,
): Promise<void> => {
  await device.shell(`am force-stop ${pkg}`);
  const out = await device.shell(
    asRoot(
      `u=$(stat -c %u /data/data/${pkg}) && rm -rf /data/data/${pkg}/* && ` +
        `tar -xf ${snapshot} -C /data/data && chown -R $u:$u /data/data/${pkg} && ` +
        `restorecon -R /data/data/${pkg} && echo restored`,
    ),
  );
  if (!out.includes("restored")) throw new Error(`Couldn't restore ${pkg}'s data: ${out.trim()}`);
};

export interface AbHooks {
  /** Installs [arm]'s APK over the one there (a downgrade included). */
  readonly install: (arm: Arm) => Promise<void>;
  /** Puts the app's data back as the run found it, or as [arm]'s own snapshot holds it. */
  readonly restore: (arm: Arm) => Promise<void>;
  /** Measures the installed build into [out]. */
  readonly measure: (arm: Arm, round: number, out: string) => Promise<void>;
  /** Starts reading the PC's load; the function it returns ends the reading. */
  readonly watchLoad: () => () => HostLoad | null;
  readonly outFor: (arm: Arm, round: number) => string;
  readonly log: (line: string) => void;
  readonly busyCores?: number;
}

/** Plays [rounds] rounds of both arms, in alternating order, and says how each arm went. */
export const runRounds = async (rounds: number, hooks: AbHooks): Promise<ArmRun[]> => {
  const runs: ArmRun[] = [];
  for (let round = 1; round <= rounds; round += 1)
    for (const arm of armOrder(round)) {
      hooks.log(`\nRound ${round} of ${rounds}, build ${arm}`);
      await hooks.install(arm);
      await hooks.restore(arm);
      const out = hooks.outFor(arm, round);
      const stop = hooks.watchLoad();
      await hooks.measure(arm, round, out);
      const load = stop();
      const busy = load !== null && load.cores > (hooks.busyCores ?? BUSY_CORES);
      if (load !== null)
        hooks.log(
          `  PC: ${formatLoad(load)}${busy ? ": BUSY, this arm is left out of the call" : ""}`,
        );
      runs.push({ round, arm, out, load, busy });
    }
  return runs;
};
