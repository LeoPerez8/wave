import { appendFileSync } from "node:fs";
import { tiPublication } from "../src/tiPublication.ts";
import { readHistory, prune } from "../src/release.ts";
import { wranglerBucket } from "./bucket.ts";

const action = process.argv[2];
if (
  action !== "start" &&
  action !== "claim" &&
  action !== "abort" &&
  action !== "check" &&
  action !== "finish"
)
  throw new Error("Unknown ti publication action");
const { GITHUB_RUN_ID, WAVE_RUNTIME_VERSION, DIGEST, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID } =
  process.env;
if (CLOUDFLARE_API_TOKEN && CLOUDFLARE_ACCOUNT_ID) {
  const bucket = wranglerBucket();
  const result = await tiPublication(
    bucket,
    Number(GITHUB_RUN_ID),
    action,
    WAVE_RUNTIME_VERSION,
    DIGEST,
  );
  if (result === "fallback") {
    const env = process.env["GITHUB_ENV"];
    if (!env) throw new Error("Missing workflow environment");
    await tiPublication(bucket, Number(GITHUB_RUN_ID), "start", WAVE_RUNTIME_VERSION, DIGEST);
    appendFileSync(env, "EARLY=false\nRETRY=true\n");
  }
  if (action === "finish") {
    try {
      await prune(bucket, "ti", await readHistory(bucket, "ti"));
    } catch (error) {
      console.warn("Could not prune ti history", error);
    }
  }
} else if (action !== "abort") throw new Error("Missing publication credentials");
