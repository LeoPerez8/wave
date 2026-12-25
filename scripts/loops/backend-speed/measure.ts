/**
 * The backend loop's measurement (docs/agents/loops.md, The backend loop): asks Cloudflare and
 * prints the report. It only reads, with wrangler's own login, and prints no token or account.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ask, cloudflareAccount, wranglerToken } from "../cloudflare.ts";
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
  const account = await cloudflareAccount(token);
  return backendReport({ now, alarms, answers: await readAnswers(token, account, now) });
};

console.log(
  JSON.stringify(await measure().catch((error: unknown) => ({ failed: (error as Error).message }))),
);
