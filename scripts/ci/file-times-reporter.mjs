// A node:test reporter that writes one JSON line per test file: its absolute path and how long
// the file took, from starting its process to its last test. run-tests.ts reads these lines.
import { resolve } from "node:path";

export default async function* fileTimes(source) {
  for await (const event of source) {
    if (event.type !== "test:complete") continue;
    const { nesting, name, file, details } = event.data;
    // The runner reports each file as a test at nesting 0 named after the file's path.
    if (nesting !== 0 || file === undefined || resolve(name) !== resolve(file)) continue;
    yield `${JSON.stringify({ file, ms: details.duration_ms })}\n`;
  }
}
