// Writes each channel's notes answer, what `GET /v1/notes` sends (src/layout.ts, `notesAnswer`),
// from the channel's notes history. Publishing notes keeps it current, so this is for when there's
// none yet: before deploying a Worker that answers from it, or after its format changes.
//
//   node scripts/notes-answer.ts             from apps/updates, wrangler logged in
//   node scripts/notes-answer.ts --rebuild   first builds a missing or unreadable history again
//                                            from the notes files, dated by their upload
//
// --rebuild lists the bucket, so it needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID too.
import { CHANNELS, notesHistoryKey } from "../src/layout.ts";
import { publishNotesAnswer, rebuildNotesHistory } from "../src/publish.ts";
import { listBucket, wranglerBucket } from "./bucket.ts";

const [option] = process.argv.slice(2);
if (option !== undefined && option !== "--rebuild")
  throw new Error("usage: notes-answer.ts [--rebuild]");

/** Every key under [prefix]: --rebuild lists the bucket through Cloudflare's API. */
const list = async (prefix: string) => {
  const listed = await listBucket(prefix);
  if (listed === null)
    throw new Error("--rebuild needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID");
  return listed;
};

const bucket = wranglerBucket();
let failed = false;
for (const channel of CHANNELS) {
  let written: boolean;
  try {
    written = await publishNotesAnswer({ channel, ...bucket });
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.log(`${notesHistoryKey(channel)} can't be read.`);
    written = false;
  }
  if (written) {
    console.log(`Wrote ${channel}'s notes answer from its history.`);
    continue;
  }
  if (option !== "--rebuild") {
    console.log(`${channel} has no readable notes history: run again with --rebuild.`);
    failed = true;
    continue;
  }
  const releases = await rebuildNotesHistory({ channel, ...bucket, list });
  console.log(
    `Built ${channel}'s notes history again from ${releases} notes files, and its answer.`,
  );
}
if (failed) process.exitCode = 1;
