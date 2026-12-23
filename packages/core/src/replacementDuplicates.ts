/**
 * The songs an interrupted quality replacement left twice (docs/spec.md, "YT
 * Music" › Download quality › Left twice): before replacements recorded the
 * old file's deletion, a kill between the swap and the deletion left the old
 * file on disk, and a scan made it a second song (`505.mp3` and `505.m4a`).
 * Which Library files are such a pair, which Track and file each keeps, when
 * the check runs, and what it writes to the log.
 */

import { finishSteps } from "./buildSteps.ts";
import { qualityJobOf, qualityReplacementTarget } from "./qualityReplacement.ts";
import { normalizeSearchText } from "./search.ts";
import { musicVideoAudioTrack } from "./spotifyImport.ts";
import { RECORDING_LENGTH_TOLERANCE_MS } from "./sync.ts";
import type { YtDownloadJournalJob } from "./ytDownloads.ts";
import { ytDownloadsFromJournal } from "./ytDownloads.ts";

/** A Library file as the check sees it. */
export interface DuplicateCheckFile {
  /** Its Track: a higher id is a Track made later. */
  readonly id: number;
  readonly path: string;
  /** Core's `recordingKey`; null while the Library isn't keyed yet. */
  readonly recordingKey: string | null;
  readonly title: string;
  readonly artists: readonly string[];
  /** As its tags say it; 0 when unknown. */
  readonly durationMs: number;
  /** Whether its Track is starred. */
  readonly favorite: boolean;
  /** How many plays its Track has. */
  readonly plays: number;
  /** The playlists holding an entry of its Track (each once, in id order). */
  readonly playlists: readonly number[];
  /** Whether Wave downloaded its file (its Track has a YouTube Music video); absent is no. */
  readonly downloaded?: boolean;
  /** Its album tag; null or absent when it has none (a music video's download). */
  readonly album?: string | null;
}

/**
 * Two Tracks of one song a replacement left: [new], the Track the replacement
 * moved onto its new file (the older Track, with the song's history), and
 * [old], the Track a later scan made for the file it left behind.
 */
export interface ReplacementDuplicate<F extends DuplicateCheckFile = DuplicateCheckFile> {
  readonly old: F;
  readonly new: F;
}

/** An MP3 or an M4A: the only files a replacement makes. */
const replaceable = (file: DuplicateCheckFile): boolean => /\.(mp3|m4a)$/i.test(file.path);

const sameArtists = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length &&
  a.every((artist, i) => normalizeSearchText(artist) === normalizeSearchText(b[i] ?? ""));

/**
 * Whether [a] and [b] are one recording: the same recording key, or the same
 * title and artists (case, accents and punctuation aside) and lengths within 3 seconds.
 */
const sameRecording = (a: DuplicateSong, b: DuplicateSong): boolean =>
  (a.recordingKey !== null && a.recordingKey === b.recordingKey) ||
  (normalizeSearchText(a.title) === normalizeSearchText(b.title) &&
    sameArtists(a.artists, b.artists) &&
    Math.abs(a.durationMs - b.durationMs) <= RECORDING_LENGTH_TOLERANCE_MS);

/**
 * The pairs among [files] a replacement left: an MP3 and an M4A of the same
 * folder and name (what a replacement either way makes of a file, Core's
 * `qualityReplacementTarget`) that are one recording (`sameRecording`).
 * Whichever way the replacement went, the older Track is the one it moved onto
 * its new file, and the newer one a scan made of the file left behind, so the
 * current download settings do not matter.
 */
export const replacementDuplicates = <F extends DuplicateCheckFile>(
  files: readonly F[],
): ReplacementDuplicate<F>[] => {
  const byPath = new Map(files.filter(replaceable).map((file) => [file.path, file]));
  return files.filter(replaceable).flatMap((older) =>
    (["mp3", "youtube"] as const).flatMap((source) => {
      const { targetPath } = qualityReplacementTarget(older.path, source);
      const newer = targetPath === older.path ? undefined : byPath.get(targetPath);
      return newer === undefined || newer.id <= older.id || !sameRecording(older, newer)
        ? []
        : [{ old: newer, new: older }];
    }),
  );
};

