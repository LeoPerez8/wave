// Publishes a release's update to R2. CI's release job runs it.
//   node apps/updates/scripts/publish.ts <update dir>
// <update dir> holds `expo export`'s output and expo-config.json (`expo config --type public`).
// Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, UPDATES_SIGNING_KEY, WAVE_UPDATE_CHANNEL,
// WAVE_RUNTIME_VERSION, and WAVE_PROVENANCE_FILE, the release's record, whose updateDate dates the
// update (docs/release-provenance.md, Update dates). Only a ti bundle that goes out before its
// record goes without one: it's dated now, and `update_date=` in $GITHUB_OUTPUT says when. Without the secrets, or with no channel, it says why and publishes
// nothing, so nothing is ever published unsigned.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isChannel } from "../src/layout.ts";
import { publishUpdate } from "../src/publish.ts";
import { tiPublication } from "../src/tiPublication.ts";
import { wranglerBucket } from "./bucket.ts";

const {
  CLOUDFLARE_API_TOKEN: token,
  CLOUDFLARE_ACCOUNT_ID: account,
  UPDATES_SIGNING_KEY: signingKey,
  WAVE_UPDATE_CHANNEL: channel = "",
  WAVE_RUNTIME_VERSION: runtimeVersion = "",
  WAVE_PROVENANCE_FILE: provenanceFile = "",
  GITHUB_OUTPUT: output,
} = process.env;
const dir = process.argv[2] ?? "";

if (!token || !account) {
  console.log(
    "Skipping the over-the-air update: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID aren't " +
      "set (apps/updates/README.md). The release itself is published as usual.",
  );
} else if (!signingKey) {
  console.log(
    "Skipping the over-the-air update: UPDATES_SIGNING_KEY isn't set (docs/spec.md, Build and " +
      "CI), and nothing is published unsigned. The release itself is published as usual.",
  );
} else if (!isChannel(channel)) {
  console.log(`Skipping the over-the-air update: "${channel}" isn't a release channel.`);
} else {
  const recorded = provenanceFile
    ? (JSON.parse(readFileSync(provenanceFile, "utf8")) as { updateDate?: string }).updateDate
    : undefined;
  if (!recorded && (provenanceFile || channel === "main"))
    throw new Error("The release's record holds no update date, so nothing was published.");
  const recordedDate = recorded ?? new Date().toISOString();
  const bucket = wranglerBucket();
  const id = await publishUpdate({
    dir,
    pending: process.env["WAVE_PENDING"] === "true",
    channel,
    runtimeVersion,
    appConfig: JSON.parse(readFileSync(join(dir, "expo-config.json"), "utf8")),
    signingKey,
    recordedDate,
    ...bucket,
  });
  if (output && !provenanceFile) appendFileSync(output, `update_date=${recordedDate}\n`);
  if (channel === "ti" && process.env["WAVE_TI_CLAIMED"] === "true")
    await tiPublication(bucket, Number(process.env["GITHUB_RUN_ID"]), "published");
  console.log(`Published update ${id} to ${channel} for runtime version ${runtimeVersion}.`);
}
