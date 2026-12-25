// Loaded into every Node process of a copy (copies.ts). It finds packages in the real checkout, so
// a copy needs no install, and ends a process left running past the round.
import { appendFileSync, realpathSync } from "node:fs";
import { Session } from "node:inspector";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { isMainThread, Worker } from "node:worker_threads";

const folder = (path) => `${pathToFileURL(realpathSync.native(path)).href}/`;
const checkout = folder(process.env.WAVE_PACKAGES);
/** Not set for a program a test starts without its environment: that one has only the fallback. */
const copy = process.env.WAVE_COPY && folder(process.env.WAVE_COPY);

/** The same file in the checkout, whose folders have the installed packages. */
const inCheckout = (url) =>
  copy && url?.startsWith(copy)
    ? checkout + url.slice(copy.length)
    : `${checkout}scripts/loops/round.ts`;
/** A workspace package is installed as a link to its source, and that has to be the copy's. */
const inCopy = (found) =>
  copy && found.url.startsWith(checkout) && !found.url.includes("/node_modules/")
    ? { ...found, url: copy + found.url.slice(checkout.length) }
    : found;

registerHooks({
  resolve(specifier, context, next) {
    if (/^(?:[./#]|file:|node:|data:)/.test(specifier)) return next(specifier, context);
    try {
      return inCopy(next(specifier, context));
    } catch (error) {
      try {
        return inCopy(next(specifier, { ...context, parentURL: inCheckout(context.parentURL) }));
      } catch {
        throw error;
      }
    }
  },
});

if (isMainThread && process.env.WAVE_CPU_FILE)
  process.on("exit", () => {
    const { user, system } = process.cpuUsage();
    appendFileSync(process.env.WAVE_CPU_FILE, `${(user + system) / 1e6}\n`);
  });

// What the run executes of the copy, for coverage.ts. A process that dies leaves only "started".
if (copy && process.env.WAVE_TRACE_FILE) {
  const session = new Session();
  session.connect();
  session.post("Profiler.enable");
  session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
  appendFileSync(process.env.WAVE_TRACE_FILE, "started\n");
  process.on("exit", () =>
    session.post("Profiler.takePreciseCoverage", (error, taken) => {
      if (error) return;
      const loaded = taken.result
        .filter(({ url }) => url.startsWith(copy))
        .map(({ url, functions }) => ({
          path: decodeURIComponent(url.slice(copy.length).replace(/[?#].*$/, "")),
          added: `\n\n//# sourceURL=${url}`.length,
          ranges: functions.flatMap(({ ranges }) =>
            ranges.map(({ startOffset, endOffset, count }) => [startOffset, endOffset, count]),
          ),
        }));
      appendFileSync(process.env.WAVE_TRACE_FILE, `${JSON.stringify(loaded)}\n`);
    }),
  );
}

// A thread, because a bug that loops forever blocks this one's timers. The limit is on CPU time, so
// a busy PC can't make a slow test look like an endless loop.
if (isMainThread)
  new Worker(
    `setInterval(() => {
      const { user, system } = process.cpuUsage();
      if (Date.now() > ${Number(process.env.WAVE_DEADLINE)} || (user + system) / 1e6 > ${Number(process.env.WAVE_CPU_SECONDS)})
        process.kill(process.pid, "SIGKILL");
    }, 500)`,
    { eval: true, execArgv: [], env: {} },
  ).unref();