/**
 * The bare-or-not Track that goes hands what it has to the one kept: its star
 * when the kept one has none, its plays, and its playlist entries (a playlist
 * holding both keeps the one added first, so no playlist names it twice).
 */
export interface DuplicateMerge {
  /** Star the kept Track: the one that goes is starred and it isn't. */
  readonly star: boolean;
  /** Move the plays of the Track that goes to the kept one. */
  readonly movePlays: boolean;
  /** Playlists whose entries of the Track that goes now name the kept one. */
  readonly repoint: readonly number[];
  /** Playlists already holding the kept Track: of both entries, the one added first stays. */
  readonly remove: readonly number[];
}

/**
 * What becomes of a pair: the Track [keep] keeps its favorites, plays and
 * playlist entries, takes [drop]'s ([merge], null when [drop] is bare) and
 * ends on the file at [path]; [drop] goes, and the file at [deleted] is
 * deleted. Or the pair is left as it is.
 */
export type DuplicateFix<F extends DuplicateCheckFile = DuplicateCheckFile> =
  | {
      readonly kind: "fix";
      readonly keep: F;
      readonly drop: F;
      readonly path: string;
      readonly deleted: string;
      readonly merge: DuplicateMerge | null;
    }
  /** Neither file is complete audio ([incomplete], old first): never delete what may be the only copy. */
  | {
      readonly kind: "leave";
      readonly reason: "incomplete";
      readonly incomplete: readonly string[];
    };

/** How long each file of a pair plays, read from its audio to its end; null when it can't be read. */
export interface DuplicateLengths {
  readonly old: number | null;
  readonly new: number | null;
}

const within = (a: number, b: number): boolean => Math.abs(a - b) <= RECORDING_LENGTH_TOLERANCE_MS;

/** Whether [file] reads as complete audio: it plays ([lengthMs]) to the length its tags say, or near it. */
const complete = (file: DuplicateCheckFile, lengthMs: number | null): boolean =>
  lengthMs !== null &&
  lengthMs > 0 &&
  (file.durationMs <= 0 || lengthMs >= file.durationMs - RECORDING_LENGTH_TOLERANCE_MS);

const hasHistory = (file: DuplicateCheckFile): boolean =>
  file.favorite || file.plays > 0 || file.playlists.length > 0;

/**
 * How [pair] goes back to one song, given how long each file plays
 * ([lengths]). The older Track (the replacement's, [pair.new]) stays and takes
 * the other's history. It ends on the new file when that is complete audio and
 * plays the song's full length (the old file's, within 3 seconds; its tags'
 * when the old file is cut short), else on the old file when that is complete.
 * With neither complete, the pair is left as it is.
 */
export const replacementDuplicateFix = <F extends DuplicateCheckFile>(
  pair: ReplacementDuplicate<F>,
  lengths: DuplicateLengths,
  kind: DuplicateKind = "replacement",
): DuplicateFix<F> => finishSteps(replacementDuplicateFixSteps(pair, lengths, kind));

/**
 * Why the check ran: once after the update that brought it, after an interrupted run, or at the
 * launch after new files came (a download landed, or a scan saved files).
 */
export type DuplicateCheckWhen = "update" | "interruptedRun" | "filesAdded";

const CHECKED = "done";

/**
 * When the check is due, as the phone keeps it ([stored], `storedDuplicateCheck`):
 * nothing kept is the update that brought it; once it ran, nothing until a
 * replacement run is interrupted.
 */
export const duplicateCheckDue = (stored: string | null): DuplicateCheckWhen | null =>
  stored === CHECKED
    ? null
    : stored === "interruptedRun" || stored === "filesAdded"
      ? stored
      : "update";

/** What the phone keeps for [due] (`duplicateCheckDue`): null once the check ran. */
export const storedDuplicateCheck = (due: DuplicateCheckWhen | null): string => due ?? CHECKED;

/**
 * Whether quality replacements in the journal's [jobs] are still on their way
 * (queued, downloading or saving): found at launch, the last run was
 * interrupted; the check waits until they're through.
 */
