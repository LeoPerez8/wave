/**
 * What the publish script writes to R2 and the service reads back:
 *
 *   assets/<sha256 hex>                         a bundle or asset, by its content
 *   updates/<channel>/<runtime>/<id>.json       a published update (StoredUpdate)
 *   updates/<channel>/<runtime>/latest.json     { updateId }: what that channel's phones get
 *   notes/<channel>/<version>.json              a release's notes (ReleaseNotes)
 *   notes/<channel>.json                        NotesHistory: all of the channel's notes at once
 *   notes/<channel>.answer.json                 that history as GET /v1/notes answers it
 *   updates/<channel>/history.json              HistoryEntry[], newest first: what R2 still keeps
 *   apks/<channel>/latest.json                  SignedApk: the channel's newest APK
 *
 * Moving `latest.json` is the only step that changes what phones receive, so a publish writes it
 * after everything that update needs (release.ts).
 */

/** The Worker's address, which a signed manifest's asset URLs name. app.config.ts asks it too. */
export const UPDATES_ORIGIN = "https://wave-updates.leonardolp2424.workers.dev";

export const CHANNELS = ["ti", "main"] as const;
export type Channel = (typeof CHANNELS)[number];

export const isChannel = (value: string): value is Channel =>
  (CHANNELS as readonly string[]).includes(value);

export const assetKey = (key: string): string => `assets/${key}`;
export const updateKey = (channel: Channel, runtimeVersion: string, id: string): string =>
  `updates/${channel}/${encodeURIComponent(runtimeVersion)}/${id}.json`;
export const latestKey = (channel: Channel, runtimeVersion: string): string =>
  `updates/${channel}/${encodeURIComponent(runtimeVersion)}/latest.json`;
export const historyKey = (channel: Channel): string => `updates/${channel}/history.json`;

/** How many updates R2 keeps per channel. Older ones can't be promoted any more. */
export const KEPT_UPDATES = 10;

/** One line of a channel's history. wrangler can't list a bucket, so this is the listing. */
export interface HistoryEntry {
  readonly id: string;
  /** The release's version, which is how the owner names an update to promote. */
  readonly version: string;
  readonly runtimeVersion: string;
  readonly createdAt: string;
  /** The files it needs, by their name in R2. */
  readonly assetKeys: readonly string[];
}

export const latestApkKey = (channel: Channel): string => `apks/${channel}/latest.json`;

/** A channel's newest APK. The APK itself stays on its GitHub Release. */
export interface LatestApk {
  readonly version: string;
  /** Its native side (`scripts/ci/repack.ts`'s key): phones on another one have this to install. */
  readonly runtimeVersion: string;
  readonly url: string;
  readonly size: number;
  /** Hex of the file's SHA-256, which the phone checks before it installs. */
  readonly sha256: string;
}

/**
 * A channel's newest APK as R2 holds it. The metadata is `LatestApk` and its channel, as text, as
 * the signature covers those exact bytes and the Worker has no key.
 */
export interface SignedApk {
  readonly metadata: string;
  /** Base64 of the RSA-SHA256 signature, by the key whose certificate ships in the APK. */
  readonly signature: string;
}

export const notesPrefix = (channel: Channel): string => `notes/${channel}/`;
export const notesKey = (channel: Channel, version: string): string =>
  `${notesPrefix(channel)}${version}.json`;

/**
 * The channel's notes in one file, which `GET /v1/notes` answers from in one read. Publishing notes
 * keeps it current; the service builds it from the notes files when it's absent (README.md).
 */
export const notesHistoryKey = (channel: Channel): string => `notes/${channel}.json`;

/** One release in the notes history, as `GET /v1/notes` answers it. */
export interface NotedRelease {
  readonly version: string;
  /** When its notes were published, in ISO 8601 UTC. */
  readonly date: string;
  readonly notes: ReleaseNotes;
}

/** In no particular order: `notesAnswer` sorts it once, when notes are published. */
export type NotesHistory = readonly NotedRelease[];

/**
 * The channel's `GET /v1/notes` answer for its whole history, which publishing notes writes beside
 * the history. The Worker sends it as it is, or reads its first `NOTES_WINDOW` bytes, so what an ask
 * costs doesn't grow with the history (README.md, Notes).
 */
export const notesAnswerKey = (channel: Channel): string => `notes/${channel}.answer.json`;

/**
 * How many bytes of the answer the Worker reads for an ask that isn't the whole history: What's
 * New's newest releases, about 180 at today's length. An older release isn't in such an answer.
 * Its size bounds what an ask costs (#2335), so it doesn't grow with the history.
 */
export const NOTES_WINDOW = 64 * 1024;

