import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { Database } from "@wave/client";
import type { LibraryDatabase } from "@wave/client/db/database";
import {
  createPlaylist,
  removePlaylistItems,
  selectPlaylistEntries,
} from "@wave/client/db/playlists";
import { addTrack, type TestDatabase } from "@wave/client/testing";
import { catalogueOf } from "@wave/core";
import * as Effect from "effect/Effect";
import { libraryLayer } from "../src/main/database.ts";

// Intercept the queue start only. The actual Library and stream targets come from the database.
const appFolder = join(import.meta.dirname, "..");
const text = catalogueOf("en", "desktop");

const seed = (data: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const db = (yield* Database) as unknown as LibraryDatabase;
      const [alpha, bravo] = ["Alpha", "Bravo"].map((title, n) =>
        addTrack(db as unknown as TestDatabase, {
          title,
          album: "Disc",
          artist: "Wave",
          trackNumber: n + 1,
        }),
      );
      const { playlistId } = createPlaylist(
        db,
        "Evening",
        [
          { source: "library", trackId: alpha! },
          { source: "library", trackId: bravo! },
          {
            source: "stream",
            song: {
              videoId: "northernsky",
              title: "Northern Sky",
              artists: ["Nick Drake"],
              album: "Bryter Layter",
              durationMs: 222_000,
              artworkUrl: null,
              explicit: false,
            },
          },
        ],
        0,
      );
      const [, bravoEntry, streamEntry] = selectPlaylistEntries(db, playlistId);
      removePlaylistItems(db, playlistId, [bravoEntry!.itemId], 1_000);
      removePlaylistItems(db, playlistId, [streamEntry!.itemId], 2_000);
      return { playlistId, bravo: bravoEntry!.itemId, stream: streamEntry!.itemId };
    }).pipe(Effect.provide(libraryLayer(join(data, "wave.db")))),
  );

test("Removed songs play without recovery and keep their Library and stream menus", async () => {
  const data = mkdtempSync(join(tmpdir(), "wave-e2e-graveyard-"));
  const seeded = await seed(data);
  const app = await electron.launch({
    args: [appFolder, "--lang=en-US"],
    env: { ...process.env, WAVE_DATA_DIR: data, WAVE_MUSIC_DIR: join(data, "Absent") },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId("home")).toBeVisible();
    await app.evaluate(({ ipcMain }) => {
      const played: unknown[] = [];
      (globalThis as { graveyardPlays?: unknown[] }).graveyardPlays = played;
      ipcMain.removeHandler("playlists.playGraveyard");
      ipcMain.handle("playlists.playGraveyard", (_event, ...args) => {
        played.push(args);
        return { kind: "playing", streamed: 0, leftOut: 0 };
      });
    });
    const plays = () =>
      app.evaluate(() => (globalThis as { graveyardPlays?: unknown[] }).graveyardPlays!);
    const labels = text.itemActions.labels;

    await page
      .locator(".sidebar-playlists")
      .getByRole("button", { name: "Evening", exact: true })
      .click();
    await page.getByRole("button", { name: text.playlists.playlistActions }).click();
    const strings = text.playlists;
    await page.getByRole("menuitem", { name: strings.timeline }).click();
    await page.getByRole("tab", { name: strings.timelineRemoved }).click();
    const rows = page.locator(".timeline-history .timeline-song");
    const local = rows.filter({ hasText: "Bravo" });
    const stream = rows.filter({ hasText: "Northern Sky" });
    await expect(rows).toHaveText([/Northern Sky/, /Bravo/]);

    await local.getByText(/^Bravo/).dblclick();
    await local.focus();
    await page.keyboard.press("ArrowUp");
    await expect(stream).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(plays).toEqual([
      [seeded.playlistId, seeded.bravo],
      [seeded.playlistId, seeded.stream],
    ]);
    await expect(rows).toHaveCount(2);

    const menu = page.getByRole("menu");
    const before = menu.getByRole("menuitem", { name: strings.timelineBefore, exact: true });
    const checkSongMenu = async () => {
      await expect(menu.getByRole("menuitem", { name: labels.addToQueue })).toBeVisible();
      await expect(before).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: labels.select, exact: true })).toHaveCount(0);
      await expect(menu.getByRole("menuitem", { name: strings.removeFromGraveyard })).toHaveCount(
        0,
      );
    };
    await local.click({ button: "right" });
    await checkSongMenu();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await stream.focus();
    await page.keyboard.press("Shift+F10");
    await checkSongMenu();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await stream.focus();
    await page.keyboard.press("ContextMenu");
    await expect(before).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`removed-${process.platform}.png`) });

    await before.click();
    await expect(page.locator(".timeline-version li")).toHaveText([/Alpha/, /Northern Sky/]);
    await page.getByRole("checkbox", { name: "Northern Sky" }).check();
    await page.getByRole("button", { name: strings.timelineRecoverSelected }).click();
    await expect(rows).toHaveText([/Bravo/]);
    await page.getByRole("tab", { name: strings.timelineChanges }).click();
    await page.getByPlaceholder(strings.timelineSearch).fill("Northern Sky");
    await expect(page.locator("article.timeline-action > small")).toHaveText([
      new RegExp(strings.timelineKinds.recover),
      new RegExp(strings.timelineKinds.remove),
    ]);
  } finally {
    await app.close();
    rmSync(data, { recursive: true, force: true });
  }
});
