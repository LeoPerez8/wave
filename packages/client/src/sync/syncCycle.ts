/**
 * One sync with the Wave account (docs/spec.md, "Wave account and sync"):
 * pull what changed on the account, bring the song list up to date, push
 * what changed here in batches the service takes, and pull again after a
 * push. The store does the translating and the merging (`db/syncRows.ts`);
 * this drives it through the service. Kept free of Expo and React Native so
 * the store tests run it against a fake service (`testSyncService.ts`).
 */
import {
  finishSteps,
  pushBatches,
  pushBody,
  readPullMembership,
  readPullPage,
  readPushAnswer,
  refusalEndsMembership,
  type CollaborationResult,
  type SliceResult,
  type SyncPullPage,
  type SyncLook,
  type SyncPushAnswer,
  type SyncTables,
} from "@wave/core";

import {
  applyMembership,
  makePrivateCopy,
  selectCollaborations,
  selectMemberPlaylists,
} from "../db/collaborations.ts";
import { claimAccountSongsSteps } from "../db/claimAccountSongs.ts";
import type { CreditSplits } from "../db/credits.ts";
import type { LibraryDatabase } from "../db/database.ts";
import {
  keepPulledPlaylistTimelineHidden,
  keepPulledPlaylistTimelineRecord,
  keepPlaylistTimelineCursor,
  markPlaylistTimelineActionPushed,
  markPlaylistTimelineHiddenPushed,
  selectPlaylistTimelineCursor,
  selectPlaylistTimelineHidden,
  selectPlaylistTimelineRecords,
  type StoredTimelineRecord,
  type StoredTimelineSong,
} from "../db/playlistTimeline.ts";
import * as dbSchema from "../db/schema.ts";
import { joinMovedStars } from "../db/duplicateSongs.ts";
import { syncMissingSongsSteps } from "../db/missingSongs.ts";
import { linkPlaylistItemSongsSteps } from "../db/playlistItemSongs.ts";
import { linksWaiting } from "../db/waitingItems.ts";
import { keepReceivedInvites } from "../db/receivedInvites.ts";
import { settleSongList, songListDue } from "../db/songListRevision.ts";
import { playerColourStamp, stampInheritedPlayerColours } from "../db/sync.ts";
import { linkSongsSteps } from "../db/songs.ts";
import {
  applyPendingSteps,
  applyPlaylistPage,
  applyPulledPageSteps,
  joinAccount,
  markPushedSteps,
  hasUnpushed,
  planSongsSteps,
  pushMarkKey,
  selectJoinedAccount,
  selectSyncCursor,
  selectUnpushedPlaylist,
  selectUnpushedSteps,
  type SyncLookFields,
  type PulledChanges,
  type PushMark,
  type UnpushedRows,
} from "../db/syncRows.ts";
import { eq } from "drizzle-orm";
import type { CollaborationService } from "./collaborationService.ts";

/** Sends a push or a pull with the session (`WaveAccount.request`). */
export interface SyncTransport {
  readonly request: (
    method: "GET" | "POST" | "PUT",
    path: string,
    body: string | null,
  ) => Promise<{ readonly status: number; readonly body: string }>;
}

/** The synced preferences' values, which live outside the store (the key-value store). */
export interface SyncPreferences {
  /** Only on phones whose Now Playing background still comes from the old page tint. */
  readonly inheritedPlayerColours?: {
    readonly cursor: () => string | null;
    readonly advance: (cursor: string) => void;
    readonly finish: () => void;
  };
  /** What the key-value store holds for [key] (null: nothing, its default). */
  readonly value: (key: string) => string | null;
  /** Applies a value from the account: stored and shown at once, not stamped as a change made here. */
  readonly apply: (key: string, value: string | null) => void;
}

export type { SyncLookFields };

/**
 * The saved Looks (docs/spec.md, Looks), which live outside the store (the key-value store);
 * the store keeps when each changed (`stampLook`).
 */
export interface SyncLooks {
  /** The saved Look [id] as this phone keeps it (null: not kept). */
  readonly look: (id: string) => SyncLookFields | null;
  /** Applies Looks from the account, a tombstone deleting: kept at once, not stamped as changes made here. */
  readonly apply: (looks: readonly SyncLook[]) => void;
  /**
   * The account refused a push for publishing past its limit (`maxPublishedLooks`): the phone
   * unpublishes the Looks [ids] that push would have published (not ones the account has
   * published already), and says so. The sync stops there; the
   * change goes up with the next.
   */
  readonly publishRefused?: (ids: readonly string[]) => void;
}

