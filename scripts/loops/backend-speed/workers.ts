// Every route and scheduled job of both Workers, read from their code, so that a new one shows up
// as uncovered without anyone listing it.

/** The two Workers, by their names on Cloudflare. */
export const WORKERS = ["wave-sync", "wave-updates"] as const;

/** The files the list is read from, from the repo's root. */
const WORKER_FILES = {
  syncService: "apps/sync/src/service.ts",
  syncConfig: "apps/sync/wrangler.toml",
  updatesLimits: "apps/updates/src/limits.ts",
  updatesConfig: "apps/updates/wrangler.toml",
} as const;

type WorkerCode = Readonly<Record<keyof typeof WORKER_FILES, string>>;

/** The Workers' code, through [read], which gets a path from the repo's root. */
export const workerCode = (read: (path: string) => string): WorkerCode => ({
  syncService: read(WORKER_FILES.syncService),
  syncConfig: read(WORKER_FILES.syncConfig),
  updatesLimits: read(WORKER_FILES.updatesLimits),
  updatesConfig: read(WORKER_FILES.updatesConfig),
});

/** What [pattern] captures in [code]. The code changed shape when there is nothing. */
const captured = (code: string, pattern: RegExp, what: string): string => {
  const [, found] = pattern.exec(code) ?? [];
  if (found === undefined) throw new Error(`${what} can't be read from the Workers' code`);
  return found;
};

const quoted = (list: string): string[] =>
  [...list.matchAll(/"([^"]+)"/g)].map(([, text = ""]) => text);

/** The name of a Worker's Cron Trigger in the inventory. */
export const cronName = (worker: string, cron: string): string => `${worker} cron ${cron}`;

const crons = (worker: string, config: string): string[] => {
  const [, list = ""] = /^crons\s*=\s*\[([^\]]*)\]/m.exec(config) ?? [];
  return quoted(list).map((cron) => cronName(worker, cron));
};

/** The inventory names of every route and scheduled job in [code]. */
export const routesAndJobs = (code: WorkerCode): string[] => {
  const table = captured(
    code.syncService,
    /const routes: [^=]+= \{\r?\n([\s\S]*?)\r?\n {2}\};/,
    "wave-sync's table of routes",
  );
  // A line that isn't a route or a comment is refused, so no way of adding one goes unseen.
  const syncRoutes = table
    .split(/\r?\n/)
    .filter((line) => !/^\s*(?:\/\/.*)?$/.test(line))
    .map((line) => captured(line, /^\s*"([A-Z]+ \/[^"]+)":/, `The route in "${line.trim()}"`));
  const updatesRoutes = quoted(
    captured(code.updatesLimits, /type CountedRoute =([^;]+);/, "wave-updates' routes"),
  );
  // A Durable Object's alarm is a scheduled job that no wrangler.toml names.
  const alarm = /^\s*async alarm\(/m.test(code.updatesLimits) ? ["wave-updates alarm"] : [];
  return [
    ...syncRoutes.map((route) => `wave-sync ${route}`),
    ...crons("wave-sync", code.syncConfig),
    ...updatesRoutes.map((route) => `wave-updates ${route}`),
    ...crons("wave-updates", code.updatesConfig),
    ...alarm,
  ];
};
