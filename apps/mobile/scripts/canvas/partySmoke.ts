import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { canvasDevice, catalogueOf } from "@wave/core";
import type { Browser } from "playwright";

const guest: string = createRequire(import.meta.url)("../partyPage.cjs")();

/** Exercise the shipped guest page over the Canvas runner's isolated fixture network.
 * Only the LAN responses are fixtures. The browser runs the same JS bundle as at a party. */
export async function smokePartyGuest(browser: Browser, baseURL: string) {
  const directory = process.env["WAVE_CANVAS_GUEST_SHOTS"];
  if (directory) await mkdir(directory, { recursive: true });
  const text = catalogueOf("pt-BR").party;
  for (const theme of ["light", "dark"] as const) {
    for (const state of ["yt", "quota"] as const) {
      const context = await browser.newContext({
        viewport: canvasDevice("s24plus"),
        locale: "pt-BR",
        colorScheme: theme,
      });
      try {
        const page = await context.newPage();
        // Stands in for the phone's thumbnails, which are JPEGs too.
        const jpeg = (
          await page.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 8, height: 8 } })
        ).toString("base64");
        const root = "/f/canvas";
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname === root)
            return route.fulfill({ contentType: "text/html; charset=utf-8", body: guest });
          if (url.pathname === root + "/state")
            return route.fulfill({
              json: {
                revision: 1,
                yt: true,
                waiting: ["2"],
                requests: {},
                state: { playing: { title: "Sina" } },
              },
            });
          if (url.pathname === root + "/catalogue")
            return route.fulfill({
              json: [
                {
                  id: "local",
                  title: "Poker Face",
                  credit: "Lady Gaga",
                  album: "The Fame",
                  durationMs: 237000,
                },
              ],
            });
          if (url.pathname === root + "/search")
            return route.fulfill({
              json:
                state === "quota"
                  ? { unavailable: true }
                  : {
                      songs: ["Abracadabra", "Disease", "Bad Romance", "Telephone"].map(
                        (title, i) => ({
                          id: String(i + 1),
                          title,
                          credit: "Lady Gaga",
                          album: "",
                          durationMs: 180000,
                        }),
                      ),
                    },
            });
          if (url.pathname === root + "/covers") {
            const ids = url.searchParams.get("ids")!.split(",");
            return route.fulfill({
              json: { covers: Object.fromEntries(ids.map((id) => [id, jpeg])), later: [] },
            });
          }
          return route.fulfill({ status: 404 });
        });
        await page.goto(baseURL + root);
        await page.addStyleTag({ content: "html{font-size:130%}" });
        await page.getByRole("button", { name: text.join }).click();
        await page.getByRole("button", { name: text.ytMusic, exact: true }).click();
        await page.getByRole("searchbox").fill("Lady Gaga");
        await page.getByRole("button", { name: text.searchOnline }).click();
        await page
          .getByText(state === "quota" ? text.quota : "Abracadabra", { exact: true })
          .waitFor();
        if (state === "yt") {
          await page.getByRole("button", { name: text.addVote }).waitFor();
          await page.waitForFunction(() => {
            const tiles = [...document.querySelectorAll<HTMLElement>(".art")];
            return tiles.length === 4 && tiles.every((tile) => tile.style.backgroundImage);
          });
        }
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        );
        if (directory)
          await page.screenshot({
            path: path.join(directory, `party-${state}-pt-BR-${theme}-1.3.png`),
            fullPage: true,
          });
        await page.getByRole("button", { name: text.library, exact: true }).click();
        await page.getByText("Poker Face").waitFor();
        console.log(`Canvas guest: ${state}, pt-BR, ${theme}, 1.3`);
      } finally {
        await context.close();
      }
    }
  }
}
