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

// A thread, because a bug that loops forever blocks this one's timers.
if (isMainThread)
  new Worker(
    `setTimeout(() => process.kill(process.pid, "SIGKILL"), ${Number(process.env.WAVE_DEADLINE) - Date.now()})`,
    { eval: true, execArgv: [], env: {} },
  ).unref();