export interface SyncCycleInput {
  readonly db: LibraryDatabase;
  /** Called after a committed page adds listening, removes some or brings it back, even if a later network request fails. */
  readonly historyChanged?: () => void;
  /**
   * Called when a request or step stops the sync part way (it throws), with what it had changed
   * here by then: those changes stay, and no later pull brings them again.
   */
  readonly stopped?: (pulled: SyncedChanges) => void;
  /** The store's credit splitter, which missing songs are filed with. */
  readonly splits: CreditSplits;
  readonly transport: SyncTransport;
  readonly preferences: SyncPreferences;
  /**
   * The saved Looks, which the phone gives. Absent (the desktop, which has no Looks yet):
   * none go up, and pulled ones are passed over, the cursor moving on.
   */
  readonly looks?: SyncLooks;
  /** The account signed in (its email): the Library is joined with it (`joinAccount`). */
  readonly account: string;
  readonly now: () => number;
  /** Whether the Library's songs may have changed since the last sync (a scan, a download). */
  readonly songsChanged: boolean;
  /**
   * The Wave version running: the song list is gone over again after an update, whose rules may
   * find what the last version's didn't (`songListDue`).
   */
  readonly release?: string | null;
  /** Waits [ms]; the service is asked again after a while when it refuses for the request rate. */
  readonly wait: (ms: number) => Promise<void>;
  /**
   * Resolves when the app has a free turn (Core's `BackgroundWork`): each
   * synchronous database step (joining, a pulled page, settling, a push's
   * reads and marks) waits for one, so a sync never holds the JavaScript
   * thread while the owner taps. Absent: no wait.
   */
  readonly turn?: () => Promise<void>;
  /**
   * Runs [steps] for one of the app's background slices (`lib/stepped.ts`) and says whether
   * they finished. Given, each database step above runs a slice at a time, with a free turn
   * before each, so none holds the JavaScript thread for long. Absent, each runs whole.
   */
  readonly slice?: <A>(steps: Iterator<void, A>) => SliceResult<A>;
  /**
   * The collaborative playlists' requests (`collaborationService`), which the phone and the
   * computer always give: each cycle then keeps the account's collaborative playlists as its
   * pull states them, and syncs each one the account doesn't own with its own pull and push.
   * Absent (a test's sync): nothing of them changes.
   */
  readonly collaboration?: CollaborationService;
  /** A member's changes go up (the phone); false only pulls them (the desktop). Default true. */
  readonly pushCollaborative?: boolean;
  /**
   * The account's invites are pulled and kept (the phone, whose Library lists them); false
   * leaves them on the service (the desktop, which shows none). Default true.
   */
  readonly receivedInvites?: boolean;
}

/** What a sync changed on the phone. */
export interface SyncedChanges extends PulledChanges {
  /** Missing songs came in, changed or left: the Library's lists read again. */
  readonly library: boolean;
  /** The invites the account received changed: the Library's Invites read again. */
  readonly invites: boolean;
}

export interface SyncCycleResult {
  /** What the account's changes changed on the phone. */
  readonly pulled: SyncedChanges;
  /** How many rows went up. */
  readonly pushed: number;
}

/** The service answered something other than success. */
class SyncRequestFailed extends Error {
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string) {
    super(`The sync service answered ${status}: ${body.slice(0, 200)}`);
    this.status = status;
    this.body = body;
  }
}

/** Whether [error] is the account refusing a push for publishing past `maxPublishedLooks`. */
const refusedPublishing = (error: unknown): boolean => {
  if (!(error instanceof SyncRequestFailed) || error.status !== 413) return false;
  try {
    const body = JSON.parse(error.body) as { readonly limit?: unknown };
    return body.limit === "maxPublishedLooks";
  } catch {
    return false;
  }
};

/**
 * The Library left the account (signed out) while a request was on its way:
 * the sync stops there, and what the answer brought isn't applied. Its code
 * is the one the native module rejects a request made signed out with.
 */
class SyncSignedOut extends Error {
  readonly code = "ERR_WAVE_SIGNED_OUT";
  constructor() {
    super("Signed out of the Wave account during a sync");
  }
}

/**
 * Rows read per table at a time, so a first push of a large history never sits in memory whole:
 * a few pushes' worth (`SYNC_PUSH_BATCH`), so cutting them into pushes stays short too.
 */
const READ_AT_ONCE = 1_000;
/** How long to wait when the service refuses for the request rate (its window is a minute). */
const RATE_WAIT_MS = 20_000;
/** How many times a request refused for the rate is sent again before the sync gives up. */
const RATE_RETRIES = 4;
/** How many pages or reads one sync goes through at most, should something never settle. */
const MAX_ROUNDS = 10_000;

const send = async (
  input: SyncCycleInput,
  method: "GET" | "POST",
  path: string,
  body: string | null,
): Promise<string> => {
  for (let attempt = 0; ; attempt++) {
    const response = await input.transport.request(method, path, body);
    if (selectJoinedAccount(input.db) !== input.account) throw new SyncSignedOut();
    if (response.status === 429 && attempt < RATE_RETRIES) {
      await input.wait(RATE_WAIT_MS);
      continue;
    }
    if (response.status < 200 || response.status > 299) {
      throw new SyncRequestFailed(response.status, response.body);
    }
    return response.body;
  }
};

/**
 * Waits for the app's free turn before a database step; signed out
 * meanwhile, the sync stops there, as it does when an answer comes back.
 */
const freeTurn = async (input: SyncCycleInput): Promise<void> => {
  if (input.turn === undefined) return;
  await input.turn();
  if (selectJoinedAccount(input.db) !== input.account) throw new SyncSignedOut();
};

/**
 * Runs the database [steps] after the app's free turn: a slice at a time, with a free turn
 * before each, when the app gives slices (`slice`), else whole. Signed out meanwhile, the
 * sync stops before the next slice.
 */
