// Loaded into every Node process of a copy (copies.ts). It finds packages in the real checkout, so
// a copy needs no install, and ends a process left running past the round.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { isMainThread, Worker } from "node:worker_threads";

const packagesOf = pathToFileURL(`${process.env.WAVE_PACKAGES}/scripts/loops/round.ts`).href;

registerHooks({
  resolve(specifier, context, next) {
    const core = specifier === "@wave/core" && process.env.WAVE_COPY;
    if (core) return next(pathToFileURL(`${core}/packages/core/src/index.ts`).href, context);
    try {
      return next(specifier, context);
    } catch (error) {
      if (/^(?:[./#]|file:|node:)/.test(specifier)) throw error;
      return next(specifier, { ...context, parentURL: packagesOf });
    }
  },
});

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
