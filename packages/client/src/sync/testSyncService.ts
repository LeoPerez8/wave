/**
 * A Wave sync service for tests, run by plain Node: one account's rows in
 * memory, merged by Core's rules as `apps/sync` merges them, numbered by
 * change and paged by pulls as the service pages them, with its body limit
 * and, when set, its retained-row limits. A change time ahead of its clock
 * is stored as its own time, and the push answer names those rows.
 * It answers what `WaveAccount.request` would.
 */
import {
  mergePlays,
  mergeTableRows,
  SYNC_TABLE_NAMES,
  withinServiceClock,
  type SyncPlayRow,
  type SyncTables,
} from "@wave/core";

import type { SyncTransport } from "./syncCycle.ts";

type Table = keyof SyncTables;

const TABLES: readonly Table[] = SYNC_TABLE_NAMES;

/** The service's limit on a request body (`SYNC_LIMITS.maxBodyBytes`). */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

interface Held {
  readonly table: Table;
  readonly row: SyncTables[Table][number];
  readonly changeNo: number;
}

interface TimelineAction {
  readonly id: string;
  readonly sequence: number;
  readonly at: number;
  readonly kind: string;
  readonly authorId: string | null;
  readonly complete: boolean;
  readonly before: readonly unknown[];
  readonly after: readonly unknown[];
}

interface TimelineHidden {
  readonly actionId: string;
  readonly hidden: boolean;
  readonly changedAt: number;
  readonly phoneId: string;
}

export interface TestSyncService extends SyncTransport {
  /** A session-bound view of the same service, as each signed-in device uses. */
  readonly asAccount: (accountId: string) => SyncTransport;
  /** The rows the account holds, by table (the winning change of each). */
  readonly rows: () => SyncTables;
  /** Every request made, as `METHOD path`. */
  readonly requests: string[];
  /** While true, every request fails as it would offline. */
  offline: boolean;
  /** How many of the next requests are refused for the request rate (429). */
  refuse: number;
  /**
   * The most rows, deletions included, a table may hold: a push that would
   * add an id past it is refused whole (413), as the service refuses it.
   */
  rowLimits: Partial<Record<Table, number>>;
  /**
   * The most Looks published at once: a push that raises the count past it is refused whole
   * (413 `maxPublishedLooks`), as the service refuses it.
   */
  publishedLooksLimit: number | undefined;
  /**
   * Tables this service is from before: a push that names one is refused whole (400), and no
   * pull names them.
   */
  unknownTables: readonly Table[];
  /** Stores a push of [body] as `POST /v1/push` does: the answer, or the limit it passed. */
  readonly pushTables: (
    body: Partial<SyncTables>,
  ) =>
    | { readonly accepted: Record<string, number>; readonly corrected: Record<string, unknown> }
    | { readonly limit: string };
  /** A pull page after change [since] of the rows [keep] takes (all when absent). */
  readonly pullTables: (
    since: number,
    keep?: (table: Table, row: SyncTables[Table][number]) => boolean,
  ) => Record<string, unknown>;
}

/** The service's name for each table's row limit (`SYNC_LIMITS`). */
const LIMIT_NAMES: Record<Table, string> = {
  songs: "maxSongs",
  playlists: "maxPlaylists",
  playlistEntries: "maxPlaylistEntries",
  favorites: "maxFavorites",
  preferences: "maxPreferences",
  playRemovals: "maxPlayRemovals",
  plays: "maxPlays",
  follows: "maxFollows",
  hiddenReleases: "maxHiddenReleases",
  notifiedShows: "maxNotifiedShows",
  dismissedSuggestions: "maxDismissedSuggestions",
  dislikes: "maxDislikes",
  looks: "maxLooks",
};