const inTurns = async <A>(input: SyncCycleInput, steps: Generator<void, A>): Promise<A> => {
  try {
    for (;;) {
      await freeTurn(input);
      if (input.slice === undefined) return finishSteps(steps);
      const slice = input.slice(steps);
      if (slice.done) return slice.value;
    }
  } finally {
    steps.return(undefined as A);
  }
};

interface Seen {
  songs: boolean;
  library: boolean;
  playlists: boolean;
  favorites: boolean;
  plays: boolean;
  playRemovals: boolean;
  follows: boolean;
  dismissedSuggestions: boolean;
  dislikes: boolean;
  invites: boolean;
  preferences: { key: string; value: string | null }[];
  looks: SyncLook[];
}

const nothingSeen = (): Seen => ({
  songs: false,
  library: false,
  playlists: false,
  favorites: false,
  plays: false,
  playRemovals: false,
  follows: false,
  dismissedSuggestions: false,
  dislikes: false,
  invites: false,
  preferences: [],
  looks: [],
});

const take = (seen: Seen, changes: PulledChanges): void => {
  seen.songs ||= changes.songs;
  seen.playlists ||= changes.playlists;
  seen.favorites ||= changes.favorites;
  seen.plays ||= changes.plays;
  seen.playRemovals ||= changes.playRemovals;
  seen.follows ||= changes.follows;
  seen.dismissedSuggestions ||= changes.dismissedSuggestions;
  seen.dislikes ||= changes.dislikes;
  seen.preferences.push(...changes.preferences);
  seen.looks.push(...changes.looks);
};

/**
 * Runs the database steps [run] makes in turns (`inTurns`), taking what each of their pieces
 * changed into [seen]. Once they end, or stop part way, the history hears of its changes
 * once and the preferences and Looks the account changed are applied.
 */
const applying = async (
  input: SyncCycleInput,
  seen: Seen,
  run: (applied: (changes: PulledChanges) => void) => Generator<void, void>,
): Promise<void> => {
  let plays = false;
  const preferences: { key: string; value: string | null }[] = [];
  const looks: SyncLook[] = [];
  try {
    await inTurns(
      input,
      run((changes) => {
        take(seen, changes);
        plays ||= changes.plays || changes.playRemovals;
        preferences.push(...changes.preferences);
        looks.push(...changes.looks);
      }),
    );
  } finally {
    if (plays) input.historyChanged?.();
    for (const { key, value } of preferences) input.preferences.apply(key, value);
    if (looks.length > 0) input.looks?.apply(looks);
  }
};

/** A pulled [page] applied in steps: the collaborative playlists its [body] states, then its rows. */
function* pageSteps(
  input: SyncCycleInput,
  seen: Seen,
  body: string,
  page: SyncPullPage,
  applied: (changes: PulledChanges) => void,
): Generator<void, void> {
  // Before the page's rows, so a collaborative playlist's entries find their songs by their fields.
  const membership = input.collaboration === undefined ? null : readPullMembership(body);
  const copies: string[] = [];
  if (membership !== null) {
    if (applyMembership(input.db, membership, copies)) seen.playlists = true;
    yield;
  }
  yield* applyPulledPageSteps(input.db, page, input.now(), applied);
  // A later page can still delete the previous copy and change the next copy's ids.
  // Every page repeats membership, so an interrupted pull can resume from its cursor.
  if (page.more) return;
  for (const syncId of copies) {
    makePrivateCopy(input.db, syncId);
    seen.playlists = true;
  }
}

/** What pulling the account came to. */
interface AccountPull {
  /** Any row came. */
  readonly pulled: boolean;
  /** The service keeps removed plays (Core's `SyncPullPage`): they can go up. */
  readonly takesPlayRemovals: boolean;
}

/**
 * Links the playlist entries still waiting for their song. Songs it merges can take an entry out
 * of a playlist and move plays and stars, so all three are read again.
 */
const linkEntriesSteps = (
  db: LibraryDatabase,
  applied: (changes: PulledChanges) => void,
): Generator<void, void> =>
  linkPlaylistItemSongsSteps(db, () =>
    applied({ ...nothingSeen(), playlists: true, favorites: true, plays: true }),
  );

/**
 * Pulls every page changed after the cursor kept, applying each: once every entry here has its
 * song, which a pulled change of the entry would otherwise lose.
 */
const pullAll = async (input: SyncCycleInput, seen: Seen): Promise<AccountPull> => {
  const { db } = input;
  let pulled = false;
  let takesPlayRemovals = false;
  if (linksWaiting(db)) await applying(input, seen, (applied) => linkEntriesSteps(db, applied));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const since = encodeURIComponent(selectSyncCursor(db) ?? "0");
    const body = await send(input, "GET", `/v1/pull?since=${since}`, null);
    const read = readPullPage(body);
    if (read === null) throw new SyncRequestFailed(200, "not a pull page");
    // Without Looks, pulled ones are passed over and leave no stamp (docs/spec.md, Looks).
    const page = input.looks === undefined ? { ...read, looks: [] } : read;
    await applying(input, seen, (applied) => pageSteps(input, seen, body, page, applied));
    takesPlayRemovals = page.takesPlayRemovals === true;
    pulled ||= Object.values(page).some((rows) => Array.isArray(rows) && rows.length > 0);
    if (!page.more) break;
  }
  return { pulled, takesPlayRemovals };
};

