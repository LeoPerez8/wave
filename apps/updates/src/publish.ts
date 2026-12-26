/**
 * Turns `expo export`'s output into a published update: its files, then the update itself
 * (release.ts), so a failure part way leaves phones on the previous update.
 */

import { createHash, createPrivateKey, createSign } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  type Channel,
  type ExportedFiles,
  type LatestApk,
  type ReleaseNotes,
  type SignedApk,
  type StoredAsset,
  assetKey,
  latestApkKey,
  notesAnswer,
  notesAnswerKey,
  notesHistoryKey,
  notesKey,
  notesPrefix,
  withRelease,
  type NotedRelease,
  type NotesHistory,
} from "./layout.ts";
import { type UpdateBucket, readHistory, releaseUpdate } from "./release.ts";

const CONTENT_TYPES: Record<string, string> = {
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  json: "application/json",
  otf: "font/otf",
  png: "image/png",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  webp: "image/webp",
};

interface ExportMetadata {
  readonly fileMetadata: {
    readonly android?: {
      readonly bundle: string;
      readonly assets: readonly { readonly path: string; readonly ext: string }[];
    };
  };
}

export interface PublishOptions extends UpdateBucket {
  readonly pending?: boolean;
  /** `expo export --platform android`'s output folder. */
  readonly dir: string;
  readonly channel: Channel;
  readonly runtimeVersion: string;
  /** `expo config --type public`: under an update, Constants.expoConfig is this. */
  readonly appConfig: Record<string, unknown>;
  /** The private key's PEM. An invalid one throws before anything is uploaded. */
  readonly signingKey: string;
  /** Where phones reach the Worker. */
  readonly origin?: string;
  /**
   * The date the release's record gives its update (docs/release-provenance.md, Update dates):
   * a promoted update has its ti release's. Without one, the update is dated now.
   */
  readonly recordedDate?: string;
  readonly now?: () => number;
  readonly newId?: () => string;
}

/** What the notes are read from and written to: R2 through wrangler, memory in the tests. */
type NotesBucket = Pick<PublishOptions, "put" | "read">;

const utf8 = (text: string) => new TextEncoder().encode(text);

/** Stores [history] as the channel's notes history, then the answer the service sends from it. */
const storeNotesHistory = async (
  put: NotesBucket["put"],
  channel: Channel,
  history: NotesHistory,
) => {
  await put(notesHistoryKey(channel), utf8(JSON.stringify(history)), "application/json");
  await put(notesAnswerKey(channel), utf8(notesAnswer(history)), "application/json");
};

/**
 * Publishes a release's notes, unless the release lists no PR, and adds them to the channel's
 * notes history and the answer the service sends from it. Answers whether it did. With no history
 * yet it writes neither: one with this release alone would hide the others, so
 * `scripts/notes-answer.ts` builds it from every notes file instead (`rebuildNotesHistory`).
 */
export const publishNotes = async ({
  channel,
  version,
  notes,
  put,
  read,
  now = () => new Date(),
}: NotesBucket & {
  readonly channel: Channel;
  readonly version: string;
  readonly notes: ReleaseNotes;
  readonly now?: () => Date;
}): Promise<boolean> => {
  if (notes.en.new.length === 0 && notes.en.fixes.length === 0) return false;
  await put(notesKey(channel, version), utf8(JSON.stringify(notes)), "application/json");
  const stored = await read(notesHistoryKey(channel));
  if (stored === null) return true;
  const history = withRelease(JSON.parse(stored) as NotesHistory, {
    version,
    date: now().toISOString(),
    notes,
  });
  await storeNotesHistory(put, channel, history);
  return true;
};

/** The answer the service sends from the channel's history, written again. False with no history. */
export const publishNotesAnswer = async ({
  channel,
  put,
  read,
}: NotesBucket & {
  readonly channel: Channel;
}): Promise<boolean> => {
  const stored = await read(notesHistoryKey(channel));
  if (stored === null) return false;
  const answer = notesAnswer(JSON.parse(stored) as NotesHistory);
  await put(notesAnswerKey(channel), utf8(answer), "application/json");
  return true;
};

/** A notes file in the bucket, and when it was written. */
export interface ListedNotes {
  readonly key: string;
  readonly uploaded: Date;
}

/**
 * The channel's notes history built again from its notes files, each dated by its upload, and
 * stored with its answer. A read per release, so a script does it, never the service. Answers how
 * many releases it holds.
 */
export const rebuildNotesHistory = async ({
  channel,
  list,
  put,
  read,
}: NotesBucket & {
  readonly channel: Channel;
  /** Every key under the prefix, past any page of the listing. */
  readonly list: (prefix: string) => Promise<readonly ListedNotes[]>;
}): Promise<number> => {
  const prefix = notesPrefix(channel);
  const history: NotedRelease[] = [];
  for (const { key, uploaded } of await list(prefix)) {
    const notes = await read(key);
    if (notes === null) continue;
    history.push({
      version: key.slice(prefix.length, -".json".length),
      date: uploaded.toISOString(),
      notes: JSON.parse(notes) as ReleaseNotes,
    });
  }
  await storeNotesHistory(put, channel, history);
  return history.length;
};

/** A version whose run tagged it but never published it, with the notes its run built. */
export interface EarlierRelease {
  readonly version: string;
  /** When its run tagged it, in ISO 8601 UTC: its date in Version History. */
  readonly date: string;
  readonly notes: ReleaseNotes;
}

