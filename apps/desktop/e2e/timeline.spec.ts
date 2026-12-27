import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { Database } from "@wave/client";
import type { LibraryDatabase } from "@wave/client/db/database";
import {
  addToPlaylist,
  createPlaylist,
  removePlaylistItems,
  selectPlaylistEntries,
} from "@wave/client/db/playlists";
import { addTrack, type TestDatabase } from "@wave/client/testing";
import * as Effect from "effect/Effect";
import { libraryLayer } from "../src/main/database.ts";

const appFolder = join(import.meta.dirname, "..");
const removalAt = Date.parse("2026-06-07T12:00:00Z");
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
        removalAt,
      );
      const entries = selectPlaylistEntries(db, playlistId);
      removePlaylistItems(
        db,
        playlistId,
        [entries[1]!.itemId, entries[2]!.itemId],
        removalAt + 1_000,
      );
      const delta = addTrack(db as unknown as TestDatabase, {
        title: "Delta",
        artist: "Wave",
        album: "Songs",
        trackNumber: 4,
      });
      addToPlaylist(db, playlistId, [{ source: "library", trackId: delta! }], removalAt + 2_000);
      const echo = addTrack(db as unknown as TestDatabase, {
        title: "Echo",
        artist: "Wave",
        album: "Songs",
        trackNumber: 5,
      });
      addToPlaylist(
        db,
        playlistId,
        [{ source: "library", trackId: echo! }],
        removalAt + 86_401_000,
      );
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

    const calendar = page.locator(".timeline-head select");
    await expect(calendar.locator("option")).toHaveCount(3);
    await expect(calendar).toHaveValue("");
    await expect(page.locator(".timeline-version li")).toHaveCount(3);
    await calendar.selectOption({ index: 2 });
    const selectedDay = await calendar.inputValue();
    const dayParts = selectedDay.split("-").map(Number);
    await expect(
      page.getByRole("heading", {
        name: new Intl.DateTimeFormat("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
        }).format(new Date(dayParts[0]!, dayParts[1]! - 1, dayParts[2]!)),
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "End of day" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(2);

    await page.getByPlaceholder("Search changes").fill("brav");
    await expect(page.locator(".timeline-action mark")).toHaveText("Bravo");
    await page.getByRole("button", { name: "Before" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(3);
    await page.getByRole("button", { name: "After" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(1);
    await expect(page.locator(".timeline-action > small")).toContainText("2");
    await page.getByRole("button", { name: "End of day" }).click();
    await expect(page.locator(".timeline-version li")).toHaveCount(2);
    await expect(page.locator(".timeline-version li").last()).toContainText("Delta");
    await calendar.selectOption("");
    await expect(calendar).toHaveValue("");
    expect(playlistId).toBeGreaterThan(0);
    await page.screenshot({ path: test.info().outputPath("timeline-desktop.png") });
    await page.getByRole("tab", { name: "Removed" }).click();
    const removed = page.locator(".timeline-history .timeline-song");
    await expect(removed).toHaveCount(1);
    await removed.getByRole("button", { name: "Before" }).click();
    await page.getByRole("checkbox", { name: "Bravo" }).check();
    await page.getByRole("button", { name: "Recover selected" }).click();
    await expect(removed).toHaveCount(0);
    await page.getByPlaceholder("Search changes").clear();
    await expect(removed).toHaveCount(1);
    await expect(removed).toContainText("Charlie");
  } finally {
    await app.close();
    rmSync(data, { recursive: true, force: true });
  }
});
