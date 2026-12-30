import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createClient } from "@libsql/client";
import { refreshedShows } from "@wave/core";
import { migrate } from "../src/migrations.ts";
import { list, apply } from "./weekly-shows.ts";

const monday = Date.parse("2026-12-28T08:00:00-03:00");
const fixture = async (t: TestContext) => {
  const db = createClient({ url: "file::memory:" });
  t.after(() => db.close());
  await migrate(db);
  await db.execute(`INSERT INTO follows (account_id,id,change_no,changed_at,phone_id,deleted,name,level) VALUES
 ('private','a',1,1,'device',0,'Á','shows'),
 ('private2','a',1,1,'device',0,'A','shows'),
 ('private','b',1,1,'device',0,'B','releases'),
 ('private','c',1,1,'device',1,'C','shows'),
 ('private','d',1,1,'device',0,'D','shows')`);
  return db;
};

test("the work list groups active shows follows without exposing account data", async (t) => {
  const db = await fixture(t);
  const work = await list(db, monday - 9 * 3600000);
  assert.equal(work.week, "2026-12-21");
  assert.deepEqual(
    work.artists.map((a) => a.artistKey),
    ["a", "d"],
  );
  assert.doesNotMatch(JSON.stringify(work), /private|device/);
});

const event = {
  id: "festival-1",
  festivalName: "Festival de Verão",
  status: "confirmed",
  source: "https://festival.example/day1",
  city: "Recife",
  venue: "Arena",
  start: "2027-01-20",
};
const round = {
  week: "2026-12-28",
  results: [
    { artistKey: "a", complete: true, events: [event] },
    { artistKey: "d", complete: false, events: [event] },
  ],
};
test("dry run, shared festival day, repeat and pending-only retry", async (t) => {
  const db = await fixture(t);
  const preview = await apply(db, round, monday);
  assert.equal(preview.changes.length, 2);
  assert.equal((await list(db, monday, true)).artists.length, 0);
  assert.deepEqual(await apply(db, round, monday, true), preview);
  const pending = await list(db, monday + 86400000, true);
  assert.deepEqual(
    pending.artists.map((a) => a.artistKey),
    ["d"],
  );
  const shows = (await list(db, monday)).artists.map((a) => a.events[0]?.show);
  assert.deepEqual(
    shows.map((s) => s?.id),
    ["weekly:festival-1", "weekly:festival-1"],
  );
  assert.equal(shows[0]?.festivalName, "Festival de Verão");
  assert.equal(shows[0]?.ticketUrl, event.source);
  assert.deepEqual((await apply(db, round, monday, true)).changes, []);
});

const day = 86400000;
const one = (week: string, events: unknown[], complete = true) => ({
  week,
  results: [{ artistKey: "a", events, complete }],
});
test("only distinct completed weeks count as misses, incomplete work stays pending", async (t) => {
  const db = await fixture(t);
  await apply(db, round, monday, true);
  const first = one("2027-01-04", []);
  for (let i = 0; i < 2; i++) await apply(db, first, monday + 7 * day, true);
  const read = async () => (await list(db, monday + 14 * day)).artists[0];
  assert.equal((await read())?.events[0]?.misses, 1);
  await apply(db, one("2027-01-11", [], false), monday + 14 * day, true);
  assert.ok((await read())?.events[0]?.show);
  assert.deepEqual(
    (await list(db, monday + 14 * day, true)).artists.map((a) => a.artistKey),
    ["a"],
  );
  await apply(db, one("2027-01-11", []), monday + 15 * day, true);
  assert.equal((await read())?.events[0]?.show, undefined);
  assert.equal((await read())?.suppressed.length, 1);
});

test("a conflict freezes the last listing until explicitly resolved, then applies changes and cancellation", async (t) => {
  const db = await fixture(t);
  const update = (f: unknown, resolve = false) =>
    apply(db, one(round.week, [f]), monday, true, resolve);
  const read = async () => (await list(db, monday)).artists[0];
  await update(event);
  const ticketUrl = "https://tickets.example/sale";
  const moved = { ...event, ticketUrl, soldOut: true, start: "2027-04-02T20:00:00-03:00" };
  const source = "https://venue.example/update";
  await update({ id: event.id, status: "conflict", source });
  await update(moved);
  assert.equal((await read())?.events[0]?.show?.ticketUrl, event.source);
  await update(moved, true);
  const newShow = (await read())?.events[0]?.show;
  assert.equal(newShow?.ticketUrl, ticketUrl);
  assert.equal(newShow?.soldOut, true);
  assert.equal((await read())?.suppressed.length, 1);
  await update({ id: event.id, status: "postponed", source });
  assert.equal((await read())?.events[0]?.show, undefined);
  await update(moved);
  await update({ id: event.id, status: "cancelled", source });
  assert.equal((await read())?.events[0]?.show, undefined);
  assert.equal((await read())?.suppressed.length, 2);
});