/**
 * Publishes the notes of versions that never published, each as its own release dated by its
 * tag, so Version History keeps their lines. A version that already has notes keeps them and
 * their date. Answers the versions it published.
 */
export const publishEarlierNotes = async ({
  channel,
  releases,
  put,
  read,
}: NotesBucket & {
  readonly channel: Channel;
  readonly releases: readonly EarlierRelease[];
}): Promise<string[]> => {
  const published: string[] = [];
  for (const { version, date, notes } of releases) {
    if ((await read(notesKey(channel, version))) !== null) continue;
    if (await publishNotes({ channel, version, notes, put, read, now: () => new Date(date) }))
      published.push(version);
  }
  return published;
};

/**
 * Makes `apk` what the channel's phones are told of, signed like an update: phones install nothing
 * else. Throws on a bad key or on an APK they wouldn't download.
 */
export const publishLatestApk = async ({
  channel,
  apk,
  signingKey,
  put,
}: {
  readonly channel: Channel;
  readonly apk: LatestApk;
  /** The private key's PEM. */
  readonly signingKey: string;
  readonly put: PublishOptions["put"];
}): Promise<void> => {
  if (!apk.url.startsWith("https://")) throw new Error(`Not an https address: ${apk.url}`);
  if (!(apk.size > 0)) throw new Error(`Not an APK's size: ${apk.size}`);
  if (apk.runtimeVersion === "") throw new Error("No runtime version");
  if (!/^[0-9a-f]{64}$/.test(apk.sha256)) throw new Error(`Not a SHA-256: ${apk.sha256}`);
  const metadata = JSON.stringify({ ...apk, channel });
  const signature = createSign("RSA-SHA256")
    .update(metadata, "utf8")
    .sign(createPrivateKey(signingKey), "base64");
  const signed: SignedApk = { metadata, signature };
  const data = new TextEncoder().encode(JSON.stringify(signed));
  await put(latestApkKey(channel), data, "application/json");
};

/** Every file of the export by its path, and its app config, for a later rollback's check. */
const exportedFiles = (dir: string): ExportedFiles => {
  const paths = (prefix: string): string[] =>
    readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? paths(`${prefix}${entry.name}/`) : [`${prefix}${entry.name}`],
    );
  const files = Object.fromEntries(
    paths("").map((path) => [
      path,
      createHash("sha256")
        .update(readFileSync(join(dir, path)))
        .digest("hex"),
    ]),
  );
  const config = existsSync(join(dir, "expo-config.json"))
    ? readFileSync(join(dir, "expo-config.json"), "utf8")
    : null;
  return { files, config };
};

/**
 * When the update is dated. expo-updates takes the later date, not the higher version, so a
 * promoted update keeps its ti release's date, and newer ti updates stay ahead of it. Phones on
 * main must still take it, so it goes a millisecond past main's newest when that is dated later.
 */
const updateDate = async (
  bucket: UpdateBucket,
  {
    channel,
    recordedDate,
    now,
  }: { channel: Channel; recordedDate: string | undefined; now: () => number },
): Promise<string> => {
  if (recordedDate === undefined) return new Date(now()).toISOString();
  const recorded = Date.parse(recordedDate);
  if (Number.isNaN(recorded)) throw new Error(`Not a date: ${recordedDate}`);
  const held = channel === "main" ? await readHistory(bucket, channel) : [];
  const afterHeld = held.map(({ createdAt }) => Date.parse(createdAt) + 1);
  return new Date(Math.max(recorded, ...afterHeld)).toISOString();
};

/** Publishes the update and answers its id. */
export const publishUpdate = async ({
  dir,
  channel,
  runtimeVersion,
  appConfig,
  signingKey,
  origin,
  recordedDate,
  now = Date.now,
  newId = () => crypto.randomUUID(),
  pending,
  ...bucket
}: PublishOptions): Promise<string> => {
  const privateKey = createPrivateKey(signingKey);
  const metadata = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8")) as ExportMetadata;
  const android = metadata.fileMetadata.android;
  if (!android) throw new Error("The export has no Android bundle.");
  const createdAt = await updateDate(bucket, { channel, recordedDate, now });

  const upload = async (
    path: string,
    contentType: string,
    fileExtension: string,
  ): Promise<StoredAsset> => {
    const data = readFileSync(join(dir, path));
    const sha256 = createHash("sha256").update(data);
    const key = sha256.copy().digest("hex");
    await bucket.put(assetKey(key), data, contentType);
    return { hash: sha256.digest("base64url"), key, contentType, fileExtension };
  };

  const launchAsset = await upload(android.bundle, "application/javascript", ".bundle");
  const assets: StoredAsset[] = [];
  for (const { path, ext } of android.assets) {
    assets.push(await upload(path, CONTENT_TYPES[ext] ?? "application/octet-stream", `.${ext}`));
  }

  const id = newId();
  const update = {
    id,
    createdAt,
    runtimeVersion,
    launchAsset,
    assets,
    metadata: {},
    extra: { expoClient: { ...appConfig, runtimeVersion } },
    exported: exportedFiles(dir),
  };
  await releaseUpdate(bucket, channel, update, { signingKey: privateKey, origin }, pending);
  return id;
};