/**
 * After a pull: when the songs may have changed, and did since a sync last
 * went over them (`songListDue`), brings the account's song
 * list up to date with the phone's ([plan]: before a push) and the Library's
 * missing songs with the account's (`syncMissingSongs`); then places the
 * rows that waited for a song or a playlist the phone now has.
 */
const settle = (
  input: SyncCycleInput,
  seen: Seen,
  what: { pulled: boolean; songs: boolean; plan: boolean },
): Promise<void> => applying(input, seen, (applied) => settleSteps(input, seen, what, applied));

function* settleSteps(
  input: SyncCycleInput,
  seen: Seen,
  { pulled, songs: asked, plan }: { pulled: boolean; songs: boolean; plan: boolean },
  applied: (changes: PulledChanges) => void,
): Generator<void, void> {
  const { db } = input;
  // Without the plan, only what this sync pulled is brought in line; the rest stays owed.
  const mark = plan || asked ? songListDue(db, { asked, release: input.release ?? "" }) : null;
  const songs = mark !== null;
  if (songs) {
    // First, so a file that takes the account's song isn't sent up again under its old key.
    if (yield* claimAccountSongsSteps(db, input.splits, input.now())) {
      seen.library = true;
      seen.playlists = true;
    }
    yield;
    if (plan) {
      yield* planSongsSteps(db, input.now());
      yield;
    }
    // Always run: `||=` would pass over it once the cycle has seen the Library change.
    if (yield* syncMissingSongsSteps(db, input.splits, input.now())) seen.library = true;
    if (plan) settleSongList(db, mark);
    yield;
  }
  if (pulled || asked || songs) yield* applyPendingSteps(db, input.now(), applied);
  // The pulled plays' songs (Core's rules), which their pull left to link.
  if (pulled) {
    yield* linkSongsSteps(db);
    // The pulled entries' songs a trigger couldn't find (#2475).
    yield* linkEntriesSteps(db, applied);
    yield;
    // Two songs another phone merged are one here too (#2650).
    if (joinMovedStars(db, input.now()))
      applied({ ...nothingSeen(), playlists: true, favorites: true, plays: true });
  }
}

const rowCount = (rows: SyncTables): number =>
  Object.values(rows).reduce((sum: number, table: readonly unknown[]) => sum + table.length, 0);

/** Marks the rows of [unpushed] a push of [batch] took, with the change times the service stored. */
function* markBatchSteps(
  db: LibraryDatabase,
  unpushed: UnpushedRows,
  batch: SyncTables,
  answer: SyncPushAnswer,
): Generator<void, void> {
  const storedAt = new Map<PushMark, number>();
  for (const { table, id, changedAt } of answer.corrected) {
    for (const mark of unpushed.marks.get(pushMarkKey(table, id)) ?? []) {
      storedAt.set(mark, changedAt);
    }
  }
  yield* markPushedSteps(
    db,
    (Object.keys(batch) as (keyof SyncTables)[]).flatMap((table) =>
      batch[table].flatMap((row) => unpushed.marks.get(pushMarkKey(table, row.id)) ?? []),
    ),
    storedAt,
  );
}

/**
 * Whether pushing [look] raises the account's published count: it's published, and the account
 * didn't have it published (a rename, an Update or a re-push of a published one doesn't).
 */
const wouldPublish = (unpushed: UnpushedRows, look: SyncTables["looks"][number]): boolean =>
  !look.deleted &&
  look.published &&
  !(unpushed.marks.get(pushMarkKey("looks", look.id)) ?? []).some(
    (mark) => mark.table === "looks" && mark.publishedOnAccount,
  );

/**
 * Pushes every row that waits, in batches; each batch is marked as soon as
 * the service has it, with the change time the service stored for a row
 * whose own was ahead of its clock. Removed plays wait, still unpushed, for a
 * service that takes them ([takesPlayRemovals]).
 */
const pushAll = async (input: SyncCycleInput, takesPlayRemovals: boolean): Promise<number> => {
  const { db } = input;
  let pushed = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    await freeTurn(input);
    if (!hasUnpushed(db, input.looks?.look ?? null, takesPlayRemovals)) break;
    const unpushed = await inTurns(
      input,
      selectUnpushedSteps(
        db,
        READ_AT_ONCE,
        input.preferences.value,
        input.looks?.look ?? null,
        takesPlayRemovals,
      ),
    );
    if (rowCount(unpushed.rows) === 0) break;
    for (const batch of pushBatches(unpushed.rows)) {
      const answer = readPushAnswer(
        await send(input, "POST", "/v1/push", pushBody(batch)).catch((error: unknown) => {
          if (refusedPublishing(error)) {
            input.looks?.publishRefused?.(
              batch.looks.filter((look) => wouldPublish(unpushed, look)).map((look) => look.id),
            );
          }
          throw error;
        }),
      );
      await inTurns(input, markBatchSteps(db, unpushed, batch, answer));
      pushed += rowCount(batch);
    }
  }
  return pushed;
};