export const replacementsUnderway = (jobs: readonly YtDownloadJournalJob[]): boolean =>
  ytDownloadsFromJournal(jobs).jobs.some(
    ({ song, status }) =>
      qualityJobOf(song.videoId) !== null &&
      (status.kind === "queued" || status.kind === "downloading" || status.kind === "saving"),
  );

/** Where the check stands this launch (`duplicateCheckOpened`, `duplicateCheckStep`). */
export interface DuplicateCheck {
  /** Why it's due (kept on the phone), or null. */
  readonly due: DuplicateCheckWhen | null;
  /** Whether the launch scan finished: the check reads the Library it leaves. */
  readonly scanned: boolean;
  /** Whether the last journal read found replacements on their way; null before the launch's first. */
  readonly underway: boolean | null;
  /** The check running now, or null. */
  readonly running: DuplicateCheckWhen | null;
  /** Whether it ran this launch: at most once, and one that failed stays due for the next. */
  readonly checked: boolean;
}

/**
 * What the app tells the check: the launch scan finished, the journal was read, it ran, or new
 * files came into the Library (a download landed, or a scan saved files).
 */
export type DuplicateCheckEvent =
  | { readonly kind: "scanDone" }
  | { readonly kind: "filesAdded" }
  | { readonly kind: "journalRead"; readonly underway: boolean }
  | { readonly kind: "ran"; readonly ok: boolean };

/**
 * After an event: where the check stands, what to keep on the phone (null: as
 * it is), whether to run it now (and why), and whether to read the journal
 * first (nothing read it yet this launch).
 */
export interface DuplicateCheckStep {
  readonly check: DuplicateCheck;
  readonly store: string | null;
  readonly run: DuplicateCheckWhen | null;
  readonly readJournal: boolean;
}

/** The check as a launch finds it, from what the phone keeps ([stored]). */
export const duplicateCheckOpened = (stored: string | null): DuplicateCheck => ({
  due: duplicateCheckDue(stored),
  scanned: false,
  underway: null,
  running: null,
  checked: false,
});

/**
 * The check after [event]. Replacements on their way at the launch's first
 * journal read mean the last run was interrupted, which makes the check due
 * (unless the update's is). It runs when it's due, the launch scan is through,
 * no replacement is on its way and it hasn't run this launch; once it ran
 * without failing, it's due no more until another run is interrupted, however
 * many pairs it left alone. New files (a download landing, a scan saving files) make a check that
 * isn't due due at the next launch, never this one: more may still come.
 */
export const duplicateCheckStep = (
  check: DuplicateCheck,
  event: DuplicateCheckEvent,
): DuplicateCheckStep => {
  let next = check;
  let store: string | null = null;
  switch (event.kind) {
    case "scanDone":
      next = { ...check, scanned: true };
      break;
    case "journalRead":
      if (check.underway === null && event.underway && check.due !== "update") {
        next = { ...next, due: "interruptedRun" };
        store = storedDuplicateCheck("interruptedRun");
      }
      next = { ...next, underway: event.underway };
      break;
    case "filesAdded":
      if (check.due === null) {
        next = { ...check, due: "filesAdded", checked: true };
        store = storedDuplicateCheck("filesAdded");
      }
      break;
    case "ran":
      next = { ...check, running: null };
      if (event.ok && check.due === check.running) {
        next = { ...next, due: null };
        store = storedDuplicateCheck(null);
      }
      break;
  }
  const ready = next.due !== null && next.scanned && next.running === null && !next.checked;
  if (ready && next.underway === false) {
    const run = next.due;
    return { check: { ...next, running: run, checked: true }, store, run, readJournal: false };
  }
  return {
    check: next,
    store,
    run: null,
    readJournal: ready && next.underway === null && event.kind === "scanDone",
  };
};

/** What became of a pair: its fix, or left because the Library changed while it was checked. */
export type DuplicateOutcome =
  DuplicateFix | { readonly kind: "leave"; readonly reason: "changed" };

const WHEN: Record<DuplicateCheckWhen, string> = {
  update: "after the update",
  interruptedRun: "after an interrupted replacement run",
  filesAdded: "after new files",
};

