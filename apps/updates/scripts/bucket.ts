// R2 from CI, through wrangler: the jobs that use it run from a sparse checkout with no install,
// so it comes through npx. Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
// wrangler comes from the registry at run time and needs no signing key: it gets none in its env.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DesktopBucket } from "../src/desktopPublish.ts";

const BUCKET = "wave-updates";

const wrangler = (...args: readonly string[]) => {
  const { UPDATES_SIGNING_KEY: _, WAVE_DESKTOP_UPDATE_SIGNING_KEY: _desktop, ...env } = process.env;
  // On Windows npx is a .cmd, which only a shell runs; the owner runs the cleanup from there.
  return execFileSync("npx", ["--yes", "wrangler@4", "r2", "object", ...args, "--remote"], {
    env,
    shell: process.platform === "win32",
    stdio: ["ignore", "ignore", "pipe"],
    encoding: "utf8",
    windowsHide: true,
  });
};

export const wranglerBucket = (): DesktopBucket => {
  const temp = join(mkdtempSync(join(tmpdir(), "wave-updates-")), "object");
  return {
    putFile: async (key: string, path: string, contentType: string) => {
      console.log(`Uploading ${key}`);
      wrangler("put", `${BUCKET}/${key}`, "--file", path, "--content-type", contentType);
    },
    put: async (key, data, contentType) => {
      writeFileSync(temp, data);
      console.log(`Uploading ${key} (${data.length} bytes)`);
      wrangler("put", `${BUCKET}/${key}`, "--file", temp, "--content-type", contentType);
    },
    read: async (key) => {
      try {
        wrangler("get", `${BUCKET}/${key}`, "--file", temp);
      } catch (error) {
        // Only this means "there's none": a network error mustn't read as an empty history.
        if (String((error as { stderr?: unknown }).stderr).includes("key does not exist")) {
          return null;
        }
        throw error;
      }
      return readFileSync(temp, "utf8");
    },
    remove: async (key) => {
      console.log(`Removing ${key}`);
      wrangler("delete", `${BUCKET}/${key}`);
    },
  };
};