/**
 * The most bytes a release takes in the answer: half the window, so the newest release, which What's
 * New asks for, is always whole in it. A release past it keeps its first lines of each section.
 */
export const RELEASE_LINE_MAX = NOTES_WINDOW / 2;

/**
 * A version's place on the sequence both channels share: `@wave/core`'s `versionOrder`, here as
 * the scripts that publish notes run with no install (the tests check the two agree). Null for
 * anything that isn't a release's version.
 */
export const releaseOrder = (version: string): number | null => {
  const match = /^(\d+)\.(\d{1,2})\.(\d{1,2})(?:-ti)?$/.exec(version);
  return match ? Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]) : null;
};

/**
 * The answer for [history]: its releases newest first, one per line, each line a release's JSON
 * starting with its version. A reader of the first bytes knows each complete line by its newline
 * and its version without parsing it. A version that isn't a release's is left out, as the
 * service never answered one.
 */
export const notesAnswer = (history: NotesHistory): string => {
  const lines = history
    .map((release) => ({ order: releaseOrder(release.version), release }))
    .filter(({ order }) => order !== null)
    .toSorted((a, b) => (b.order ?? 0) - (a.order ?? 0))
    .map(({ release }) => releaseLine(release));
  return `{"releases":[\n${lines.join(",\n")}\n]}\n`;
};

const fitsTheWindow = (line: string) => new TextEncoder().encode(line).length <= RELEASE_LINE_MAX;

/** [release]'s line in the answer: within `RELEASE_LINE_MAX` bytes, keeping the most lines it can. */
const releaseLine = ({ version, date, notes }: NotedRelease): string => {
  const lineWith = (kept: number) => {
    const cut = ({ new: added, fixes }: NoteSections) => ({
      new: added.slice(0, kept),
      fixes: fixes.slice(0, kept),
    });
    return JSON.stringify({
      version,
      date,
      notes: { en: cut(notes.en), "pt-BR": cut(notes["pt-BR"]) },
    });
  };
  const all = Math.max(
    ...Object.values(notes).flatMap(({ new: added, fixes }) => [added.length, fixes.length]),
  );
  if (fitsTheWindow(lineWith(all))) return lineWith(all);
  // The most lines a section keeps, found by halving: a line grows with each line kept.
  let low = 0;
  let high = all;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fitsTheWindow(lineWith(middle))) low = middle;
    else high = middle - 1;
  }
  return lineWith(low);
};

/** [history] with [release] in it, in place of any earlier notes of its version. */
export const withRelease = (history: NotesHistory, release: NotedRelease): NotesHistory => [
  ...history.filter(({ version }) => version !== release.version),
  release,
];

/** A release's notes in one language, one line per PR. */
export interface NoteSections {
  readonly new: readonly string[];
  readonly fixes: readonly string[];
}

/** A release's notes as R2 holds them (`scripts/ci/localized-notes.ts` builds them). */
export interface ReleaseNotes {
  readonly en: NoteSections;
  readonly "pt-BR": NoteSections;
}

export interface StoredAsset {
  /** Base64url of the file's SHA-256, which expo-updates checks after downloading it. */
  readonly hash: string;
  /** Hex of the same SHA-256: its name in R2 and in the asset's URL. */
  readonly key: string;
  readonly contentType: string;
  readonly fileExtension: string;
}

/** An update as R2 holds it: its manifest, less the asset URLs, which depend on the Worker's. */
export interface StoredUpdate {
  readonly id: string;
  readonly createdAt: string;
  readonly runtimeVersion: string;
  readonly launchAsset: StoredAsset;
  readonly assets: readonly StoredAsset[];
  readonly metadata: Record<string, string>;
  readonly extra: { readonly expoClient: Record<string, unknown> };
  readonly signed: SignedManifest;
  /**
   * The export it was published from, which a rollback checks against the release's provenance
   * record (promote.ts). Absent on updates published before records. Never in the manifest.
   */
  readonly exported?: ExportedFiles;
}

/** An `expo export` folder as the release gate digests it (docs/release-provenance.md). */
export interface ExportedFiles {
  /** Each file's hex SHA-256, by its path in the folder. */
  readonly files: Readonly<Record<string, string>>;
  /** The text of its expo-config.json, the app config phones read under the update. */
  readonly config: string | null;
}

/**
 * The manifest as phones receive it. The signature covers these exact bytes, asset URLs included,
 * and the Worker has no key, so it serves them as they are.
 */
export interface SignedManifest {
  readonly manifest: string;
  /** The value of the manifest part's `expo-signature` header. */
  readonly signature: string;
}

export interface LatestUpdate {
  readonly updateId: string;
}
