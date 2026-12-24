/**
 * The backend loop's measurement (docs/agents/loops.md, The backend loop): asks Cloudflare and
 * prints the report. It only reads, with wrangler's own login, and prints no token or account.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  backendReport,
  cronQuery,
  usageQuery,
  type CronRun,
  type Deployment,
  type Detail,
  type UsageRows,
} from "./report.ts";
import { routesAndJobs, workerCode } from "./workers.ts";

const root = resolve(import.meta.dirname, "../../..");
const API = "https://api.cloudflare.com/client/v4";

/** wrangler's token, which it refreshes first when it is old. */
const wranglerToken = (): string => {
  let printed = "";
  try {
    printed = execFileSync(
      process.execPath,
      [resolve(root, "apps/sync/node_modules/wrangler/bin/wrangler.js"), "auth", "token"],
      {
        cwd: resolve(root, "apps/sync"),
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 120_000,
      },
    );
  } catch {
    // Its error could quote what it printed.
  }
  const token = printed.trim().split(/\r?\n/).at(-1) ?? "";
  if (!/^\S+$/.test(token))
    throw new Error("wrangler gave no login: run pnpm install, then npx wrangler login");
  return token;
};

/** Cloudflare's JSON answer. An error carries only the status: its words may name the account. */
const ask = async (token: string, path: string, query?: string): Promise<unknown> => {
  const response = await fetch(API + path, {
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(60_000),
    ...(query === undefined ? {} : { method: "POST", body: JSON.stringify({ query }) }),
  }).catch(() => null);
  if (response?.ok !== true)
    throw new Error(`Cloudflare couldn't be read: ${response?.status ?? "no answer"}`);
  return response.json();
};

const analytics = async <T>(token: string, query: string): Promise<T> => {
  // A refused query comes with a 200.
  const { data, errors } = (await ask(token, "/graphql", query)) as {
    readonly data?: { readonly viewer?: { readonly accounts?: readonly T[] } } | null;
    readonly errors?: readonly unknown[] | null;
  };
  const answer = data?.viewer?.accounts?.[0];
  if (answer === undefined || (errors ?? []).length > 0)
    throw new Error("Cloudflare's analytics refused a query");
  return answer;
};

const readDetail = async (token: string, account: string, now: number): Promise<Detail> => {
  const deployments = async (worker: string): Promise<readonly Deployment[]> => {
    const path = `/accounts/${account}/workers/scripts/${worker}/deployments`;
    const { result } = (await ask(token, path)) as {
      readonly result: { readonly deployments: readonly Deployment[] };
    };
    return result.deployments;
  };
  const [{ cron }, sync, updates] = await Promise.all([
    analytics<{ readonly cron: readonly CronRun[] }>(token, cronQuery(account, now)),
    deployments("wave-sync"),
    deployments("wave-updates"),
  ]);
  return {
    cron,
    deployments: { "wave-sync": sync, "wave-updates": updates },
    inCode: routesAndJobs(workerCode((path) => readFileSync(resolve(root, path), "utf8"))),
  };
};

const failed = (error: unknown) => ({ failed: (error as Error).message });

const measure = async () => {
  const now = Date.now();
  const token = wranglerToken();
  const listed = async (): Promise<string | undefined> => {
    const { result } = (await ask(token, "/accounts")) as {
      readonly result: readonly { readonly id: string }[];
    };
    return result[0]?.id;
  };
  const account = process.env["CLOUDFLARE_ACCOUNT_ID"] ?? (await listed());
  if (account === undefined) throw new Error("wrangler's login has no Cloudflare account");
  const [usage, detail] = await Promise.all([
    analytics<UsageRows>(token, usageQuery(account, now)),
    readDetail(token, account, now).catch(failed),
  ]);
  return backendReport({ now, usage, detail });
};

console.log(JSON.stringify(await measure().catch(failed)));
