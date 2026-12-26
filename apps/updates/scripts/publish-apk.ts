// Tells a channel's phones of the APK a release just published. CI's release job runs it.
//   node apps/updates/scripts/publish-apk.ts
// Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, UPDATES_SIGNING_KEY, WAVE_UPDATE_CHANNEL,
// WAVE_RUNTIME_VERSION, WAVE_RELEASE_TAG (the `v` tag), WAVE_APK_URL (the GitHub Release's),
// WAVE_APK_PATH.
// With WAVE_REQUIRE_APK=true (a pending ti publication, the weekly promotion) it fails unless it
// published. Other releases keep best-effort delivery.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isChannel } from "../src/layout.ts";
import { publishLatestApk } from "../src/publish.ts";
import { wranglerBucket } from "./bucket.ts";

const {
  CLOUDFLARE_API_TOKEN: token,
  CLOUDFLARE_ACCOUNT_ID: account,
  UPDATES_SIGNING_KEY: signingKey,
  WAVE_UPDATE_CHANNEL: channel = "",
  WAVE_RUNTIME_VERSION: runtimeVersion = "",
  WAVE_RELEASE_TAG: tag = "",
  WAVE_APK_URL: url = "",
  WAVE_APK_PATH: path = "",
} = process.env;
const version = tag.replace(/^v/, "");

const required = process.env["WAVE_REQUIRE_APK"] === "true";
if (required && (!token || !account || !signingKey || !isChannel(channel) || !url))
  throw new Error("Missing required APK publication inputs");
if (!token || !account) {
  console.log(
    "Skipping the latest APK: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID aren't set " +
      "(apps/updates/README.md). The release itself is published as usual.",
  );
} else if (!signingKey) {
  console.log(
    "Skipping the latest APK: UPDATES_SIGNING_KEY isn't set (docs/spec.md, Build and CI), and " +
      "phones install nothing unsigned. The release itself is published as usual.",
  );
} else if (!isChannel(channel)) {
  console.log(`Skipping the latest APK: "${channel}" isn't a release channel.`);
} else if (url === "") {
  console.log(`Skipping the latest APK: the release of ${version} published no APK.`);
} else {
  try {
    const file = readFileSync(path);
    await publishLatestApk({
      channel,
      apk: {
        version,
        runtimeVersion,
        url,
        size: file.length,
        sha256: createHash("sha256").update(file).digest("hex"),
      },
      signingKey,
      put: wranglerBucket().put,
    });
    console.log(`Published ${version} as the latest APK of ${channel}.`);
  } catch (error) {
    if (required) throw error;
    console.log(`::warning::Couldn't publish the latest APK of ${channel}: ${String(error)}`);
  }
}
