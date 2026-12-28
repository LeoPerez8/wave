import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { canvasDevice } from "@wave/core";
import { chromium } from "playwright";
import { serveCanvasExport } from "./smokeServer.ts";

const server = await serveCanvasExport(
  process.argv[2] ?? fileURLToPath(new URL("../../dist/canvas/", import.meta.url)),
);
const browser = await chromium.launch();
try {
  for (const [name, route] of [
    ["playlist-timeline", "/library/playlist-timeline/[id]"],
    ["playlist-timeline-removed", "/library/playlist-timeline/[id]"],
    ["playlist-timeline-version", "/library/playlist-timeline/[id]/version"],
  ] as const) {
    const context = await browser.newContext({
      viewport: canvasDevice("s24plus"),
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const url = new URL(route, server.url);
    url.searchParams.set("state", name);
    url.searchParams.set("db", "empty");
    url.searchParams.set("lang", "en");
    url.searchParams.set("theme", "dark");
    await page.goto(url.href);
    await page.waitForFunction(() => document.documentElement.dataset.canvasReady === "true");
    await page.waitForFunction(() => {
      const body = document.body.textContent ?? "";
      return body.includes("Evening Drive") && body.includes("The Quiet Hours");
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await mkdir("public/canvas/data", { recursive: true });
    await page.screenshot({ path: `public/canvas/data/${name}.png`, fullPage: true });
    const click = (label: string) => page.getByRole("button", { name: label, exact: true }).click();
    if (name === "playlist-timeline-removed") {
      await click("Hide");
      await page.getByText("Hidden removals", { exact: true }).waitFor();
      await click("Changes");
      await page.getByText("Night Ferry", { exact: true }).waitFor();
      await click("Removed");
      await click("Unhide");
      await click("Recover");
      await page.getByRole("button", { name: "Recover", exact: true }).waitFor({ state: "hidden" });
      await page.getByText("No playlist changes", { exact: true }).last().waitFor();
    }
    if (name === "playlist-timeline") {
      await page.getByRole("textbox", { name: "Search changes" }).fill("Night");
      await click("End of day");
      await page.getByText(/Recovered.*2 songs/).waitFor();
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
