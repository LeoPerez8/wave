// Applies the desktop retention (src/desktopRetention.ts) to what R2 holds now: every channel
// keeps the installers of its 5 newest versions, and loses the rest. A publish trims only the
// versions that just fell out, so this is for the files from before it did.
//
//   node scripts/desktop-retention.ts            prints what it would delete, and the bytes
//   node scripts/desktop-retention.ts --delete   deletes exactly that
//
// Run from apps/updates with wrangler logged in. With CLOUDFLARE_API_TOKEN and
// CLOUDFLARE_ACCOUNT_ID it also lists the bucket, for the blockmaps' sizes and the keys that are
// already gone. Deleting can't be undone: read the dry run first.
import { desktopFilesPastRetention } from "../src/desktopRetention.ts";
import { listBucket, wranglerBucket } from "./bucket.ts";

const [option] = process.argv.slice(2);
if (option !== undefined && option !== "--delete")
  throw new Error("usage: desktop-retention.ts [--delete]");

const listed = async (): Promise<Map<string, number> | null> => {
  const objects = await listBucket("desktop/");
  return objects && new Map(objects.map(({ key, size }) => [key, size]));
};

const bucket = wranglerBucket();
const sizes = await listed();
const files = [
  ...(await desktopFilesPastRetention(bucket, "ti")),
  ...(await desktopFilesPastRetention(bucket, "main")),
].filter(({ key }) => !sizes || sizes.has(key));
let bytes = 0;
let unknown = 0;
for (const { key, size } of files) {
  const known = sizes?.get(key) ?? size;
  if (known === undefined) unknown++;
  else bytes += known;
  console.log(`${key}\t${known ?? "?"}`);
}
console.log(
  `${files.length} keys, ${bytes} bytes${unknown ? ` and ${unknown} of unknown size` : ""}`,
);
if (option === "--delete") {
  for (const { key } of files) await bucket.remove(key);
  console.log(`Deleted ${files.length} keys`);
} else {
  console.log("Dry run: nothing deleted. Run again with --delete to delete these keys.");
}