/** Runs [sync], telling `stopped` what it had changed when it fails part way. */
const tellingStopped = async (
  input: SyncCycleInput,
  sync: (seen: Seen) => Promise<SyncCycleResult>,
): Promise<SyncCycleResult> => {
  const seen = nothingSeen();
  try {
    return await sync(seen);
  } catch (error) {
    input.stopped?.(seen);
    throw error;
  }
};

/**
 * Syncs the Library with the account: joins it first if it isn't yet (a
 * sign-in), pulls, brings the song lists up to date when the songs may have
 * changed (the account's with the phone's files, the Library's missing songs
 * with the account's), pushes, and pulls again after a push. A failed
 * request stops it where it is (it throws): what was pulled or pushed by
 * then stays done, and the next sync goes on from there. Signing out stops
 * it too (`SyncSignedOut`), before the answer on its way is applied.
 */
export const syncCycle = (input: SyncCycleInput): Promise<SyncCycleResult> =>
  tellingStopped(input, (seen) => cycle(input, seen));

const cycle = async (input: SyncCycleInput, seen: Seen): Promise<SyncCycleResult> => {
  // Not joined yet: no account to check after this turn.
  await input.turn?.();
  const inherited = input.preferences.inheritedPlayerColours;
  if (
    inherited &&
    inherited.cursor() !== null &&
    stampInheritedPlayerColours(
      input.db,
      input.preferences.value,
      selectJoinedAccount(input.db) === input.account,
    )
  )
    inherited.finish();
  const joined = joinAccount(input.db, input.account);
  const { pulled, takesPlayRemovals } = await pullAll(input, seen);
  await settle(input, seen, {
    pulled,
    songs: joined || input.songsChanged || seen.songs,
    plan: true,
  });
  let pushed = await pushAll(input, takesPlayRemovals);
  if (pushed > 0) {
    const songsBefore = seen.songs;
    seen.songs = false;
    const again = await pullAll(input, seen);
    await settle(input, seen, { pulled: again.pulled, songs: seen.songs, plan: false });
    seen.songs ||= songsBefore;
  }
  if (input.collaboration !== undefined) {
    let copied = false;
    for (const { syncId } of selectMemberPlaylists(input.db)) {
      if ((await syncMemberPlaylist(input, input.collaboration, seen, syncId)) === "ended")
        copied = true;
    }
    // A private copy is a playlist of the account's own: it goes up in this cycle.
    if (copied) pushed += await pushAll(input, takesPlayRemovals);
    if (input.receivedInvites !== false) await pullInvites(input, input.collaboration, seen);
  }
  await syncPlaylistTimeline(input);
  if (inherited && inherited.cursor() !== null) await recoverPlayerColours(input, seen);
  return { pulled: seen, pushed };
};

// Leave room for the action header and upload token inside a 512 KiB part.
// Split only between songs, preserving each side's order even across a boundary.
const timelinePieces = (record: StoredTimelineRecord) => {
  const pieces: { before: StoredTimelineSong[]; after: StoredTimelineSong[] }[] = [];
  const encoder = new TextEncoder();
  let bytes = 0;
  let piece: { before: StoredTimelineSong[]; after: StoredTimelineSong[] } = {
    before: [],
    after: [],
  };
  for (const side of ["before", "after"] as const) {
    for (const song of record[side]) {
      const size = encoder.encode(JSON.stringify(song)).length + 1;
      if (bytes && bytes + size > 480 * 1024) {
        pieces.push(piece);
        piece = { before: [], after: [] };
        bytes = 0;
      }
      piece[side].push(song);
      bytes += size;
    }
  }
  pieces.push(piece);
  return pieces;
};

const pushTimelineRecord = async (
  input: SyncCycleInput,
  path: string,
  record: StoredTimelineRecord,
) => {
  const pieces = timelinePieces(record);
  let upload: string | undefined;
  for (const [part, piece] of pieces.entries()) {
    const payload =
      pieces.length === 1
        ? { action: record }
        : {
            fragment: { ...record, ...piece },
            part,
            parts: pieces.length,
            upload,
          };
    const response = await input.transport.request("PUT", path, JSON.stringify(payload));
    if (selectJoinedAccount(input.db) !== input.account) throw new SyncSignedOut();
    if (response.status !== 202) return response;
    const answer = JSON.parse(response.body) as { upload?: unknown };
    if (typeof answer.upload !== "string") throw new Error("Missing timeline upload token");
    upload = answer.upload;
  }
  throw new Error("Timeline upload was not committed");
};

