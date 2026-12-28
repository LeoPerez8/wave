import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { canvasDevice, catalogueOf } from "@wave/core";
import { chromium, type Browser, type Locator, type Page } from "playwright";
// Run against a canvas with a saved current song:
// WAVE_CANVAS_URL=http://localhost:8099 node --test scripts/canvas/nowPlayingLayout.spec.ts
const baseURL = process.env.WAVE_CANVAS_URL;
let browser: Browser;
before(async () => {
  if (baseURL) browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

for (const lang of ["en", "pt-BR"] as const) {
  test(
    `Party Requests follows Share with a visible subtitle in ${lang}`,
    { skip: !baseURL },
    async () => {
      const context = await browser.newContext({ viewport: canvasDevice("s24plus") });
      try {
        const page = await context.newPage();
        const url = new URL("/", baseURL);
        url.search = new URLSearchParams({
          state: "party-menu",
          lang,
          fontScale: "1.3",
        }).toString();
        await page.goto(url.href, { waitUntil: "domcontentloaded" });
        const { party, itemActions } = catalogueOf(lang);
        const subtitle = page.getByText(party.menuLine, { exact: true });
        await page.waitForFunction(() => document.documentElement.dataset.canvasReady === "true");
        await subtitle.waitFor();
        // The expansion swaps the compact card for its scrollable copy.
        await page.waitForTimeout(1000);
        await subtitle.scrollIntoViewIfNeeded();
        const share = await box(page.getByText(itemActions.labels.share, { exact: true }));
        const title = await box(page.getByText(itemActions.labels.partyRequests, { exact: true }));
        const line = await box(subtitle);
        assert.ok(share.y < title.y && title.y < line.y && line.height > 0);
      } finally {
        await context.close();
      }
    },
  );
}

/** The widest air the player leaves between its last metadata line and the scrubber's bar (#1707). */
const MOST_AIR_OVER_THE_BAR = 32;

const box = async (locator: Locator) => {
  const bounds = await locator.boundingBox();
  assert.ok(bounds, "The player element must be laid out");
  return bounds;
};

type Player = { page: Page; player: Locator; star: Locator; title: Locator };

const withPlayer = async (
  device: "s24plus" | "xiaomi",
  fontScale: number,
  theme: string,
  check: (player: Player) => Promise<void>,
) => {
  const context = await browser.newContext({ viewport: canvasDevice(device) });
  try {
    const page = await context.newPage();
    const url = new URL("/", baseURL);
    url.search = new URLSearchParams({
      state: "now-playing",
      lang: "en",
      device,
      theme,
      fontScale: String(fontScale),
    }).toString();
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.canvasReady === "true");
    const player = page.locator("#wave-backdrop-now-playing");
    const star = player.getByRole("button", {
      name: /^(Favorite .+|Remove .+ from Favorites)$/,
    });
    await star.waitFor();
    // Let the sheet rise and the marquee measure before comparing their line boxes.
    let last = Number.NaN;
    for (let tries = 0; tries < 20; tries += 1) {
      await page.waitForTimeout(500);
      const { y } = await box(star);
      if (y === last) break;
      last = y;
    }
    const label = (await star.getAttribute("aria-label"))!;
    const name = label.startsWith("Favorite ")
      ? label.slice("Favorite ".length)
      : label.slice("Remove ".length, -" from Favorites".length);
    const title = player.getByText(name, { exact: true }).filter({ visible: true }).first();
    await check({ page, player, star, title });
  } finally {
    await context.close();
  }
};

for (const device of ["s24plus", "xiaomi"] as const) {
  for (const fontScale of [1, 1.3]) {
    for (const theme of ["light", "dark"]) {
      const scenario = `${device}, ${fontScale}, ${theme}`;

      test(`Now Playing's star sits on the title's line: ${scenario}`, { skip: !baseURL }, () =>
        withPlayer(device, fontScale, theme, async ({ star, title }) => {
          const titleBox = await box(title);
          const starBox = await box(star);
          const offset = Math.abs(
            starBox.y + starBox.height / 2 - titleBox.y - titleBox.height / 2,
          );
          assert.ok(offset < 1, `Star center is ${offset.toFixed(1)}dp off the title's center`);
        }),
      );

      test(`Now Playing leaves no band over the scrubber: ${scenario}`, { skip: !baseURL }, () =>
        withPlayer(device, fontScale, theme, async ({ page, player, title }) => {
          const titleBox = await box(title);
          const bar = await box(player.getByRole("slider").first());
          const barLine = bar.y + bar.height / 2;
          // The lowest line of text between the title and the bar: the album, or the notice.
          const textBottom = await page.evaluate(
            ([top, bottom]) => {
              let lowest = top;
              const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
                if (node.textContent?.trim() === "") continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const rect of range.getClientRects()) {
                  if (rect.height === 0 || rect.top < top || rect.bottom > bottom) continue;
                  lowest = Math.max(lowest, rect.bottom);
                }
              }
              return lowest;
            },
            [titleBox.y, bar.y] as const,
          );
          const air = barLine - textBottom;
          assert.ok(
            air <= MOST_AIR_OVER_THE_BAR,
            `${air.toFixed(1)}dp of air between the album line and the scrubber's bar`,
          );
        }),
      );
    }
  }
}

test(
  "translation stays failed until Try Again restores the verses",
  { skip: !baseURL },
  async () => {
    const context = await browser.newContext({ viewport: canvasDevice("s24plus") });
    try {
      const page = await context.newPage();
      const url = new URL("/?state=now-playing-translation-failed&lang=pt-BR&db=snapshot", baseURL);
      await page.goto(url.href, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.documentElement.dataset.canvasReady === "true");
      // Let the player finish opening and any repeated translation requests settle.
      await page.waitForTimeout(1350);
      const { playbackText } = catalogueOf("pt-BR");
      const failure = page.getByText(playbackText.couldntTranslateTheLyrics, { exact: true });
      const translated = page.getByText("Maré baixa no meu bolso", { exact: true });
      assert.ok(await failure.isVisible());
      assert.ok(!(await translated.isVisible()));
      await page.getByRole("button", { name: playbackText.tryAgain, exact: true }).click();
      await translated.waitFor();
      await failure.waitFor({ state: "hidden" });
    } finally {
      await context.close();
    }
  },
);
