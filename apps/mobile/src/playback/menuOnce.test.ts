import assert from "node:assert/strict";
import { test } from "node:test";

import { entriesOnce } from "./menuOnce.ts";

type Entry = { readonly action: string; readonly albumId?: number };

/** A song menu whose state moves between its opening and a tap, and what each tap ran. */
const menu = (opened: readonly Entry[], atTap: readonly Entry[] | Error) => {
  const log: string[] = [];
  let plans = 0;
  const entries = entriesOnce<Entry>({
    open: () => {
      plans += 1;
      return opened;
    },
    tap: async () => {
      log.push("read now");
      if (atTap instanceof Error) throw atTap;
      return {
        entries: atTap,
        run: (entry) => log.push(`run ${entry.action}${entry.albumId ?? ""}`),
      };
    },
    finish: () => log.push("close"),
    failed: (error) => log.push(`failed ${(error as Error).message}`),
  });
  return { entries, log, plans: () => plans };
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a changed star offers the reverse tap in the same slot without replanning the menu", async () => {
  const current = [{ action: "favorite" }];
  const { entries, log, plans } = menu(current, current);
  entries[0]?.press();
  await settle();
  current[0] = { action: "unfavorite" };
  assert.equal(entries[0]?.reverse?.action, "unfavorite");
  entries[0]?.reverse?.onPress();
  await settle();
  assert.equal(plans(), 1);
  assert.deepEqual(log, ["read now", "run favorite", "read now", "run unfavorite"]);
});

test("a song menu plans its entries once, as it opens, and a tap doesn't plan them again", async () => {
  const { entries, log, plans } = menu(
    [{ action: "playNext" }, { action: "favorite" }],
    [{ action: "playNext" }, { action: "favorite" }],
  );
  assert.deepEqual(
    entries.map(({ entry }) => entry.action),
    ["playNext", "favorite"],
  );
  entries[0]?.press();
  await settle();
  assert.equal(plans(), 1);
  assert.deepEqual(log, ["close", "read now", "run playNext"]);
});

test("a tap runs its entry as the menu stands at the tap", async () => {
  const { entries, log } = menu(
    [{ action: "goToAlbum", albumId: 1 }],
    [{ action: "goToAlbum", albumId: 2 }],
  );
  entries[0]?.press();
  await settle();
  assert.deepEqual(log, ["close", "read now", "run goToAlbum2"]);
});

test("marking a song in either direction leaves the menu open", async () => {
  for (const action of ["favorite", "unfavorite", "dislike", "removeDislike"]) {
    const { entries, log } = menu([{ action }], [{ action }]);
    entries[0]?.press();
    await settle();
    assert.deepEqual(log, ["read now", "run " + action]);
  }
});

test("a song favorited elsewhere since the menu opened: its Favorite stars nothing again", async () => {
  const { entries, log } = menu(
    [{ action: "favorite" }, { action: "download" }],
    [{ action: "unfavorite" }, { action: "cancelDownload" }],
  );
  entries[0]?.press();
  entries[1]?.press();
  await settle();
  assert.deepEqual(log, ["read now", "close", "read now"]);
});

test("a tap whose read fails says so and runs nothing", async () => {
  const { entries, log } = menu([{ action: "addToPlaylist" }], new Error("no library"));
  entries[0]?.press();
  await settle();
  assert.deepEqual(log, ["close", "read now", "failed no library"]);
});
