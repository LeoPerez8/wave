/**
 * The backend loop's measurement (docs/agents/loops.md, The backend loop): asks Cloudflare and
 * prints the report. It only reads, with wrangler's own login, and prints no token or account.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDefinition } from "../format.ts";
import {
  backendReport,
  cronQuery,
  invocationsQuery,
  opsQuery,
  storageQuery,
  type Answers,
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

/** Each answer on its own, so that one that fails takes no other with it. */
const readAnswers = async (token: string, account: string, now: number): Promise<Answers> => {
  const failures: string[] = [];
  const orNull = async <T>(what: string, read: () => T | Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      failures.push(`${what}: ${(error as Error).message}`);
      return null;
    }
  };
  type Query = (account: string, now: number) => string;
  const rows = <K extends "ops" | "storage" | "invocations" | "cron">(key: K, query: Query) =>
    orNull(key, async () => {
      const answer = await analytics<Pick<Answers, K>>(token, query(account, now));
      return answer[key];
    });
  const deployments = (worker: string) =>
    orNull(`deploys of ${worker}`, async () => {
      const path = `/accounts/${account}/workers/scripts/${worker}/deployments`;
      const { result } = (await ask(token, path)) as {
        readonly result: { readonly deployments: Answers["deployments"]["wave-sync"] };
      };
      return result.deployments;
    });
  const [ops, storage, invocations, cron, sync, updates, inCode] = await Promise.all([
    rows("ops", opsQuery),
    rows("storage", storageQuery),
    rows("invocations", invocationsQuery),
    rows("cron", cronQuery),
    deployments("wave-sync"),
    deployments("wave-updates"),
    orNull("routes", () =>
      routesAndJobs(workerCode((path) => readFileSync(resolve(root, path), "utf8"))),
    ),
  ]);
  return {
    ops,
    storage,
    invocations,
    cron,
    deployments: { "wave-sync": sync, "wave-updates": updates },
    inCode,
    failures,
  };
};

const measure = async () => {
  const now = Date.now();
  const { alarms } = parseDefinition(
    JSON.parse(readFileSync(resolve(import.meta.dirname, "definition.json"), "utf8")),
  );
  const token = wranglerToken();
  const listed = async (): Promise<string | undefined> => {
    const { result } = (await ask(token, "/accounts")) as {
      readonly result: readonly { readonly id: string }[];
    };
    return result[0]?.id;
  };
  const account = process.env["CLOUDFLARE_ACCOUNT_ID"] ?? (await listed());
  if (account === undefined) throw new Error("wrangler's login has no Cloudflare account");
  return backendReport({ now, alarms, answers: await readAnswers(token, account, now) });
};

console.log(
  JSON.stringify(await measure().catch((error: unknown) => ({ failed: (error as Error).message }))),
);
