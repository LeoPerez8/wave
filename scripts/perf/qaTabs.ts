// After seed.ts --qa-tabs and launch, on a disposable emulator with Wave in English.
// node scripts/perf/qaTabs.ts <emulator serial> <new evidence directory>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { adbDevice } from "./adb.ts";
import { findNode } from "./device.ts";

const tabs = ["Home", "Library", "Playlists", "Artists", "Search"] as const;
type Tab = (typeof tabs)[number];
type Position = { x: number; y: number };

/** Check actual accessibility selection after a switch, including a rapid burst. */
export function tabPositions(xml: string, expected: Tab) {
  const positions = {} as Record<Tab, Position>;
  const selected: Tab[] = [];
  for (const tab of tabs) {
    const matches = Array.from(xml.matchAll(/<node\b[^>]*>/g)).flatMap(([node]) => {
      const point = findNode(node, { desc: tab });
      return point ? [{ node, point }] : [];
    });
    // Titles on the current route can repeat a tab's name above the bar.
    const target = matches.sort((a, b) => b.point.y - a.point.y)[0];
    if (!target) throw new Error("Missing " + tab + " tab");
    positions[tab] = target.point;
    if (target.node.includes(' selected="true"')) selected.push(tab);
  }
  if (selected.length !== 1 || selected[0] !== expected)
    throw new Error("Expected " + expected + " selected, got " + JSON.stringify(selected));
  return positions;
}

export async function qaEvidence(serial: string | undefined, out: string | undefined) {
  if (!serial || !out) throw new Error("Expected emulator serial and new evidence directory");
  const device = adbDevice(serial);
  if ((await device.shell("getprop ro.kernel.qemu")).trim() !== "1")
    throw new Error("Only a disposable emulator");
  mkdirSync(out);
  const remote = "/data/local/tmp/wave-qa-" + process.pid;
  const capture = async (label: string) => {
    await device.sleep(1200);
    const xml = await device.shell(
      `rm -f ${remote}.xml; uiautomator dump ${remote}.xml >/dev/null && cat ${remote}.xml`,
    );
    writeFileSync(join(out, label + ".xml"), xml);
    await device.shell(`rm -f ${remote}.png; screencap -p ${remote}.png`);
    const png = join(out, label + ".png");
    await device.pull(remote + ".png", png);
    if (readFileSync(png).subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
      throw new Error("Missing screenshot for " + label);
    if (!xml.includes('package="dev.leoperez.wave"')) throw new Error("Wave is not visible");
    return xml;
  };
  return { device, capture, cleanup: () => device.shell(`rm -f ${remote}.png ${remote}.xml`) };
}

async function main() {
  const { device, capture, cleanup } = await qaEvidence(process.argv[2], process.argv[3]);
  const inspect = async (label: string, expected: Tab) =>
    tabPositions(await capture(label), expected);
  try {
    let positions = await inspect("00-home", "Home");
    const tap = (tab: Tab) => `input tap ${positions[tab].x} ${positions[tab].y}`;
    for (const [i, tab] of (
      ["Library", "Playlists", "Artists", "Search", "Home"] as const
    ).entries()) {
      await device.shell(tap(tab));
      positions = await inspect("0" + (i + 1) + "-" + tab, tab);
    }
    // Search raises the keyboard, so it is last in this burst.
    await device.shell(
      (
        [
          "Library",
          "Artists",
          "Home",
          "Playlists",
          "Library",
          "Home",
          "Artists",
          "Playlists",
          "Search",
        ] as const
      )
        .map(tap)
        .join("; "),
    );
    positions = await inspect("06-burst", "Search");
    await device.shell(tap("Home"));
    await inspect("07-return", "Home");
  } finally {
    await cleanup();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
