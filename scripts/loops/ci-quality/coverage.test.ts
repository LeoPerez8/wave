import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { findBugs } from "./bugs.ts";
import { couldNotice, readTrace } from "./coverage.ts";

const SOURCE = "const a = (x) => { if (x) { save(); } send(); };";
const [condition, save, send] = findBugs("a.ts", SOURCE);
const bugs = new Map([["a.ts", [condition!, save!, send!]]]);
const at = (text: string): number => SOURCE.indexOf(text);
const ranges = [
  [0, SOURCE.length, 1],
  [at("(x) =>"), SOURCE.length - 1, 1],
  [at("{ save"), at(" send"), 0],
];
const written = (path: string, of: readonly (readonly number[])[]): string =>
  `started\n${JSON.stringify([{ path, added: 40, ranges: of }])}\n`;
const noticed = (text: string, length = SOURCE.length, names = false) =>
  [condition, save, send].map((bug) =>
    couldNotice(
      readTrace(text, bugs, () => length),
      bug!,
      names,
    ),
  );

test("a test could notice only a bug in code it ran", () => {
  assert.deepEqual(noticed(written("a.ts", ranges)), [true, false, true]);
  assert.deepEqual(noticed(written("b.ts", ranges)), [false, false, false]);
  // Node adds its address to a TypeScript file.
  const longer = ranges.map(([from, to, count]) => [from!, to! + (from === 0 ? 40 : 0), count!]);
  assert.deepEqual(noticed(written("a.ts", longer)), [true, false, true]);
  // Two processes ran it, and one went into the block.
  const inside = [...ranges.slice(0, 2), [at("{ save"), at(" send"), 2]];
  assert.ok(noticed(written("a.ts", ranges) + written("a.ts", inside)).every(Boolean));
});

test("a test could notice any bug when nobody knows what it ran", () => {
  const all = [true, true, true];
  assert.deepEqual(noticed("started\n"), all);
  assert.deepEqual(noticed(`${written("a.ts", ranges)}started\n`), all);
  // Compiled another way, so its places are others.
  assert.deepEqual(noticed(written("a.ts", ranges), SOURCE.length + 5), all);
  // It names the file and never loaded it as a module.
  assert.deepEqual(noticed(written("b.ts", ranges), SOURCE.length, true), all);
});

test("what Node writes for a TypeScript file says which of its code ran", (t) => {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), "wave-coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10 }));
  const source = `const [save, send] = [() => {}, () => {}];
${SOURCE.replace("(x)", "(x: string)")}
a("");`;
  writeFileSync(join(dir, "a.ts"), source);
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }');
  const traced = join(dir, "trace");
  const { status, stderr } = spawnSync(
    process.execPath,
    [`--import=${pathToFileURL(join(import.meta.dirname, "preload.mjs")).href}`, "a.ts"],
    {
      cwd: dir,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        WAVE_PACKAGES: resolve(import.meta.dirname, "../../.."),
        WAVE_COPY: dir,
        WAVE_TRACE_FILE: traced,
        WAVE_DEADLINE: String(Date.now() + 60_000),
        WAVE_CPU_SECONDS: "60",
      },
    },
  );
  assert.equal(status, 0, stderr);
  const found = findBugs("a.ts", source);
  const trace = readTrace(
    readFileSync(traced, "utf8"),
    new Map([["a.ts", found]]),
    () => source.length,
  );
  const ran = found
    .filter((bug) => couldNotice(trace, bug, false))
    .map(({ start, end }) => source.slice(start, end));
  assert.deepEqual(ran, ["x", "send();", 'a("");']);
});
