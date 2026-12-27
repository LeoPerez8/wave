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
import * as Effect from "effect/Effect";
import { libraryLayer } from "../src/main/database.ts";

const appFolder = join(import.meta.dirname, "..");
const seed = (data: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const db = (yield* Database) as unknown as LibraryDatabase;
      const ids = ["Alpha", "Bravo", "Charlie"].map((title, index) =>
        addTrack(db as unknown as TestDatabase, {
          title,
          artist: "Wave",
          album: "Songs",
          trackNumber: index + 1,
        }),
      );
      const { playlistId } = createPlaylist(
        db,
        "Evening",
        ids.map((trackId) => ({ source: "library" as const, trackId: trackId! })),
        0,
      );
      const entries = selectPlaylistEntries(db, playlistId);
      removePlaylistItems(db, playlistId, [entries[1]!.itemId, entries[2]!.itemId], 1_000);
      return playlistId;
    }).pipe(Effect.provide(libraryLayer(join(data, "wave.db")))),
  );

test("Timeline searches batch changes and opens both ordered sides on the selected day", async () => {
  const data = mkdtempSync(join(tmpdir(), "wave-e2e-timeline-"));
  const playlistId = await seed(data);
  const app = await electron.launch({
    args: [appFolder, "--lang=en-US"],
    env: { ...process.env, WAVE_DATA_DIR: data, WAVE_MUSIC_DIR: join(data, "Absent") },
  });
  try {
    const page = await app.firstWindow();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.getByTestId("home")).toBeVisible();
    await page
      .locator(".sidebar-playlists")
      .getByRole("button", { name: "Evening", exact: true })
      .click();
    await page.getByRole("button", { name: "Playlist actions" }).click();
    await page.getByRole("menuitem", { name: "Timeline" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Evening" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Timeline" })).toBeVisible();
    await expect(page.locator(".timeline-columns > .timeline-history")).toBeVisible();
    await expect(page.locator(".timeline-columns > .timeline-version")).toBeVisible();

    const calendar = page.locator('.timeline-head input[type="date"]');
    await calendar.fill("1969-12-31");
    await expect(page.getByRole("heading", { name: "Wednesday, December 31" })).toBeVisible();
    await page.getByRole("button", { name: "End of day" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(1);

    await page.getByPlaceholder("Search changes").fill("brav");
    await expect(page.locator(".timeline-action mark")).toHaveText("Brav");
    await page.getByRole("button", { name: "Before" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(3);
    await page.getByRole("button", { name: "After" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(1);
    expect(playlistId).toBeGreaterThan(0);
    await page.screenshot({ path: test.info().outputPath("timeline-desktop.png") });
  } finally {
    await app.close();
    rmSync(data, { recursive: true, force: true });
  }
});
