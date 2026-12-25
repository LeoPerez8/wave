// The logs phones uploaded (docs/spec/app-log.md, Uploads), kept on this PC while the window needs
// them. They are private: nothing from here is published.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { ask, askRaw, cloudflareAccount, wranglerToken } from "../cloudflare.ts";
import type { Upload } from "./summaries.ts";

const DAY = 86_400_000;
const AT_ONCE = 32;

type Page = {
  readonly result: readonly { readonly key: string }[];
  readonly result_info?: {
    readonly cursor?: string;
    readonly is_truncated?: boolean;
    readonly delimited?: readonly string[];
  };
};

/** [run] on each of [items], AT_ONCE at a time, with two more tries for a passing failure. */
const each = async <T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = [];
  let next = 0;
  const work = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++;
      const once = () => run(items[at]!);
      results[at] = await once().catch(once).catch(once);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return results;
};

/** The uploads of the last [days] days, today included. Only the new ones are downloaded. */
export const readUploads = async (folder: string, days: number, now: number): Promise<Upload[]> => {
  const token = wranglerToken();
  const bucket = `/accounts/${await cloudflareAccount(token)}/r2/buckets/wave-logs/objects`;
  const list = async (prefix: string, folders: boolean): Promise<string[]> => {
    const found: string[] = [];
    let cursor: string | undefined;
    do {
      const query = new URLSearchParams({ prefix, per_page: "1000" });
      if (folders) query.set("delimiter", "/");
      if (cursor !== undefined) query.set("cursor", cursor);
      const page = (await ask(token, `${bucket}?${query}`)) as Page;
      found.push(
        ...(folders ? (page.result_info?.delimited ?? []) : page.result.map(({ key }) => key)),
      );
      const more = page.result_info?.is_truncated === true;
      cursor = more ? page.result_info?.cursor : undefined;
      if (more && !cursor) throw new Error("Cloudflare cut the list of logs short");
    } while (cursor !== undefined);
    return found;
  };
  const dates = Array.from({ length: days }, (_, ago) =>
    new Date(now - ago * DAY).toISOString().slice(0, 10),
  );
  const accounts = await list("logs/", true);
  const prefixes = accounts.flatMap((account) => dates.map((date) => `${account}${date}/`));
  const keys = (await each(prefixes, (prefix) => list(prefix, false))).flat();

  mkdirSync(folder, { recursive: true });
  // A key holds the account's id, and an error about a file quotes its name.
  const fileOf = (key: string): string => createHash("sha256").update(key).digest("hex");
  const wanted = new Set(keys.map(fileOf));
  for (const file of readdirSync(folder))
    if (!wanted.has(file)) rmSync(join(folder, file), { force: true });
  return each(keys, async (key) => {
    const path = join(folder, fileOf(key));
    if (!existsSync(path)) {
      const answer = await askRaw(token, `${bucket}/${key}`);
      // Written whole or not at all, so a round cut short leaves no half file.
      writeFileSync(`${path}.part`, Buffer.from(await answer.arrayBuffer()));
      renameSync(`${path}.part`, path);
    }
    const bytes = readFileSync(path);
    const zipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
    try {
      return {
        account: key.split("/")[1] ?? "",
        text: (zipped ? gunzipSync(bytes) : bytes).toString("utf8"),
      };
    } catch (error) {
      // The next try downloads it again.
      rmSync(path, { force: true });
      throw error;
    }
  });
};