// not UI text: the app log's line
const outcomeLine = (pair: ReplacementDuplicate, outcome: DuplicateOutcome): string => {
  const song = `"${pair.old.title}"`;
  const files = `(${pair.old.path}, ${pair.new.path})`;
  if (outcome.kind === "fix")
    return `${song} back to one song: its Track keeps its favorites, plays and playlist entries on ${outcome.path}${outcome.merge === null ? "" : " and takes the second song's"}; the second song went and ${outcome.deleted} was deleted`;
  switch (outcome.reason) {
    case "incomplete":
      return `${song} left twice: ${outcome.incomplete.join(" and ")} ${outcome.incomplete.length === 1 ? "isn't" : "aren't"} complete audio ${files}`;
    case "changed":
      return `${song} left twice: the Library changed while it was checked ${files}`;
  }
};

/**
 * Which pairs a log block is about: those a replacement left, songs downloaded again, or music
 * videos the Library has on an album.
 */
export type DuplicateKind = "replacement" | "download" | "albumVersion";

// not UI text: the app log's lines
const HEADING: Record<DuplicateKind, string> = {
  replacement: "Songs a replacement left twice",
  download: "Songs downloaded again though the Library had them",
  albumVersion: "Music videos the Library has on an album",
};

/**
 * What the check that ran [when] writes to the log (tag `WaveDownloads`):
 * how many pairs it found, fixed and left alone, then a line per song it
 * changed or left. [kind] says which pairs ([DuplicateKind]); replacements' by default.
 */
// not UI text: the app log's lines
export const replacementDuplicateLines = (
  when: DuplicateCheckWhen,
  outcomes: readonly { readonly pair: ReplacementDuplicate; readonly outcome: DuplicateOutcome }[],
  kind: DuplicateKind = "replacement",
): string[] => finishSteps(replacementDuplicateLinesSteps(when, outcomes, kind));

/** Pair indexing and detection can give up the thread between every file. */
export function* replacementDuplicatesSteps<F extends DuplicateCheckFile>(
  files: readonly F[],
): Generator<void, ReplacementDuplicate<F>[]> {
  const byPath = new Map<string, F>();
  for (const file of files) {
    if (replaceable(file)) byPath.set(file.path, file);
    yield;
  }
  const pairs: ReplacementDuplicate<F>[] = [];
  for (const older of files) {
    if (replaceable(older))
      for (const source of ["mp3", "youtube"] as const) {
        const { targetPath } = qualityReplacementTarget(older.path, source);
        const newer = targetPath === older.path ? undefined : byPath.get(targetPath);
        if (newer !== undefined && newer.id > older.id && sameRecording(older, newer))
          pairs.push({ old: newer, new: older });
      }
    yield;
  }
  return pairs;
}

/** History membership can be large; index and classify one playlist per step. */
export function* replacementDuplicateFixSteps<F extends DuplicateCheckFile>(
  pair: ReplacementDuplicate<F>,
  lengths: DuplicateLengths,
  kind: DuplicateKind = "replacement",
): Generator<void, DuplicateFix<F>> {
  // A music video gives way to its album's Track only when that plays complete: the video's file
  // is another take (its intro, its edit), so it never stands in for the album's.
  if (kind === "albumVersion" && !complete(pair.new, lengths.new))
    return { kind: "leave", reason: "incomplete", incomplete: [pair.new.path] };
  const oldComplete = complete(pair.old, lengths.old);
  const songLength = oldComplete ? (lengths.old ?? 0) : pair.old.durationMs;
  // A song downloaded again stays on the owner's file whenever that is complete, and a music video's
  // album Track on its own: a download that plays longer or shorter is never a reason to delete it.
  const onNew =
    complete(pair.new, lengths.new) &&
    (kind !== "replacement" || songLength <= 0 || within(lengths.new ?? 0, songLength));
  if (!onNew && !oldComplete)
    return { kind: "leave", reason: "incomplete", incomplete: [pair.old.path, pair.new.path] };
  let merge: DuplicateMerge | null = null;
  if (hasHistory(pair.old)) {
    const kept = new Set<number>();
    for (const id of pair.new.playlists) {
      kept.add(id);
      yield;
    }
    const repoint: number[] = [],
      remove: number[] = [];
    for (const id of pair.old.playlists) {
      (kept.has(id) ? remove : repoint).push(id);
      yield;
    }
    merge = {
      star: pair.old.favorite && !pair.new.favorite,
      movePlays: pair.old.plays > 0,
      repoint,
      remove,
    };
  }
  return {
    kind: "fix",
    keep: pair.new,
    drop: pair.old,
    path: onNew ? pair.new.path : pair.old.path,
    deleted: onNew ? pair.old.path : pair.new.path,
    merge,
  };
}