const readTimelineRecord = async (
  input: SyncCycleInput,
  path: string,
  record: StoredTimelineRecord & { parts?: number },
  entryLimit: number,
) => {
  if (record.parts === undefined) return record;
  if (
    !Number.isSafeInteger(record.parts) ||
    record.parts < 2 ||
    record.parts > 20000 ||
    !Number.isSafeInteger(record.sequence)
  )
    throw new Error("Invalid timeline manifest");
  const before: StoredTimelineSong[] = [],
    after: StoredTimelineSong[] = [];
  for (let part = 0; part < record.parts; part++) {
    const response = await input.transport.request(
      "GET",
      `${path}&sequence=${record.sequence}&part=${part}`,
      null,
    );
    if (selectJoinedAccount(input.db) !== input.account) throw new SyncSignedOut();
    if (response.status === 404) return null;
    if (response.status !== 200) throw new SyncRequestFailed(response.status, response.body);
    const piece = JSON.parse(response.body) as { before: unknown; after: unknown };
    if (
      !Array.isArray(piece.before) ||
      !Array.isArray(piece.after) ||
      before.length + piece.before.length > entryLimit ||
      after.length + piece.after.length > entryLimit
    )
      throw new Error("Invalid timeline part");
    for (const song of piece.before) before.push(song);
    for (const song of piece.after) after.push(song);
  }
  return { ...record, before, after };
};

/** Syncs immutable action records by playlist after ordinary membership has settled. */
const syncPlaylistTimeline = async (input: SyncCycleInput): Promise<void> => {
  const { db } = input;
  const { playlists, collaborations } = dbSchema;
  const local = db
    .select({
      id: playlists.id,
      syncId: playlists.syncId,
      sharedId: collaborations.playlistSyncId,
      owner: collaborations.ownerAccountId,
    })
    .from(playlists)
    .leftJoin(collaborations, eq(collaborations.playlistSyncId, playlists.syncId))
    .where(eq(playlists.deleted, false))
    .all();
  // A member record can arrive before its local playlist. Keep no cursor for it until the
  // playlist is present, so its first history page cannot be consumed and discarded.
  playlists: for (const playlist of local) {
    const playlistId = playlist.syncId;
    const path = `/v1/timeline?playlist=${encodeURIComponent(playlistId)}`;
    // Match the Worker's maxCollaborativeEntries and maxPlaylistEntries per side.
    const entryLimit = playlist.sharedId === null ? 250_000 : 10_000;
    // Store both offsets together so the existing membership reset discards both. A numeric
    // legacy cursor lacks viewer identity, so replay immutable actions once on upgrade.
    const scope = JSON.stringify([input.account, playlist.sharedId, playlist.owner]);
    const saved = /^(\d{1,15}):(\d{1,15}):(.*)$/.exec(selectPlaylistTimelineCursor(db, playlistId));
    let cursor = saved?.[3] === scope ? saved[1]! : "0";
    let hiddenCursor = saved?.[3] === scope ? saved[2]! : "0";
    for (;;) {
      const previousCursor = cursor;
      const previousHidden = hiddenCursor;
      const response = await input.transport.request(
        "GET",
        `${path}&since=${cursor}&hiddenSince=${hiddenCursor}`,
        null,
      );
      // A Worker from before #3026 has no route; normal account sync remains compatible.
      if (response.status === 404) {
        break;
      }
      if (response.status !== 200) throw new SyncRequestFailed(response.status, response.body);
      let remote: {
        actions?: unknown;
        hiddenCursor?: unknown;
        hidden?: unknown;
        cursor?: unknown;
        more?: unknown;
      };
      try {
        remote = JSON.parse(response.body) as typeof remote;
      } catch {
        throw new Error("The sync service returned an invalid playlist timeline");
      }
      if (
        !Array.isArray(remote.actions) ||
        !Array.isArray(remote.hidden) ||
        (remote.hiddenCursor !== undefined &&
          (typeof remote.hiddenCursor !== "string" || !/^\d{1,15}$/.test(remote.hiddenCursor))) ||
        typeof remote.cursor !== "string" ||
        !/^\d{1,15}$/.test(remote.cursor) ||
        typeof remote.more !== "boolean"
      )
        throw new Error("The sync service returned an invalid playlist timeline");
      for (const value of remote.actions) {
        if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
        const record = await readTimelineRecord(
          input,
          path,
          value as StoredTimelineRecord,
          entryLimit,
        );
        if (record === null) continue playlists;
        if (
          typeof record.id !== "string" ||
          !Number.isSafeInteger(record.at) ||
          typeof record.kind !== "string" ||
          typeof record.complete !== "boolean" ||
          !Array.isArray(record.before) ||
          !Array.isArray(record.after)
        )
          continue;
        db.transaction((tx) => keepPulledPlaylistTimelineRecord(tx, playlistId, record));
      }
      for (const value of remote.hidden) {
        if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
        const state = value as {
          actionId?: unknown;
          hidden?: unknown;
          changedAt?: unknown;
          phoneId?: unknown;
        };
        if (
          typeof state.actionId === "string" &&
          typeof state.hidden === "boolean" &&
          Number.isSafeInteger(state.changedAt) &&
          typeof state.phoneId === "string"
        ) {
          keepPulledPlaylistTimelineHidden(db, playlistId, input.account, {
            actionId: state.actionId,
            hidden: state.hidden,
            changedAt: state.changedAt as number,
            phoneId: state.phoneId,
          });
        }
      }
      if (
        remote.cursor !== cursor ||
        (remote.hiddenCursor !== undefined && remote.hiddenCursor !== hiddenCursor)
      ) {
        hiddenCursor = remote.hiddenCursor ?? hiddenCursor;
        cursor = remote.cursor;
        keepPlaylistTimelineCursor(db, playlistId, `${cursor}:${hiddenCursor}:${scope}`);
      }
      if (!remote.more || (remote.cursor === previousCursor && previousHidden === hiddenCursor))
        break;
    }
    for (const record of selectPlaylistTimelineRecords(db, playlist.id, true)) {
      const accepted = await pushTimelineRecord(input, path, record);
      // Older Workers reject the fragment envelope. Leave it pending, including on a size refusal.
      if ([400, 404, 413].includes(accepted.status)) continue playlists;
      if (accepted.status !== 200) throw new SyncRequestFailed(accepted.status, accepted.body);
      let authorId: string | null | undefined;
      let sequence: number | undefined;
      try {
        const answer = JSON.parse(accepted.body) as {
          action?: { authorId?: unknown; sequence?: unknown };
        };
        authorId = typeof answer.action?.authorId === "string" ? answer.action.authorId : null;
        sequence = Number.isSafeInteger(answer.action?.sequence)
          ? (answer.action?.sequence as number)
          : undefined;
      } catch {
        throw new Error("The sync service returned an invalid playlist timeline action");
      }
      markPlaylistTimelineActionPushed(db, record.id, authorId, sequence);
    }
    for (const state of selectPlaylistTimelineHidden(db, playlistId, input.account)) {
      if (state.pushed) continue;
      const accepted = await input.transport.request(
        "PUT",
        path,
        JSON.stringify({
          actionId: state.actionId,
          hidden: state.hidden,
          changedAt: state.changedAt,
          phoneId: state.phoneId,
        }),
      );
      if (accepted.status === 404) break;
      if (accepted.status !== 204) throw new SyncRequestFailed(accepted.status, accepted.body);
      markPlaylistTimelineHiddenPushed(
        db,
        playlistId,
        state.actionId,
        input.account,
        state.changedAt,
        state.phoneId,
      );
    }
  }
};