export const testSyncService = (
  options: {
    readonly pageSize?: number;
    /** The service's clock (the real time when absent, which no test phone's clock is ahead of). */
    readonly now?: () => number;
    /** Keys every `GET /v1/pull` answer carries besides the rows (the account's membership). */
    readonly pullExtras?: () => Record<string, unknown>;
  } = {},
): TestSyncService => {
  const pageSize = options.pageSize ?? 1_000;
  const now = options.now ?? Date.now;
  const held = new Map<string, Held>();
  let changeSeq = 0;
  const timelineActions = new Map<string, TimelineAction[]>();
  const timelineHidden = new Map<string, TimelineHidden>();

  const rowsOf = (table: Table) =>
    [...held.values()].filter((entry) => entry.table === table).map((entry) => entry.row);

  const push = (body: Partial<SyncTables>) => {
    const accepted: Record<string, number> = {};
    const corrected: Record<string, { id: string; changedAt: number }[]> = {};
    const won = new Map<Table, readonly SyncTables[Table][number][]>();
    for (const table of TABLES) {
      const pushed = body[table] ?? [];
      const current = rowsOf(table);
      const incoming =
        table === "plays"
          ? pushed
          : withinServiceClock(pushed as SyncTables["songs"][number][], now());
      const merged =
        table === "plays"
          ? mergePlays(current as SyncPlayRow[], incoming as SyncPlayRow[]).added
          : mergeTableRows(
              table,
              current as SyncTables["songs"][number][],
              incoming as SyncTables["songs"][number][],
            ).accepted;
      const stored = merged.filter(
        (row) => "changedAt" in row && !(pushed as readonly unknown[]).includes(row),
      );
      if (stored.length > 0) {
        corrected[table] = stored.map((row) => ({
          id: row.id,
          changedAt: (row as { changedAt: number }).changedAt,
        }));
      }
      const ids = new Set(current.map((row) => row.id));
      const limit = service.rowLimits[table];
      const added = new Set(merged.map((row) => row.id).filter((id) => !ids.has(id))).size;
      if (limit !== undefined && added > 0 && ids.size + added > limit) {
        return { limit: LIMIT_NAMES[table] };
      }
      won.set(table, merged);
    }
    if (service.publishedLooksLimit !== undefined && won.has("looks")) {
      const published = (rows: readonly SyncTables["looks"][number][]) =>
        rows.filter((row) => !row.deleted && row.published).length;
      const before = rowsOf("looks") as SyncTables["looks"][number][];
      const pushedIds = new Set((won.get("looks") ?? []).map((row) => row.id));
      const after = [
        ...before.filter((row) => !pushedIds.has(row.id)),
        ...(won.get("looks") as SyncTables["looks"][number][]),
      ];
      if (published(after) > service.publishedLooksLimit && published(after) > published(before)) {
        return { limit: "maxPublishedLooks" };
      }
    }
    for (const [table, rows] of won) {
      for (const row of rows) {
        held.set(`${table}:${row.id}`, { table, row, changeNo: ++changeSeq });
      }
      accepted[table] = rows.length;
    }
    return { accepted, corrected };
  };

  const pull = (
    since: number,
    keep: (table: Table, row: SyncTables[Table][number]) => boolean = () => true,
  ) => {
    const changed = [...held.values()]
      .filter((entry) => entry.changeNo > since && keep(entry.table, entry.row))
      .sort((a, b) => a.changeNo - b.changeNo);
    const page = changed.slice(0, pageSize);
    const tables: Record<string, readonly unknown[]> = {};
    for (const table of TABLES.filter((each) => !service.unknownTables.includes(each))) {
      tables[table] = page
        .filter((entry) => entry.table === table)
        .map((entry) =>
          // As the service: a tombstone carries no fields, a Graveyard one keeps them.
          "deleted" in entry.row &&
          entry.row.deleted &&
          !("removedAt" in entry.row && typeof entry.row.removedAt === "number")
            ? {
                id: entry.row.id,
                changedAt: entry.row.changedAt,
                phoneId: entry.row.phoneId,
                deleted: true,
              }
            : entry.row,
        );
    }
    return {
      ...tables,
      cursor: String(page.at(-1)?.changeNo ?? since),
      more: changed.length > pageSize,
    };
  };

  const requestFor = async (
    accountId: string,
    method: "GET" | "POST" | "PUT",
    path: string,
    body: string | null,
  ) => {
    service.requests.push(`${method} ${path}`);
    if (service.offline) throw Object.assign(new Error("offline"), { code: "ERR_WAVE_OFFLINE" });
    if (service.refuse > 0) {
      service.refuse -= 1;
      return { status: 429, body: '{"error":"limit","limit":"maxRequestsPerMinute"}' };
    }
    if (method === "POST" && path === "/v1/push") {
      if (body === null) return { status: 400, body: '{"error":"bad_request"}' };
      if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) {
        return { status: 413, body: '{"error":"limit","limit":"maxBodyBytes"}' };
      }
      const rows = JSON.parse(body) as Partial<SyncTables>;
      const unknown = service.unknownTables.find((table) => table in rows);
      if (unknown !== undefined) {
        const detail = `${unknown} isn't a table`;
        return { status: 400, body: JSON.stringify({ error: "bad_request", detail }) };
      }
      const pushed = push(rows);
      if ("limit" in pushed) {
        return { status: 413, body: JSON.stringify({ error: "limit", limit: pushed.limit }) };
      }
      return { status: 200, body: JSON.stringify(pushed) };
    }
    const since = /^\/v1\/pull\?since=(\d+)$/.exec(path)?.[1];
    if (method === "GET" && since !== undefined) {
      return {
        status: 200,
        body: JSON.stringify({ ...pull(Number(since)), ...options.pullExtras?.() }),
      };
    }
    const timeline =
      /^\/v1\/timeline\?playlist=([^&]+)(?:&since=(\d+)(?:&hiddenSince=\d+)?)?$/.exec(path);
    if (timeline !== null) {
      const playlistId = decodeURIComponent(timeline[1]!);
      const cursor = Number(timeline[2] ?? "0");
      if (method === "GET") {
        const actions = timelineActions.get(playlistId) ?? [];
        const page = actions.filter((action) => action.sequence > cursor).slice(0, 100);
        const hidden = [...timelineHidden.entries()]
          .filter(([key]) => key.startsWith(`${playlistId}:${accountId}:`))
          .map(([, state]) => state);
        const next = String(page.at(-1)?.sequence ?? cursor);
        return {
          status: 200,
          body: JSON.stringify({
            actions: page,
            hidden,
            cursor: next,
            more: actions.some((action) => action.sequence > Number(next)),
          }),
        };
      }
      if (method === "PUT" && body !== null) {
        const payload = JSON.parse(body) as { action?: TimelineAction } & Partial<TimelineHidden>;
        if (payload.action !== undefined) {
          const actions = timelineActions.get(playlistId) ?? [];
          const existing = actions.find((action) => action.id === payload.action!.id);
          if (existing) return { status: 200, body: JSON.stringify({ action: existing }) };
          const action = { ...payload.action, sequence: actions.length + 1 };
          actions.push(action);
          timelineActions.set(playlistId, actions);
          return { status: 200, body: JSON.stringify({ action }) };
        }
        if (
          typeof payload.actionId === "string" &&
          typeof payload.hidden === "boolean" &&
          Number.isSafeInteger(payload.changedAt) &&
          typeof payload.phoneId === "string"
        ) {
          const key = `${playlistId}:${accountId}:${payload.actionId}`;
          const current = timelineHidden.get(key);
          if (
            current === undefined ||
            current.changedAt < payload.changedAt! ||
            (current.changedAt === payload.changedAt && current.phoneId < payload.phoneId)
          ) {
            timelineHidden.set(key, {
              actionId: payload.actionId,
              hidden: payload.hidden,
              changedAt: payload.changedAt!,
              phoneId: payload.phoneId,
            });
          }
          return { status: 204, body: "" };
        }
      }
    }
    return { status: 404, body: '{"error":"not_found"}' };
  };

  const service: TestSyncService = {
    offline: false,
    refuse: 0,
    rowLimits: {},
    publishedLooksLimit: undefined,
    unknownTables: [],
    requests: [],
    asAccount: (accountId) => ({
      request: (method, path, body) => requestFor(accountId, method, path, body),
    }),
    pushTables: push,
    pullTables: pull,
    rows: () =>
      Object.fromEntries(TABLES.map((table) => [table, rowsOf(table)])) as unknown as SyncTables,
    request: (method, path, body) => requestFor("ana@example.com", method, path, body),
  };
  return service;
};
