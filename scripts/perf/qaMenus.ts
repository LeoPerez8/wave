// Disposable reference seed, launched on Home. Never use the QA run as timing evidence.
// node scripts/perf/qaMenus.ts <serial> <new evidence directory> "<first Songs row>"
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findNode, type Target } from "./device.ts";
import { qaEvidence } from "./qaTabs.ts";

/** Fail closed on a missing dump, a second app window or a dialog in place of the Activity. */
export function assertActivityWindow(dump: string) {
  const visible = dump
    .split(/^\s*Window #\d+ Window\{/m)
    .slice(1)
    .filter(
      (section) =>
        /\bpackage=dev\.leoperez\.wave\b/.test(section) && /\bmHasSurface=true\b/.test(section),
    );
  if (visible.length !== 1 || !/\bty=BASE_APPLICATION\b/.test(visible[0]!))
    throw new Error(
      "Expected only the Activity base window, saw " + visible.length + " Wave surfaces",
    );
}

export function menuAction(xml: string, label: string) {
  const point = findNode(xml, { desc: label }) ?? findNode(xml, { text: label });
  if (!point) throw new Error("Missing menu target " + label);
  return point;
}

async function main() {
  const [, , serial, out, song] = process.argv;
  if (!song || !out) throw new Error("Supply the serial, evidence directory and first song title");
  const fixture = JSON.parse(readFileSync(new URL("fixture.json", import.meta.url), "utf8"));
  const { device, capture, cleanup } = await qaEvidence(serial, out);
  const tap = ({ x, y }: { x: number; y: number }) => device.shell(`input tap ${x} ${y}`);
  const back = () => device.shell("input keyevent 4");
  const check = async (name: string, target: Target, select = false) => {
    const action = select ? "Select" : "Add to Playlist";
    let tree = await capture(name + "-before");
    for (const exit of ["back", "outside", "action"]) {
      const point = findNode(tree, target);
      if (!point) throw new Error("Missing " + name + " target " + JSON.stringify(target));
      await device.shell(`input swipe ${point.x} ${point.y} ${point.x} ${point.y} 850`);
      const label = name + "-" + exit;
      tree = await capture(label + "-open");
      const choice = menuAction(tree, action);
      const windows = await device.shell("dumpsys window windows");
      writeFileSync(join(out, label + "-windows.txt"), windows);
      assertActivityWindow(windows);
      if (exit === "action") {
        await tap(choice);
        const next = await capture(label + "-result");
        menuAction(next, select ? "Select All" : "New Playlist");
        await back();
      } else if (exit === "outside") await tap({ x: 5, y: choice.y });
      else await back();
      tree = await capture(label + "-closed");
      if (
        !findNode(tree, target) ||
        findNode(tree, { desc: action }) ||
        findNode(tree, { text: action })
      )
        throw new Error("Menu did not return to the original row: " + label);
    }
    return tree;
  };
  try {
    let tree = await check("home", { descPrefix: fixture.homeCard });
    await tap(menuAction(tree, "Library"));
    tree = await check("library", { descPrefix: fixture.libraryRow });
    await tap(menuAction(tree, "Playlists"));
    tree = await check("playlists", { text: fixture.playlist }, true);
    await tap(menuAction(tree, "Library"));
    await tap(menuAction(await capture("library-songs"), "Songs"));
    await check("song", { descPrefix: song });
  } finally {
    await cleanup();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
