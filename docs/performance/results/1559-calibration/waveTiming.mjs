// The WaveTiming numbers of #1559's calibration rounds, from a wave.log pulled through the emulator's root.
// node sum.mjs <wave.log>...: the calibration's WaveTiming numbers.
import { readFileSync } from "node:fs";
const ms = (v, u) => (u === "s" ? Number(v) * 1000 : Number(v));
const med = (a) => {
  if (!a.length) return "-";
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};
const rng = (a) => (a.length ? `${Math.min(...a)}–${Math.max(...a)}` : "-");
for (const f of process.argv.slice(2)) {
  const t = readFileSync(f, "utf8");
  const g = (re) => [...t.matchAll(re)];
  const slow = (kind) =>
    g(
      new RegExp(
        String.raw`Slow ${kind} to (\S+) from \S+: response ([\d.]+) (m?s), first frame ([\d.]+) (m?s)`,
        "g",
      ),
    );
  const tabs = slow("tab"),
    push = slow("push").filter((m) => m[1] === "/settings");
  const gap = (to) =>
    g(
      new RegExp(
        String.raw`Tab to ${to} missed \d+ frames \(longest gap ([\d.]+) (m?s); UI\)`,
        "g",
      ),
    ).map((m) => ms(m[1], m[2]));
  const pgap = g(/Push to \/settings missed \d+ frames \(longest gap ([\d.]+) (m?s); UI\)/g).map(
    (m) => ms(m[1], m[2]),
  );
  const rel = g(/"read release listening" held JS ([\d.]+) (m?s)/g).map((m) => ms(m[1], m[2]));
  const home = gap("/"),
    lib = gap("/library");
  console.log(`${f.split(/[\\/]/).pop()}
  slow tabs ${tabs.length}: response ${med(tabs.map((m) => ms(m[2], m[3])))} / first frame ${med(tabs.map((m) => ms(m[4], m[5])))} ms
  push /settings ${push.length}: response ${med(push.map((m) => ms(m[2], m[3])))} / first frame ${med(push.map((m) => ms(m[4], m[5])))} ms; UI gap median ${med(pgap)}
  UI gap, return to Home (${home.length}): median ${med(home)}, ${rng(home)} ms
  UI gap, to Library (${lib.length}): median ${med(lib)}, ${rng(lib)} ms
  read release listening (${rel.length}): median ${med(rel)}, ${rng(rel)} ms`);
}