test("invalid research rejects the whole round and leaks no private fields", async (t) => {
  const db = await fixture(t);
  for (const bad of [
    { source: "" },
    { source: "http://bad.example" },
    { ticketUrl: "https://secret@bad.example" },
    { city: " " },
    { venue: null },
    { status: "maybe" },
    { start: "2027-02-29" },
    { start: "2027-12-29" },
    { account_id: "private" },
    { soldOut: 1 },
  ]) {
    await assert.rejects(
      apply(
        db,
        {
          ...round,
          results: [
            round.results[0],
            { artistKey: "d", events: [{ ...event, ...bad }], complete: true },
          ],
        },
        monday,
        true,
      ),
    );
  }
  await assert.rejects(apply(db, one(round.week, [event, event]), monday, true));
  await assert.rejects(apply(db, one("2026-12-21", [event]), monday, true));
  assert.equal((await list(db, monday)).artists[0]?.events.length, 0);
});

test("a failed write rolls back all artists, including pending markers", async (t) => {
  const db = await fixture(t);
  await db.execute(
    "CREATE TRIGGER fail BEFORE INSERT ON weekly_shows WHEN NEW.artist_key='d' BEGIN SELECT RAISE(ABORT, 'stop'); END",
  );
  await assert.rejects(apply(db, round, monday, true));
  assert.deepEqual((await list(db, monday, true)).artists, []);
  assert.equal((await list(db, monday)).artists[0]?.events.length, 0);
});
test("first-seen cancellations suppress stale tickets and expired dates leave the next round", async (t) => {
  const db = await fixture(t);
  const cancelled = { ...event, status: "cancelled" };
  await apply(db, one(round.week, [cancelled]), monday, true);
  assert.equal((await list(db, monday)).artists[0]?.suppressed[0]?.startsAt, "2027-01-20T23:59:59");
  await apply(db, one("2027-01-25", [], false), monday + 28 * day, true);
  const artist = (await list(db, monday + 28 * day)).artists[0];
  assert.deepEqual(artist?.suppressed, []);
  assert.deepEqual(artist?.events, []);
});

test("adding a start time keeps another Ticketmaster session that day", async (t) => {
  const db = await fixture(t);
  await apply(db, one(round.week, [event]), monday, true);
  const timed = { ...event, start: "2027-01-20T20:00:00-03:00" };
  await apply(db, one(round.week, [timed]), monday, true);
  const artist = (await list(db, monday)).artists[0];
  const show = artist?.events[0]?.show;
  assert.ok(artist && show);
  const matinee = {
    ...show,
    id: "matinee",
    startsAt: "2027-01-20T16:00:00-03:00",
    venueStart: "2027-01-20T16:00:00",
  };
  const refreshed = refreshedShows(
    [],
    [matinee],
    { shows: [show], suppressed: artist.suppressed, failed: [] },
    "BR",
    monday,
  );
  assert.deepEqual(refreshed, [show, matinee]);
});

for (const status of ["cancelled", "postponed"]) {
  for (const initial of ["confirmed", status]) {
    test(`a timed ${status} notice after a date-only ${initial} listing removes only its session`, async (t) => {
      const db = await fixture(t);
      const publish = (finding: unknown) => apply(db, one(round.week, [finding]), monday, true);
      await publish({ ...event, start: "2027-01-19" });
      await publish(event);
      if (initial !== "confirmed") await publish({ ...event, status });
      const notice = { ...event, status, start: "2027-01-20T20:00:00-03:00" };
      await publish(notice);
      const artist = (await list(db, monday)).artists[0];
      assert.ok(artist);
      const { suppressed } = artist;
      assert.deepEqual(
        suppressed.map((s) => s.startsAt),
        ["2027-01-19T23:59:59", notice.start],
      );
      await publish(notice);
      assert.deepEqual((await list(db, monday)).artists[0]?.suppressed, suppressed);
      const slot = suppressed[1];
      assert.ok(slot);
      const evening = { ...slot, id: "evening" };
      const matinee = {
        ...slot,
        id: "matinee",
        startsAt: "2027-01-20T16:00:00-03:00",
        venueStart: "2027-01-20T16:00:00",
      };
      const refreshed = refreshedShows(
        [],
        [matinee, evening],
        { shows: [], suppressed, failed: [] },
        "BR",
        monday,
      );
      assert.deepEqual(
        refreshed.filter((s) => !s.suppressed),
        [matinee],
      );
    });
  }
}
