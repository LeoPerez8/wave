import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { canvasDevice, catalogueOf } from "@wave/core";
import type { Browser, Page } from "playwright";

const guest: string = createRequire(import.meta.url)("../partyPage.cjs")();
const root = "/f/canvas";

const song = (id: string, title: string, credit = "Lady Gaga") => ({
  id,
  title,
  credit,
  album: "",
  durationMs: 180_000,
});
const catalogue = [
  song("sina", "Sina", "Djavan"),
  song("poker", "Poker Face"),
  song("lucky", "Get Lucky", "Daft Punk"),
  ...Array.from({ length: 90 }, (_, i) => song("s" + i, `Song ${i + 1}`, "Band")),
];
const saved = {
  id: "0".repeat(32),
  name: "",
  history: [
    { id: "r1", token: "lucky", title: "Get Lucky", credit: "Daft Punk", status: "waiting" },
    // Saved before requests kept their credit.
    { id: "r2", token: "sina", title: "Sina", status: "waiting" },
    { id: "r3", token: "gone", title: "Oceano", status: "played" },
  ],
};

/** Neither this width nor a 320 px phone may scroll sideways. */
const fits = async (page: Page) => {
  const viewport = page.viewportSize()!;
  for (const width of [320, viewport.width]) {
    await page.setViewportSize({ width, height: viewport.height });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `sideways scroll at ${width} px`,
    );
  }
};
const rowTops = (page: Page, count: number) =>
  page.evaluate(
    (rows) =>
      [...document.querySelectorAll("main > ul > li")]
        .slice(0, rows)
        .map((row) => row.getBoundingClientRect().top),
    count,
  );

/** Exercise the shipped guest page over the Canvas runner's isolated fixture network.
 * Only the LAN responses are fixtures. The browser runs the same JS bundle as at a party. */
export async function smokePartyGuest(browser: Browser, baseURL: string) {
  const directory = process.env["WAVE_CANVAS_GUEST_SHOTS"];
  if (directory) await mkdir(directory, { recursive: true });
  for (const language of ["pt-BR", "en"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const scale of [1, 1.3])
        for (const state of ["yt", "quota"] as const) {
          const text = catalogueOf(language).party;
          const context = await browser.newContext({
            viewport: canvasDevice("s24plus"),
            locale: language,
            colorScheme: theme,
            reducedMotion: "reduce",
          });
          const name = `${language}-${theme}-${scale}`;
          try {
            const page = await context.newPage();
            // Stands in for the phone's thumbnails, which are JPEGs too.
            const jpeg = (
              await page.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 8, height: 8 } })
            ).toString("base64");
            let revision = 1;
            await page.route("**/*", async (route) => {
              const url = new URL(route.request().url());
              if (url.pathname === root)
                return route.fulfill({ contentType: "text/html; charset=utf-8", body: guest });
              if (url.pathname === root + "/state")
                return route.fulfill({
                  json: {
                    revision,
                    yt: true,
                    waiting: ["lucky", "y3"],
                    queued: { sina: 2, ...(revision > 1 && { s89: 7 }) },
                    requests: { r1: { status: "waiting" }, r2: { status: "queued", position: 2 } },
                    state: {
                      playing: { id: "poker", title: "Poker Face" },
                      upNext: [{ id: null, title: "Levitating" }],
                    },
                  },
                });
              if (url.pathname === root + "/catalogue") return route.fulfill({ json: catalogue });
              if (url.pathname === root + "/search")
                return route.fulfill({
                  json:
                    state === "quota"
                      ? { unavailable: true }
                      : {
                          songs: ["Poker Face", "Abracadabra", "Disease", "Bad Romance"].map(
                            (title, i) => song("y" + (i + 1), title),
                          ),
                        },
                });
              if (url.pathname === root + "/covers") {
                const ids = url.searchParams.get("ids")!.split(",");
                return route.fulfill({
                  json: {
                    covers: Object.fromEntries(ids.map((id) => [id, jpeg])),
                    later: [],
                    held: [],
                  },
                });
              }
              return route.fulfill({ status: 404 });
            });
            const shoot = async (screen: string) => {
              await fits(page);
              if (directory)
                await page.screenshot({
                  path: path.join(directory, `party-${screen}-${name}.png`),
                });
            };
            const dock = page.locator(".dock");

            if (state === "yt")
              await page.addInitScript(
                ([key, value]) => localStorage.setItem(key!, value!),
                ["wave-party:" + root, JSON.stringify(saved)],
              );
            await page.goto(baseURL + root);
            await page.addStyleTag({ content: `html{font-size:${scale * 100}%}` });
            if (state === "quota") {
              await page.getByRole("button", { name: text.join }).click();
              await page.getByRole("searchbox").fill("Lady Gaga");
              await page.getByText(text.quota, { exact: true }).waitFor();
              await page.getByRole("listitem").filter({ hasText: "Poker Face" }).waitFor();
              assert.equal(await dock.isVisible(), false);
              await shoot("quota");
              console.log(`Canvas guest: ${state}, ${name}`);
              continue;
            }

            await page.getByText(text.suggestions, { exact: true }).waitFor();
            await page.waitForFunction(() => {
              const tiles = [...document.querySelectorAll<HTMLElement>(".art")].filter((tile) => {
                const { top, height } = tile.getBoundingClientRect();
                return height > 0 && top < window.innerHeight;
              });
              return tiles.length > 5 && tiles.every((tile) => tile.style.backgroundImage);
            });
            assert.ok((await dock.innerText()).includes(text.mineCount(3)));
            await shoot("browse");

            const last = page.getByText("Song 90", { exact: true });
            for (let i = 0; i < 10 && !(await last.count()); i++) {
              await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
              await page.waitForTimeout(50);
            }
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            const lastRow = (await page.locator("main > ul > li").last().boundingBox())!;
            assert.ok(lastRow.y + lastRow.height <= (await dock.boundingBox())!.y);
            if (language === "pt-BR" && theme === "light") {
              const before = await page.evaluate(() => window.scrollY);
              revision = 2;
              await page.getByText(text.queuedAt(7), { exact: true }).waitFor();
              assert.equal(await page.evaluate(() => window.scrollY), before);
              assert.equal(await page.locator("main > ul > li").count(), catalogue.length);
            }

            await page.getByRole("searchbox").fill("Lady Gaga");
            await page.getByText(text.results, { exact: true }).waitFor();
            const [local] = await rowTops(page, 1);
            await page.getByText("Abracadabra", { exact: true }).waitFor();
            assert.deepEqual(await rowTops(page, 1), [local]);
            assert.equal(await page.locator("main > ul > li").count(), 4);
            await page.getByRole("button", { name: text.voteSong("Disease") }).waitFor();
            await shoot("search");

            const sheet = page.getByRole("dialog", { name: text.mine });
            const closes = [
              () => page.keyboard.press("Escape"),
              () => page.mouse.click(20, 20),
              () => sheet.getByRole("button", { name: text.close }).click(),
            ];
            for (const [i, close] of closes.entries()) {
              await dock.click();
              await sheet.getByText("Oceano", { exact: true }).waitFor();
              assert.ok(await sheet.evaluate((el) => el.contains(document.activeElement)));
              if (i === 0) await shoot("requests");
              await close();
              await sheet.waitFor({ state: "hidden" });
              assert.ok(await dock.evaluate((el) => el === document.activeElement));
            }
            console.log(`Canvas guest: ${state}, ${name}`);
          } finally {
            await context.close();
          }
        }
}
