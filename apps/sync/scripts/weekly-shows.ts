import { readFileSync } from "node:fs";
import { createClient, type Client, type Transaction } from "@libsql/client";
import { followArtistKey, type FollowShow } from "@wave/core";
import { weeklyLink } from "../src/weeklyLink.ts";
import { credential } from "./credential.ts";

const localDay = (now: number) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);
const monday = (now: number) => {
  const d = new Date(localDay(now));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

interface EventState {
  id: string;
  show?: FollowShow;
  source: string;
  conflict?: string;
  misses: number;
  hidden?: "cancelled" | "postponed" | "unconfirmed";
}
interface State {
  complete: boolean;
  events: EventState[];
  suppressed: FollowShow[];
}

export async function list(db: Pick<Transaction, "execute">, now: number, pending = false) {
  const week = monday(now);
  const names = new Map<string, string>();
  for (const { name } of (
    await db.execute(
      "SELECT DISTINCT name FROM follows WHERE deleted=0 AND level='shows' AND name IS NOT NULL ORDER BY name",
    )
  ).rows) {
    const key = followArtistKey(String(name));
    if (key) names.set(key, String(name));
  }
  const previous = new Map(
    (await db.execute("SELECT artist_key, week, state FROM weekly_shows")).rows.map((r) => [
      String(r.artist_key),
      r,
    ]),
  );
  const artists = [];
  for (const [artistKey, name] of names) {
    const row = previous.get(artistKey);
    const state: State = row
      ? JSON.parse(String(row.state))
      : { complete: false, events: [], suppressed: [] };
    const complete = row?.week === week && state.complete;
    if (!pending || (row?.week === week && !complete))
      artists.push({ artistKey, name, ...state, complete });
  }
  return { week, artists };
}

interface Finding {
  id: string;
  status: "confirmed" | "conflict" | "cancelled" | "postponed";
  source: string;
  start?: string;
  city?: string;
  venue?: string;
  festivalName?: string;
  ticketUrl?: string;
  soldOut?: boolean;
}
interface Research {
  week: string;
  results: { artistKey: string; complete: boolean; events: Finding[] }[];
}
function confirmation(f: Finding, artistKey: string): FollowShow {
  check(f.start && f.city && f.venue, "Missing event details.");
  return {
    id: "weekly:" + f.id,
    artistKey,
    country: "BR",
    city: f.city,
    venue: f.venue,
    ...(f.festivalName ? { festivalName: f.festivalName } : {}),
    startsAt: f.start.length === 10 ? f.start + "T23:59:59" : f.start,
    ...(f.start.length > 10 ? { venueStart: f.start.slice(0, 19) } : {}),
    ticketUrl: f.ticketUrl ?? f.source,
    ...(f.ticketUrl ? {} : { announcement: true }),
    ...(f.soldOut ? { soldOut: true } : {}),
  };
}

class InvalidResearch extends Error {}
function check(valid: unknown, message: string): asserts valid {
  if (!valid) throw new InvalidResearch(message);
}

function decision(
  old: EventState | undefined,
  f: Finding | undefined,
  key: string,
  countMiss: boolean,
  resolve: boolean,
): EventState {
  if (f?.status === "conflict")
    return { ...(old ?? { id: f.id, source: f.source, misses: 0 }), conflict: f.source };
  if (old?.conflict && (!resolve || !f)) return old;
  if (f?.status === "confirmed")
    return { id: f.id, source: f.source, show: confirmation(f, key), misses: 0 };
  if (f) return { id: f.id, source: f.source, hidden: f.status, misses: 0 };
  check(old, "Missing event.");
  if (!countMiss || !old.show) return old;
  return old.misses === 0
    ? { ...old, misses: 1 }
    : { id: old.id, source: old.source, hidden: "unconfirmed", misses: 2 };
}

function sameSlot(a: FollowShow, b: FollowShow) {
  // A date-only removal would suppress every other session at this venue that day.
  const refined =
    a.startsAt.endsWith("T23:59:59") && a.startsAt.slice(0, 10) === b.startsAt.slice(0, 10);
  return (
    a.id === b.id &&
    (a.startsAt === b.startsAt || refined) &&
    followArtistKey(a.venue) === followArtistKey(b.venue) &&
    followArtistKey(a.city) === followArtistKey(b.city)
  );
}

export async function apply(
  db: Client,
  input: unknown,
  now: number,
  publish = false,
  resolve = false,
) {
  validate(input, now);

  const today = localDay(now);
  const tx = await db.transaction(publish ? "write" : "read");
  try {
    const work = await list(tx, now);
    check(input.week === work.week, "Use the current work list.");
    const changes = [];
    const doubts = [];
    const writes = [];
    for (const { artistKey, complete, events } of input.results) {
      const previous = work.artists.find((a) => a.artistKey === artistKey);
      check(previous, "Unknown or inactive artist.");
      const state: State = {
        complete: previous.complete || complete,
        events: [],
        suppressed: previous.suppressed.filter((s) => s.startsAt.slice(0, 10) >= today),
      };
      const ids = new Set([...previous.events.map((e) => e.id), ...events.map((e) => e.id)]);
      for (const id of ids) {
        const old = previous.events.find((e) => e.id === id);
        const finding = events.find((f) => f.id === id);

        if (!finding && old && !old.conflict) {
          if (old.show && old.show.startsAt.slice(0, 10) < today) continue;
          if (old.hidden && !state.suppressed.some((s) => s.id === "weekly:" + id)) continue;
        }
        const next = decision(old, finding, artistKey, complete && !previous.complete, resolve);
        state.events.push(next);
        if (next.conflict && next.conflict !== old?.conflict)
          doubts.push({ artistKey, id, source: next.source, conflict: next.conflict });

        const show = next.show;
        if (JSON.stringify(old?.show) !== JSON.stringify(show) || old?.hidden !== next.hidden) {
          changes.push({
            artistKey,
            id,
            show,
            hidden: next.hidden,
            source: next.source,
            previous: old?.show,
          });
          if (old?.show && (!show || !sameSlot(old.show, show))) state.suppressed.push(old.show);
          if (show) state.suppressed = state.suppressed.filter((s) => !sameSlot(s, show));
        }
        if (
          finding &&
          !next.conflict &&
          (finding.status === "postponed" || finding.status === "cancelled") &&
          finding.start
        ) {
          const cancelled = confirmation(finding, artistKey);
          // Refine a whole-day removal even when the notice follows an earlier cancellation.
          state.suppressed = state.suppressed.filter(
            (s) => s.startsAt === cancelled.startsAt || !sameSlot(s, cancelled),
          );
          if (!state.suppressed.some((s) => sameSlot(cancelled, s)))
            state.suppressed.push(cancelled);
        }
      }
      writes.push({
        sql: "INSERT OR REPLACE INTO weekly_shows (artist_key,week,state,shows,suppressed) VALUES (?,?,?,?,?)",
        args: [
          artistKey,
          input.week,
          JSON.stringify(state),
          JSON.stringify(state.events.flatMap((e) => (e.show ? [e.show] : []))),
          JSON.stringify(state.suppressed),
        ],
      });
    }
    if (publish && writes.length) {
      await tx.batch(writes);
      await tx.commit();
    } else await tx.rollback();
    return { changes, doubts };
  } finally {
    tx.close();
  }
}

function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  check(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.split(" ").includes(k)),
    "Unexpected research fields.",
  );
}
function text(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value === value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}
function validate(input: unknown, now: number): asserts input is Research {
  fields(input, "week results");
  check(Array.isArray(input.results), "Expected results.");
  const keys = new Set<string>();
  const today = localDay(now);
  const year = String(Number(today.slice(0, 4)) + 1) + today.slice(4);
  for (const result of input.results) {
    fields(result, "artistKey complete events");
    check(
      text(result.artistKey) && !keys.has(result.artistKey),
      "Missing or duplicate artist key.",
    );
    keys.add(result.artistKey);
    check(
      typeof result.complete === "boolean" && Array.isArray(result.events),
      "Expected complete and events.",
    );
    const ids = new Set<string>();
    for (const f of result.events) {
      fields(f, "id status source start city venue festivalName ticketUrl soldOut");
      check(
        text(f.id) && /^[a-z0-9][a-z0-9-]{0,99}$/.test(f.id) && !ids.has(f.id),
        "Invalid or duplicate event id.",
      );
      ids.add(f.id);
      check(
        weeklyLink(f.source) && (f.ticketUrl === undefined || weeklyLink(f.ticketUrl)),
        "Expected public HTTPS links.",
      );
      check(f.festivalName === undefined || text(f.festivalName), "Invalid festival name.");
      check(f.soldOut === undefined || typeof f.soldOut === "boolean", "Invalid soldOut.");
      check(
        f.status === "confirmed" ||
          f.status === "cancelled" ||
          f.status === "postponed" ||
          f.status === "conflict",
        "Unknown status.",
      );
      if (f.status === "confirmed" || f.start !== undefined) {
        check(text(f.city) && text(f.venue), "Expected city and venue.");
        check(
          text(f.start) &&
            /^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d-0[2-5]:00)?$/.test(f.start),
          "Expected a date or time with a Brazilian offset.",
        );
        const date = f.start.slice(0, 10);
        check(
          Number.isFinite(Date.parse(date)) &&
            new Date(date).toISOString().slice(0, 10) === date &&
            date >= today &&
            date <= year &&
            (f.start.length === 10 || Date.parse(f.start) > now),
          "Outside the next twelve months or invalid date.",
        );
      }
    }
  }
}

