import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { Database } from "@wave/client";
import { addTrack, type TestDatabase } from "@wave/client/testing";
import { catalogueOf } from "@wave/core";
import * as Effect from "effect/Effect";
import { libraryLayer } from "../src/main/database.ts";
import type { WaveBridge } from "../src/shared/bridge.ts";
import { stubDiscover } from "./discoverFixture.ts";

const appFolder = join(import.meta.dirname, "..");
const text = catalogueOf("en", "desktop");

test("Home shows one heading per Discover row, plays a mix tile, refreshes both rows from its settings and hides them offline or with YT Music off", async () => {
  const data = mkdtempSync(join(tmpdir(), "wave-home-discover-"));
  await Effect.runPromise(
    Effect.gen(function* () {
      const db = (yield* Database) as unknown as TestDatabase;
      for (const title of ["Pink Moon", "Place to Be", "Road"]) addTrack(db, { title });
    }).pipe(Effect.provide(libraryLayer(join(data, "wave.db")))),
  );
  const app = await electron.launch({
    args: [appFolder, "--lang=en-US"],
    env: { ...process.env, WAVE_DATA_DIR: data, WAVE_MUSIC_DIR: join(data, "Absent") },
  });
  try {
    const page = await app.firstWindow();
    const played = await stubDiscover(app);
    await app.evaluate(({ ipcMain }) => {
      (globalThis as { discoverReads?: { picks: number; mixes: number } }).discoverReads = {
        picks: 0,
        mixes: 0,
      };
      ipcMain.removeHandler("discover.picks");
      ipcMain.handle("discover.picks", () => {
        (globalThis as unknown as { discoverReads: { picks: number; mixes: number } }).discoverReads
          .picks++;
        return {
          items: [
            {
              id: 1,
              title: "Fixture pick",
              artist: "Fixture Artist",
              album: "Fixture Album",
              artworkHash: null,
              artworkUrl: null,
              durationMs: 180_000,
              count: 0,
              year: null,
              genre: null,
              trackNumber: null,
              favorite: false,
              path: null,
              unavailable: false,
            },
          ],
          offset: 0,
          total: 1,
        };
      });
    });
    await page.evaluate(() =>
      (window as unknown as { wave: WaveBridge }).wave.settings.setYtMusic(true),
    );
    await page.reload();
    const home = page.getByTestId("home");
    // Each section has one heading, its own, and is one region; the shelf inside names neither.
    for (const row of ["magic-queue", "artist-mixes"] as const) {
      const section = home.getByRole("region", { name: text.discover.rows[row], exact: true });
      await expect(section).toHaveCount(1);
      await expect(section.getByRole("heading")).toHaveText([text.discover.rows[row]]);
      await expect(section.getByRole("button", { name: text.discover.settings })).toHaveCount(1);
    }
    // The sections sit where the phone's default order puts them: first, before Recently added.
    await expect(home.locator("h2").first()).toHaveText(text.discover.rows["magic-queue"]);
    await page.screenshot({ path: test.info().outputPath("home-discover.png") });

    // A tile's play glyph plays the mix; the tile itself opens its page (discoverMix.spec.ts).
    await home
      .getByRole("button", {
        name: text.playbackText.playValue(text.discover.mixTitle("Fixture Artist")),
        exact: true,
      })
      .click();
    expect(await played.jsonValue()).toEqual([["artist:fixture", 0]]);

    const readsBeforeChange = await app.evaluate(
      () =>
        (globalThis as unknown as { discoverReads: { picks: number; mixes: number } })
          .discoverReads,
    );
    await home.getByRole("button", { name: text.discover.settings }).first().click();
    const card = page.getByRole("dialog", { name: text.home.sections.discover });
    const newMusic = card.getByRole("slider", { name: text.discover.newMusic });
    await expect(newMusic).toHaveValue("3");
    await expect(newMusic).toBeFocused();
    await expect(card.getByRole("slider", { name: text.dj.artistVariety })).toBeVisible();
    await expect(card.getByRole("slider", { name: text.discover.popularity })).toBeVisible();
    await newMusic.press("End");
    await expect(newMusic).toHaveValue("5");
    await expect(card).toContainText(text.discover.levels[5]);
    await page.screenshot({ path: test.info().outputPath("discover-settings.png") });
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { wave: WaveBridge }).wave.discover.settings()),
      )
      .toEqual({ level: 5, faithfulness: 3, popularity: 3 });
    // A change from the Magic Queue section's card reads both sections again: the Magic Queue
    // section reads only the picks, Artist mixes only the mixes.
    await expect
      .poll(async () => {
        const reads = await app.evaluate(
          () =>
            (globalThis as unknown as { discoverReads: { picks: number; mixes: number } })
              .discoverReads,
        );
        return reads.picks > readsBeforeChange.picks && reads.mixes > readsBeforeChange.mixes;
      })
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(home.getByRole("button", { name: text.discover.settings }).first()).toBeFocused();

    await page.context().setOffline(true);
    await expect(home.locator(".home-discover-section")).toHaveCount(0);
    await expect(home.getByRole("alert")).toHaveCount(0);
    await page.context().setOffline(false);
    await expect(home.locator(".home-discover-section")).toHaveCount(2);

    await page.evaluate(() =>
      (window as unknown as { wave: WaveBridge }).wave.settings.setYtMusic(false),
    );
    await page.reload();
    await expect(
      home.getByRole("region", { name: text.home.sections["recently-added"] }),
    ).toBeVisible();
    await expect(home.locator(".home-discover-section")).toHaveCount(0);
    await expect(home.getByRole("alert")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("home-yt-off.png") });
  } finally {
    await app.close();
    rmSync(data, { recursive: true, force: true });
  }
});