/**
 * A Wave without the switch kept its stamp and advanced the cursor but
 * discarded the unknown value. Read only until that row turns up, without
 * applying other rows or moving the normal cursor. A failed read can wait
 * for the next sync. A setting changed while we waited always wins.
 */
const recoverPlayerColours = async (input: SyncCycleInput, seen: Seen): Promise<void> => {
  const inherited = input.preferences.inheritedPlayerColours;
  const stamp = playerColourStamp(input.db);
  if (!inherited || !stamp?.pushed) return;
  // Bound this extra work on accounts with a long history and resume next time.
  for (let round = 0; round < 8; round++) {
    const since = inherited.cursor();
    if (since === null) return;
    const response = await input.transport
      .request("GET", `/v1/pull?since=${encodeURIComponent(since)}`, null)
      .catch(() => null);
    if (
      response?.status !== 200 ||
      inherited.cursor() !== since ||
      selectJoinedAccount(input.db) !== input.account
    )
      return;
    const page = readPullPage(response.body);
    if (!page) return;
    const row = page.preferences.find((item) => item.id === stamp.key);
    if (row) {
      const current = playerColourStamp(input.db);
      if (
        current?.changedAt !== row.changedAt ||
        current.phoneId !== row.phoneId ||
        !current.pushed
      )
        return;
      const value = row.deleted ? null : row.value;
      input.preferences.apply(stamp.key, value);
      seen.preferences.push({ key: stamp.key, value });
      inherited.finish();
      return;
    }
    if (!page.more || page.cursor === since) return;
    inherited.advance(page.cursor);
  }
};

/**
 * Keeps the invites the account received as the service lists them now, in place of the ones
 * held. Offline or a failure keeps those held until the next cycle; signed out meanwhile, the
 * sync stops there.
 */
const pullInvites = async (
  input: SyncCycleInput,
  service: CollaborationService,
  seen: Seen,
): Promise<void> => {
  const answer = await service.receivedInvites();
  if (selectJoinedAccount(input.db) !== input.account) throw new SyncSignedOut();
  if (answer.type !== "done") return;
  await freeTurn(input);
  if (keepReceivedInvites(input.db, answer.value)) seen.invites = true;
};

/**
 * Syncs the collaborative playlist [playlistId] alone, while its page is in sight (docs/spec.md,
 * "Collaborative playlists", Refreshing): a member's device pulls it with its own requests,
 * pushes what waits in it and pulls again after a push. When the service says the member is no
 * longer in it, the account pull says why first: left, it goes from the device; else it becomes
 * a private copy, pushed at once as a cycle does. The owner's device pulls the account,
 * which holds the playlist's rows. Nothing is sent for an ordinary playlist, without
 * [collaboration], or before the Library joined the account.
 */
export const syncCollaborativePlaylist = (
  input: SyncCycleInput,
  playlistId: number,
): Promise<SyncCycleResult> =>
  tellingStopped(input, (seen) => collaborativePlaylist(input, playlistId, seen));

