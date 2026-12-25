// Cloudflare's API with wrangler's own login, for the loops that read it. Nothing here prints a
// token or an account.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const API = "https://api.cloudflare.com/client/v4";

/** wrangler's token, which it refreshes first when it is old. */
export const wranglerToken = (): string => {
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

/** Cloudflare's answer. An error carries only the status: its words may name the account. */
export const askRaw = async (token: string, path: string, query?: string): Promise<Response> => {
  const response = await fetch(API + path, {
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(60_000),
    ...(query === undefined ? {} : { method: "POST", body: JSON.stringify({ query }) }),
  }).catch(() => null);
  if (response?.ok !== true)
    throw new Error(`Cloudflare couldn't be read: ${response?.status ?? "no answer"}`);
  return response;
};

/** The JSON Cloudflare answers. */
export const ask = async (token: string, path: string, query?: string): Promise<unknown> =>
  (await askRaw(token, path, query)).json();

/** The account wrangler is logged in to. */
export const cloudflareAccount = async (token: string): Promise<string> => {
  const given = process.env["CLOUDFLARE_ACCOUNT_ID"];
  if (given !== undefined) return given;
  const { result } = (await ask(token, "/accounts")) as {
    readonly result: readonly { readonly id: string }[];
  };
  const account = result[0]?.id;
  if (account === undefined) throw new Error("wrangler's login has no Cloudflare account");
  return account;
};
