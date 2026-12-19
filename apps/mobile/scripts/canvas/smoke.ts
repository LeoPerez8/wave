import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { canvasScenarios, type CanvasScenarioEntry } from "@wave/core";
import { smokeScenarios } from "./smokeBrowser.ts";
import { serveCanvasExport } from "./smokeServer.ts";

const directory = fileURLToPath(new URL("../../dist/canvas/", import.meta.url));
await access(`${directory}/index.html`);
const server = await serveCanvasExport(directory);
try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    let scenarios: CanvasScenarioEntry[];
    try {
      await page.goto(`${server.url}/?db=empty`);
      await page.waitForFunction(() => document.documentElement.dataset.canvasManifest);
      scenarios = await page.evaluate(
        () => JSON.parse(document.documentElement.dataset.canvasManifest!).scenarios,
      );
      const registry = canvasScenarios(scenarios);
      if (!scenarios.length || !registry.ok) throw new Error("Empty or invalid canvas registry");
    } finally {
      await page.close();
    }
    await smokeScenarios(browser, server.url, scenarios);
    console.log(
      `Canvas smoke passed: ${scenarios.length} scenarios with a seeded Library by default.`,
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
