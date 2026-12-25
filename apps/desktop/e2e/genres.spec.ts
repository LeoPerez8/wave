import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { Database } from "@wave/client";
import { addTrack, type TestDatabase } from "@wave/client/testing";
import { catalogueOf } from "@wave/core";
import * as Effect from "effect/Effect";
import { libraryLayer } from "../src/main/database.ts";

/** Library › Genres (#2857): families that unfold in place, and a button to every genre. */
const text = catalogueOf("en", "desktop");
const SHOTS = process.env.WAVE_SHOTS_DIR;

/** Made-up songs: how many of each genre. */
const GENRES = [
  ["House", 34],
  ["Drum & Bass", 27],
  ["Techno", 18],
  ["Funk Carioca", 32],
  ["Funk Mandelão", 16],
  ["Trap", 29],
  ["Rap", 22],
  ["Bossa Nova", 6],
  ["Nu Metal", 17],
  ["Heavy Metal", 9],
  ["Indie Pop", 24],
  ["Synthpop", 11],
  ["Punk", 13],
  ["Grunge", 8],
  ["Moon Genre", 3],
] as const;

test("Genres unfolds its families by click and keyboard, finds, sorts, checks and keeps its view", async () => {
  const data = mkdtempSync(join(tmpdir(), "wave-e2e-genres-"));
  await Effect.runPromise(
    Effect.gen(function* () {
      const db = (yield* Database) as unknown as TestDatabase;
      for (const [genre, count] of GENRES)
        for (let at = 1; at <= count; at++)
          addTrack(db, { title: `${genre} ${at}`, artist: `Paper Kites ${at % 5}`, genre });
    }).pipe(Effect.provide(libraryLayer(join(data, "wave.db")))),
  );
  const launch = () =>
    electron.launch({
      args: [join(import.meta.dirname, ".."), "--lang=en-US"],
      env: { ...process.env, WAVE_DATA_DIR: data, WAVE_MUSIC_DIR: join(data, "Absent") },
    });
  const shoot = async (page: Page, name: string) => {
    if (SHOTS === undefined) return;
    mkdirSync(SHOTS, { recursive: true });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: join(SHOTS, `desktop-genres-${name}-${colorScheme}.png`) });
    }
  };
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const genres = () => page.getByRole("button", { name: "Genres", exact: true }).click();
    const table = () => page.getByRole("treegrid", { name: "Genres" });
    const row = (name: string | RegExp) => table().getByRole("row", { name });
    const metal = () => row(/^Metal/).first();
    const count = () => page.getByTestId("genre-count");
    const seeGenres = () => page.getByRole("button", { name: text.library.seeGenres });
    const active = () =>
      table().evaluate(
        (grid) => document.getElementById(grid.getAttribute("aria-activedescendant")!)?.textContent,
      );

    await genres();
    await expect(count()).toContainText(text.library.familyCount(9));
    await expect(metal()).toHaveAttribute("aria-expanded", "false");
    await expect(metal()).toContainText("Nu Metal, Heavy Metal");
    await expect(row(/Jazz/)).not.toHaveAttribute("aria-expanded");
    await shoot(page, "families");

    // A click unfolds it where it is, a second folds it; several can be open.
    await metal().click();
    await expect(metal()).toHaveAttribute("aria-expanded", "true");
    await expect(row(/^Nu Metal/)).toHaveAttribute("aria-level", "2");
    await row(/^Brazilian Funk/).click();
    await expect(table().getByRole("button", { name: text.desktopLayout.shuffle })).toHaveCount(2);
    await shoot(page, "open");
    await metal().click();
    await expect(metal()).toHaveAttribute("aria-expanded", "false");

    // Enter, Space and the arrows do too, and Space doesn't play or pause.
    for (const [open, close] of [
      ["Enter", "Enter"],
      ["Space", "Space"],
      ["ArrowRight", "ArrowLeft"],
    ] as const) {
      await page.keyboard.press(open);
      await expect(metal()).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press(close);
      await expect(metal()).toHaveAttribute("aria-expanded", "false");
    }
    // ← inside a family goes to it.
    await page.keyboard.press("ArrowRight");
    await expect(row(/^Nu Metal/)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    expect(await active()).toContain("Nu Metal");
    await page.keyboard.press("ArrowLeft");
    expect(await active()).toMatch(/^Metal/);

    // A genre opens its page, and Back finds the families as they were left.
    await row(/^Nu Metal/).dblclick();
    await expect(page.getByTestId("hero")).toContainText("17 songs");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(metal()).toHaveAttribute("aria-expanded", "true");
    // A family of one genre opens that genre's.
    await row(/Jazz/).dblclick();
    await expect(page.getByTestId("hero")).toContainText("Bossa Nova");
    await page.getByRole("button", { name: "Back", exact: true }).click();

    // A family's menu is a genre's, and Select checks it with others.
    await metal().click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "Play", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await metal().click({ modifiers: ["Control"] });
    await row(/^Rock/).click({ modifiers: ["Control"] });
    await expect(metal()).toHaveAttribute("aria-selected", "true");
    const bar = page.getByRole("toolbar", { name: text.library.selectionActions });
    await expect(bar.getByText(text.library.selected(2))).toBeVisible();
    await page.keyboard.press("Escape");
    await table().focus();
    await page.keyboard.press("Control+a");
    await expect(bar.getByText(text.library.selected(9))).toBeVisible();
    await expect(row(/^Nu Metal/)).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("Escape");

    // Shift+click goes on from a family clicked before, which that click unfolded, and never takes
    // its Play and Shuffle.
    await metal().click();
    await expect(metal()).toHaveAttribute("aria-expanded", "false");
    await metal().click();
    await expect(metal()).toHaveAttribute("aria-expanded", "true");
    await row(/^Moon Genre/).click({ modifiers: ["Shift"] });
    await expect(bar.getByText(text.library.selected(4))).toBeVisible();
    for (const name of [/^Metal/, /^Nu Metal/, /^Heavy Metal/, /^Moon Genre/])
      await expect(row(name).first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    // It still does once a family above folds and every row has moved.
    await metal().click();
    await expect(metal()).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowLeft");
    await expect(row(/^Brazilian Funk/)).toHaveAttribute("aria-expanded", "false");
    await row(/^Pop/).click({ modifiers: ["Shift"] });
    await expect(bar.getByText(text.library.selected(3))).toBeVisible();
    await expect(metal()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await row(/^Brazilian Funk/).click();
    await expect(row(/^Brazilian Funk/)).toHaveAttribute("aria-expanded", "true");

    // Most songs orders the families; Find reaches a genre by its name.
    await page.getByRole("columnheader", { name: "Songs" }).getByRole("button").click();
    await expect(page.locator("#library-row-0")).toContainText("Electronic");
    await page.getByRole("textbox").fill("funk");
    await expect(row(/^Electronic/)).toBeHidden();
    await expect(row(/^Funk Carioca/)).toHaveCount(2);
    await row(/^Brazilian Funk/).click();
    await expect(row(/^Brazilian Funk/)).toHaveAttribute("aria-expanded", "false");
    await shoot(page, "find");
    await page.getByRole("textbox").press("Escape");

    await seeGenres().click();
    await expect(count()).toContainText(text.library.kindCounts.genre(15));
    await expect(page.locator("#library-row-0")).toContainText("House");
    await expect(page.locator("#library-row-0")).toContainText("Electronic");
    await shoot(page, "every-genre");

    // The view and the sort survive a restart.
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await genres();
    await expect(page.locator("#library-row-0")).toContainText("House");
    await expect(page.getByRole("button", { name: text.library.seeFamilies })).toBeVisible();
  } finally {
    await app.close();
    rmSync(data, { recursive: true, force: true });
  }
});
