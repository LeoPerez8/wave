import type { Browser } from "playwright";
import { canvasDevice, type CanvasScenarioEntry } from "@wave/core";

/** Each navigation gets a fresh browser context and the canvas's freshly migrated Library. */
export const smokeScenarios = async (
  browser: Browser,
  baseURL: string,
  scenarios: readonly CanvasScenarioEntry[],
): Promise<void> => {
  for (const scenario of scenarios) {
    console.log(`Canvas scenario: ${scenario.name} (${scenario.route})`);
    const context = await browser.newContext({ viewport: canvasDevice("s24plus") });
    context.setDefaultTimeout(30000);
    const errors: string[] = [];
    try {
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
      page.on("console", (message) => {
        // React reports caught render errors here. Browser resource diagnostics are separate.
        if (message.type() === "error" && !message.text().startsWith("Failed to load resource:"))
          errors.push(message.text());
      });
      const url = new URL(scenario.route, baseURL);
      url.searchParams.set("state", scenario.name);
      url.searchParams.set("db", "empty");
      const response = await page.goto(url.href);
      if (!response?.ok()) throw new Error(`Navigation HTTP ${response?.status()}`);
      await page.waitForFunction(
        () =>
          document.documentElement.dataset.canvasReady === "true" ||
          document.querySelector("[data-canvas-error]"),
      );
      // Scenario openers can schedule React work after their promise resolves.
      await page.waitForTimeout(1000);
      const frameError = await page.locator("[data-canvas-error]").allTextContents();
      errors.push(...frameError);
      if (errors.length) throw new Error(errors.join("\n"));
    } catch (error) {
      throw new Error(
        `Canvas scenario ${scenario.name} (${scenario.route}): ${String(error)}\n${errors.join("\n")}`,
      );
    } finally {
      await context.close();
    }
  }
};