/** Count and format one outcome per step, retaining summary and song order. */
export function* replacementDuplicateLinesSteps(
  when: DuplicateCheckWhen,
  outcomes: readonly { readonly pair: ReplacementDuplicate; readonly outcome: DuplicateOutcome }[],
  kind: DuplicateKind = "replacement",
): Generator<void, string[]> {
  let fixed = 0;
  const lines: string[] = [];
  for (const { pair, outcome } of outcomes) {
    if (outcome.kind === "fix") fixed++;
    lines.push(outcomeLine(pair, outcome));
    yield;
  }
  const pairs = `${outcomes.length} ${outcomes.length === 1 ? "pair" : "pairs"}`;
  const result = [
    `${HEADING[kind]}, checked ${WHEN[when]}: ${pairs} found, ${fixed} fixed, ${outcomes.length - fixed} left alone`,
  ];
  for (const line of lines) {
    result.push(line);
    yield;
  }
  return result;
}

/** The Tracks [taken]'s pairs hold: a later kind of pair leaves them to theirs. */
const takenIds = (taken: readonly ReplacementDuplicate[]): Set<number> =>
  new Set(taken.flatMap((pair) => [pair.old.id, pair.new.id]));

const playableKey = (file: DuplicateCheckFile): string =>
  `${normalizeSearchText(file.title)}|${file.artists.map(normalizeSearchText).join("|")}`;

/**
 * The songs Wave downloaded though the Library already had them (docs/spec.md, "YT Music" ›
 * Download quality › Downloaded again): an import that compared a playlist with a Library still
 * being scanned queued songs whose files the scan hadn't reached yet. Each pair is a Track Wave
 * downloaded ([old], newer) and the Track of the file the owner had ([new], older, not a
 * download), one recording (`sameRecording`), on different files. Only a song with exactly one
 * of each is paired, so two copies the owner keeps on purpose are left alone; so is a Track
 * already in one of [taken]'s pairs (the replacement pairs, fixed their own way). The pair goes
 * back to one song as a replacement's does (`replacementDuplicateFix`): the owner's Track stays
 * on its own file when that is complete audio, else on the download.
 */
export const downloadDuplicates = <F extends DuplicateCheckFile>(
  files: readonly F[],
  taken: readonly ReplacementDuplicate<F>[] = [],
): ReplacementDuplicate<F>[] => finishSteps(downloadDuplicatesSteps(files, taken));

/** [downloadDuplicates], giving up the thread between every file. */
export function* downloadDuplicatesSteps<F extends DuplicateCheckFile>(
  files: readonly F[],
  taken: readonly ReplacementDuplicate<F>[] = [],
): Generator<void, ReplacementDuplicate<F>[]> {
  const skip = takenIds(taken);
  // Each file under its recording key and under its title and artists: a pair shares either.
  const byKey = new Map<string, F[]>();
  const byName = new Map<string, F[]>();
  const add = (index: Map<string, F[]>, key: string, file: F) => {
    const list = index.get(key);
    if (list === undefined) index.set(key, [file]);
    else list.push(file);
  };
  for (const file of files) {
    if (!skip.has(file.id)) {
      if (file.recordingKey !== null) add(byKey, file.recordingKey, file);
      add(byName, playableKey(file), file);
    }
    yield;
  }
  const pairs: ReplacementDuplicate<F>[] = [];
  for (const download of files) {
    if (download.downloaded === true && !skip.has(download.id)) {
      const near = new Map<number, F>();
      for (const file of [
        ...(download.recordingKey === null ? [] : (byKey.get(download.recordingKey) ?? [])),
        ...(byName.get(playableKey(download)) ?? []),
      ])
        if (file.path !== download.path && sameRecording(download, file)) near.set(file.id, file);
      const others = [...near.values()];
      const owners = others.filter((file) => file.downloaded !== true);
      const original = owners[0];
      if (
        others.length === 1 &&
        original !== undefined &&
        original.id < download.id &&
        !skip.has(original.id)
      ) {
        pairs.push({ old: download, new: original });
        skip.add(original.id);
        skip.add(download.id);
      }
    }
    yield;
  }
  return pairs;
}

