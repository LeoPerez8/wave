import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeTableRows } from "@wave/core";
import { sql } from "drizzle-orm";
import {
  openTestDatabase,
  reopenTestDatabase,
  closeTestDatabase,
  migrateTestDatabase,
} from "./testDatabase.ts";
import { selectPhoneId } from "./sync.ts";
import { hideFollowRelease } from "./followReleases.ts";
import { selectUnpushed } from "./syncRows.ts";
import {
  saveFollow,
  selectFollow,
  selectFollows,
  countFollows,
  removeFollow,
  restoreFollow,
} from "./follows.ts";

test("a follow survives re-reading and merges online ids without changing its start date", async () => {
  const db = await openTestDatabase();
  saveFollow(db, { name: "The Beyoncé" }, "releases", 100);
  saveFollow(db, { name: "BEYONCE", ytBrowseId: "UC123", deezerId: 42 }, "releases", 200);
  assert.equal(countFollows(db), 1);
  assert.deepEqual(selectFollow(db, "Beyoncé"), {
    key: "beyonce",
    name: "The Beyoncé",
    level: "releases",
    followedAt: 100,
    deezerId: 42,
    ytBrowseId: "UC123",
  });
  saveFollow(db, { name: "ABBA" }, "releases", 300);
  assert.deepEqual(
    selectFollows(db).map((f) => f.name),
    ["ABBA", "The Beyoncé"],
  );
  removeFollow(db, "the beyoncé", 400);
  assert.equal(selectFollow(db, "BEYONCE"), null);
  assert.equal(countFollows(db), 1);
  assert.deepEqual(
    selectFollows(db).map((f) => f.name),
    ["ABBA"],
  );
  // Following again after an unfollow starts anew.
  saveFollow(db, { name: "Beyoncé" }, "shows", 500);
  assert.deepEqual(
    [selectFollow(db, "beyonce")?.name, selectFollow(db, "beyonce")?.followedAt],
    ["Beyoncé", 500],
  );
  const reopened = await reopenTestDatabase(db);
  assert.equal(selectFollow(reopened, "ABBA")?.followedAt, 300);
  closeTestDatabase(reopened);
});

test("follows, hidden releases and notified shows from before syncing go up at the next sync", async () => {
  const db = await openTestDatabase({ through: "0047_follow_shows" });
  db.run(
    sql`INSERT INTO follows (key, name, level, followed_at) VALUES ('abba', 'ABBA', 'shows', 100)`,
  );
  db.run(sql`INSERT INTO hidden_follow_releases (key) VALUES ('deezer:12')`);
  db.run(sql`INSERT INTO notified_follow_shows (id) VALUES ('show-1')`);
  await migrateTestDatabase(db);

  const { rows } = selectUnpushed(db, 100, () => null);
  assert.deepEqual(rows.follows, [
    {
      id: "abba",
      changedAt: 100,
      phoneId: selectPhoneId(db),
      deleted: false,
      name: "ABBA",
      level: "shows",
      followedAt: 100,
      deezerId: null,
      ytBrowseId: null,
    },
  ]);
  assert.deepEqual(
    [...rows.hiddenReleases, ...rows.notifiedShows].map((row) => [row.id, row.deleted]),
    [
      ["deezer:12", false],
      ["show-1", false],
    ],
  );
  // Hiding it again isn't a change: its stamp stays.
  const stamp = rows.hiddenReleases[0]?.changedAt;
  hideFollowRelease(db, "deezer:12", (stamp ?? 0) + 1_000);
  assert.equal(selectUnpushed(db, 100, () => null).rows.hiddenReleases[0]?.changedAt, stamp);
});

test("restoring an unfollow brings back the same level and date, and goes up at the next sync", async () => {
  const db = await openTestDatabase();
  saveFollow(db, { name: "Aurora", deezerId: 7, ytBrowseId: "UC7" }, "shows", 100);
  const before = selectFollow(db, "Aurora")!;
  assert.equal(restoreFollow(db, before, removeFollow(db, "Aurora", 200)!), true);
  assert.deepEqual(selectFollow(db, "aurora"), before);
  const { rows } = selectUnpushed(db, 100, () => null);
  assert.deepEqual(rows.follows, [
    {
      id: "aurora",
      changedAt: 201,
      phoneId: selectPhoneId(db),
      deleted: false,
      name: "Aurora",
      level: "shows",
      followedAt: 100,
      deezerId: 7,
      ytBrowseId: "UC7",
    },
  ]);
  closeTestDatabase(db);
});

test("Undo after an unfollow gives way to a follow another phone made since, not pulled yet", async () => {
  const [here, there] = [await openTestDatabase(), await openTestDatabase()];
  saveFollow(here, { name: "Aurora" }, "shows", 100);
  const before = selectFollow(here, "Aurora")!;
  const unfollowedAt = removeFollow(here, "Aurora", 200)!;
  saveFollow(there, { name: "Aurora" }, "releases", 250);
  restoreFollow(here, before, unfollowedAt);
  const changes = [here, there].map((db) => selectUnpushed(db, 100, () => null).rows.follows);
  for (const [held, arriving] of [changes, changes.toReversed()])
    assert.deepEqual(
      mergeTableRows("follows", held!, arriving!).rows.map((row) => "level" in row && row.level),
      ["releases"],
    );
  closeTestDatabase(here);
  closeTestDatabase(there);
});

test("Undo after an unfollow leaves alone a follow made since", async () => {
  const db = await openTestDatabase();
  saveFollow(db, { name: "Aurora" }, "shows", 100);
  const before = selectFollow(db, "Aurora")!;
  const unfollowedAt = removeFollow(db, "Aurora", 200)!;
  assert.equal(removeFollow(db, "Aurora", 250), null);
  saveFollow(db, { name: "Aurora" }, "releases", 300);
  assert.equal(restoreFollow(db, before, unfollowedAt), false);
  assert.deepEqual(
    [selectFollow(db, "Aurora")?.level, selectFollow(db, "Aurora")?.followedAt],
    ["releases", 300],
  );
  assert.equal(selectUnpushed(db, 100, () => null).rows.follows[0]?.changedAt, 300);
  closeTestDatabase(db);
});
