// The row icons' pixels on a screen, react-native-svg's against the rows' own (#3487):
//   node scripts/perf/rowIcons.ts <emulator serial> <new evidence directory>
// docs/performance/3487-row-icons.md has the build it needs.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { adbDevice } from "./adb.ts";

/** The Redmi's density, then a common one. */
const DENSITIES = [440, 480];
const PAGES = [0, 1];

/** A `screencap` without -p: width, height, format and colour space, then RGBA. */
export interface Shot {
  readonly width: number;
  readonly height: number;
  /** One 32-bit RGBA value a pixel. */
  readonly pixels: Uint32Array;
}
export const readShot = (raw: Buffer): Shot => {
  const [width, height] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
  const head = raw.length - width * height * 4;
  if (head !== 12 && head !== 16) throw new Error("Not a raw RGBA screenshot");
  const pixels = new Uint32Array(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = raw.readUInt32BE(head + i * 4);
  return { width, height, pixels };
};

const MARK = 0xff00ffff;

/**
 * Pixels that differ between the screen's halves, between the page's two magenta lines. No
 * tolerance: one step of one channel counts. [inked] is the left half's pixels off the ground.
 */
export const compareHalves = ({ width, height, pixels }: Shot) => {
  const half = Math.floor(width / 2);
  const marked = (y: number) =>
    pixels.subarray(y * width, (y + 1) * width).every((p) => p === MARK);
  const lines = Array.from({ length: height }, (_, y) => y).filter(marked);
  const top = lines.find((y) => !lines.includes(y + 1));
  const bottom = lines.find((y) => top !== undefined && y > top);
  if (top === undefined || bottom === undefined)
    throw new Error("The comparison page isn't on screen, or this build lacks the native icon");
  const ground = pixels[(top + 1) * width + half - 1] as number;
  let inked = 0;
  let off = 0;
  let worst = 0;
  for (let y = top + 1; y < bottom; y++)
    for (let x = 0; x < half; x++) {
      const before = pixels[y * width + x] as number;
      const now = pixels[y * width + x + half] as number;
      if (before !== ground) inked++;
      if (before === now) continue;
      off++;
      for (const shift of [24, 16, 8])
        worst = Math.max(worst, Math.abs(((before >>> shift) & 255) - ((now >>> shift) & 255)));
    }
  if (inked === 0) throw new Error("The comparison page is blank");
  return { inked, off, worst, ground };
};

async function main() {
  const [serial, out] = process.argv.slice(2);
  if (!serial || !out) throw new Error("Expected emulator serial and new evidence directory");
  const device = adbDevice(serial);
  if ((await device.shell("getprop ro.kernel.qemu")).trim() !== "1")
    throw new Error("Only an emulator: this changes the screen's density");
  mkdirSync(out);
  const density = /Override density: (\d+)/.exec(await device.shell("wm density"))?.[1];
  const night = /Night mode: (\w+)/.exec(await device.shell("cmd uimode night"))?.[1] ?? "auto";
  const remote = `/data/local/tmp/wave-row-icons-${process.pid}.raw`;
  let failed = false;
  try {
    for (const dpi of DENSITIES) {
      const grounds = new Set<number>();
      for (const dark of ["no", "yes"]) {
        await device.shell(`wm density ${dpi}; cmd uimode night ${dark}`);
        for (const page of PAGES) {
          // A fresh start: a density change restarts the screen on its own time.
          await device.shell(
            "am force-stop dev.leoperez.wave; am start -W -a android.intent.action.VIEW " +
              `-d 'wave:///dev/row-icons?page=${page}' dev.leoperez.wave`,
          );
          await device.sleep(5000);
          await device.shell(`screencap ${remote}`);
          const file = join(out, `${dpi}-${dark === "yes" ? "dark" : "light"}-${page}.raw`);
          await device.pull(remote, file);
          const { ground, ...result } = compareHalves(readShot(readFileSync(file)));
          grounds.add(ground);
          failed ||= result.off > 0;
          console.log(file, JSON.stringify(result));
        }
      }
      if (grounds.size !== 2)
        throw new Error("Light and dark looked the same: set Wave's theme to follow the system");
    }
  } finally {
    await device.shell(
      `rm -f ${remote}; wm density ${density ?? "reset"}; cmd uimode night ${night}`,
    );
  }
  console.log(failed ? "FAIL: the icons differ" : "PASS: 0 pixels differ");
  if (failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