async function main() {
  const [command, file, ...options] = process.argv.slice(2);
  const listing = command === "list" && (!file || file === "--pending") && !options.length;
  check(
    listing ||
      (command === "apply" &&
        file &&
        !file.startsWith("--") &&
        options.every((o) => o === "--publish" || o === "--resolve")),
    "Use list [--pending] or apply <file> [--publish] [--resolve].",
  );
  const input: unknown = listing
    ? null
    : JSON.parse(readFileSync(file!, "utf8").replace(/^\uFEFF/, ""));
  const url = credential("TURSO_DATABASE_URL");
  check(url, "Missing sync database credentials.");
  const authToken = url.startsWith("file:")
    ? undefined
    : credential("TURSO_AUTH_TOKEN", "TURSO_DB_TOKEN");
  const db = createClient({ url, ...(authToken ? { authToken } : {}) });
  try {
    const publish = options.includes("--publish");
    const output = listing
      ? await list(db, Date.now(), file === "--pending")
      : {
          publish,
          ...(await apply(db, input, Date.now(), publish, options.includes("--resolve"))),
        };
    console.log(JSON.stringify(output, null, 2));
  } finally {
    db.close();
  }
}

if (import.meta.main)
  main().catch((error: unknown) => {
    console.error(
      error instanceof InvalidResearch
        ? error.message
        : "Weekly research failed. Verify the JSON file, database credentials, migration and connection.",
    );
    process.exitCode = 1;
  });
