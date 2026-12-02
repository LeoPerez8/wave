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

test("a song favorited elsewhere since the menu opened: its Favorite closes the menu and stars nothing again", async () => {
  const { entries, log } = menu(
    [{ action: "favorite" }, { action: "download" }],
    [{ action: "unfavorite" }, { action: "cancelDownload" }],
  );
  entries[0]?.press();
  entries[1]?.press();
  await settle();
  assert.deepEqual(log, ["close", "read now", "close", "read now"]);
});

test("a tap whose read fails says so and runs nothing", async () => {
  const { entries, log } = menu([{ action: "addToPlaylist" }], new Error("no library"));
  entries[0]?.press();
  await settle();
  assert.deepEqual(log, ["close", "read now", "failed no library"]);
});