const collaborativePlaylist = async (
  input: SyncCycleInput,
  playlistId: number,
  seen: Seen,
): Promise<SyncCycleResult> => {
  const service = input.collaboration;
  if (service === undefined) return { pulled: seen, pushed: 0 };
  await input.turn?.();
  if (selectJoinedAccount(input.db) !== input.account) return { pulled: seen, pushed: 0 };
  const held = selectCollaborations(input.db).find((each) => each.playlistId === playlistId);
  if (held === undefined) return { pulled: seen, pushed: 0 };
  if (held.owned) {
    const { pulled } = await pullAll(input, seen);
    await settle(input, seen, { pulled, songs: seen.songs, plan: false });
    return { pulled: seen, pushed: 0 };
  }
  if (linksWaiting(input.db))
    await applying(input, seen, (applied) => linkEntriesSteps(input.db, applied));
  const step = await syncMemberPlaylist(input, service, seen, held.syncId, false);
  if (step === "refused") {
    // Left on another device, or ended: only the account pull tells which (`applyMembership`).
    const { pulled, takesPlayRemovals } = await pullAll(input, seen);
    await settle(input, seen, { pulled, songs: seen.songs, plan: false });
    return { pulled: seen, pushed: await pushAll(input, takesPlayRemovals) };
  }
  // Nothing said here whether the service takes removed plays: they go up with the next cycle.
  return { pulled: seen, pushed: step === "ended" ? await pushAll(input, false) : 0 };
};

/**
 * How a member's requests of one playlist went: on, stopped until the next cycle, ended, or
 * refused as no longer the account's with no private copy made, for the account pull to settle.
 */
type MemberStep = "done" | "stopped" | "ended" | "refused";

/**
 * What a collaboration request came to for the cycle. Signed out meanwhile stops the whole
 * sync, as an account request does; a refusal that ends the membership (Core's
 * `refusalEndsMembership`) keeps the playlist as the member's private copy when [copy], and
 * is "refused" otherwise; any other refusal or failure stops only this playlist, its changes
 * still waiting.
 */
const memberStep = <T>(
  input: SyncCycleInput,
  seen: Seen,
  syncId: string,
  copy: boolean,
  result: CollaborationResult<T>,
): { readonly value: T } | MemberStep => {
  if (selectJoinedAccount(input.db) !== input.account) throw new SyncSignedOut();
  if (result.type === "done") return { value: result.value };
  if (result.type === "refused" && refusalEndsMembership(result.refusal)) {
    if (!copy) return "refused";
    makePrivateCopy(input.db, syncId);
    seen.playlists = true;
    return "ended";
  }
  return "stopped";
};

/** Pulls every page of the member's playlist [syncId] after its own cursor. */
const pullMemberPlaylist = async (
  input: SyncCycleInput,
  service: CollaborationService,
  seen: Seen,
  syncId: string,
  copy: boolean,
): Promise<MemberStep> => {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const cursor =
      selectMemberPlaylists(input.db).find((each) => each.syncId === syncId)?.cursor ?? null;
    const step = memberStep(input, seen, syncId, copy, await service.pull(syncId, cursor));
    if (typeof step === "string") return step;
    await freeTurn(input);
    const page = step.value;
    const applied = applyPlaylistPage(input.db, syncId, page, input.now());
    if (applied.deleted) {
      // The owner deleted it: what the member had stays theirs.
      makePrivateCopy(input.db, syncId);
      seen.playlists = true;
      return "ended";
    }
    seen.playlists ||= applied.changed;
    if (!page.more) break;
  }
  return "done";
};

/** Pushes the member's changes to the playlist [syncId]. */
const pushMemberPlaylist = async (
  input: SyncCycleInput,
  service: CollaborationService,
  seen: Seen,
  syncId: string,
  copy: boolean,
): Promise<MemberStep | "pushed"> => {
  let pushed = false;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    await freeTurn(input);
    const unpushed = selectUnpushedPlaylist(input.db, syncId, READ_AT_ONCE);
    if (rowCount(unpushed.rows) === 0) break;
    for (const batch of pushBatches(unpushed.rows)) {
      const step = memberStep(
        input,
        seen,
        syncId,
        copy,
        await service.push(syncId, pushBody(batch)),
      );
      if (typeof step === "string") return step;
      await inTurns(input, markBatchSteps(input.db, unpushed, batch, step.value));
      pushed = true;
    }
  }
  return pushed ? "pushed" : "done";
};

/**
 * Syncs the collaborative playlist [syncId] of another account: pulls what changed after its
 * own cursor, pushes what the member changed here, and pulls again after a push. A refusal or
 * a failure stops this playlist only (`memberStep`); [copy] says whether a refusal that ends the
 * membership makes the private copy here (the cycle, whose account pull just ran) or is left
 * to the account pull (the page's).
 */
const syncMemberPlaylist = async (
  input: SyncCycleInput,
  service: CollaborationService,
  seen: Seen,
  syncId: string,
  copy = true,
): Promise<MemberStep> => {
  const pulled = await pullMemberPlaylist(input, service, seen, syncId, copy);
  if (pulled !== "done" || input.pushCollaborative === false) return pulled;
  const pushed = await pushMemberPlaylist(input, service, seen, syncId, copy);
  if (pushed !== "pushed") return pushed;
  return pullMemberPlaylist(input, service, seen, syncId, copy);
};