/** What a song is compared by, once its file may be gone. */
export type DuplicateSong = Pick<
  DuplicateCheckFile,
  "title" | "artists" | "durationMs" | "album" | "recordingKey"
>;

const hasAlbum = (file: DuplicateSong): boolean => (file.album ?? "").trim() !== "";

/** [file] as `musicVideoAudioTrack` reads a song: its title, artists, length and album. */
const asSong = <F extends DuplicateSong>(file: F) => ({
  file,
  title: file.title,
  artists: file.artists,
  durationMs: file.durationMs > 0 ? file.durationMs : null,
  album: file.album ?? null,
});

/**
 * Whether the check could have merged the song [gone] into [kept]: one recording by the rules its
 * pairs are found by (`sameRecording`, or a music video and its album's song). It says they can
 * be one song, never that they were merged: the store's repair asks for a merge's traces too.
 */
export const couldHaveMerged = (gone: DuplicateSong, kept: DuplicateSong): boolean =>
  sameRecording(gone, kept) ||
  (!hasAlbum(gone) &&
    hasAlbum(kept) &&
    musicVideoAudioTrack(asSong(gone), [asSong(kept)]) !== null);

/**
 * The music videos Wave downloaded that the Library also has on an album (docs/spec.md, "YT
 * Music" › Download quality › On an album): a download with no album is a video's (a song's
 * download takes its album page's), and its pair is the one Track with an album that is its
 * recording by the rules a music video's audio track is found by (Core's `musicVideoAudioTrack`:
 * its music video note set aside, the video up to 3 seconds shorter or 60 seconds longer, the
 * same edition notes). Each pair is the video's Track ([old]) and the album's ([new]), whichever
 * is newer; a video two album Tracks could be is left alone, and so is a Track in one of
 * [taken]'s pairs. The album's Track stays on its own file (`replacementDuplicateFix` with the
 * `albumVersion` kind).
 */
export const albumVersionDuplicates = <F extends DuplicateCheckFile>(
  files: readonly F[],
  taken: readonly ReplacementDuplicate<F>[] = [],
): ReplacementDuplicate<F>[] => finishSteps(albumVersionDuplicatesSteps(files, taken));

/** [albumVersionDuplicates], giving up the thread between every file. */
export function* albumVersionDuplicatesSteps<F extends DuplicateCheckFile>(
  files: readonly F[],
  taken: readonly ReplacementDuplicate<F>[] = [],
): Generator<void, ReplacementDuplicate<F>[]> {
  const skip = takenIds(taken);
  // Album Tracks under their main artist: a video's recording credits it.
  const byArtist = new Map<string, ReturnType<typeof asSong<F>>[]>();
  for (const file of files) {
    if (hasAlbum(file) && !skip.has(file.id))
      for (const artist of file.artists) {
        const key = normalizeSearchText(artist);
        const list = byArtist.get(key);
        if (list === undefined) byArtist.set(key, [asSong(file)]);
        else list.push(asSong(file));
      }
    yield;
  }
  const pairs: ReplacementDuplicate<F>[] = [];
  for (const video of files) {
    if (video.downloaded === true && !hasAlbum(video) && !skip.has(video.id)) {
      const candidates = new Map<number, ReturnType<typeof asSong<F>>>();
      for (const artist of video.artists)
        for (const song of byArtist.get(normalizeSearchText(artist)) ?? [])
          if (song.file.path !== video.path && !skip.has(song.file.id))
            candidates.set(song.file.id, song);
      const seen = asSong(video);
      const matches = [...candidates.values()].filter(
        (song) => musicVideoAudioTrack(seen, [song]) !== null,
      );
      const album = matches[0]?.file;
      if (matches.length === 1 && album !== undefined) {
        pairs.push({ old: video, new: album });
        skip.add(video.id);
        skip.add(album.id);
      }
    }
    yield;
  }
  return pairs;
}
