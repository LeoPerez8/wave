// A node:test reporter that writes one JSON line per test file: its absolute path and how long
// the file took. run-tests.ts reads these lines.
// With process isolation the runner reports each file as a test at nesting 0 named after the
// file's path, timed from starting its process to its last test, its loading included. With
// --test-isolation=none every file shares one process, its loading isn't timed apart, and a
// file's time is the sum of its top-level tests; a file without tests still gets such a test.
import { resolve } from "node:path";

export default async function* fileTimes(source) {
  const sums = new Map();
  for await (const event of source) {
    if (event.type !== "test:complete") continue;
    const { nesting, name, file, details } = event.data;
    if (nesting !== 0 || file === undefined) continue;
    if (resolve(name) === resolve(file)) {
      sums.delete(file);
      yield `${JSON.stringify({ file, ms: details.duration_ms })}\n`;
    } else sums.set(file, (sums.get(file) ?? 0) + details.duration_ms);
  }
  for (const [file, ms] of sums) yield `${JSON.stringify({ file, ms })}\n`;
}
