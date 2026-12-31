import type { Browser } from "playwright";
import { canvasDevice, type CanvasScenarioEntry } from "@wave/core";

/** How many isolated contexts open scenarios at once (`docs/canvas.md` › Smoke test). */
const CONTEXTS_AT_ONCE = 4;

/** Each navigation gets a fresh browser context and the canvas's freshly migrated Library. */
export const smokeScenarios = async (
  browser: Browser,
  baseURL: string,
  scenarios: readonly CanvasScenarioEntry[],
): Promise<void> => {
  const own = new URL(baseURL).origin;
  // Each worker takes the next scenario only after its previous context closes.
  const queue = scenarios.values();
  let stopped = false;
  const check = async (scenario: CanvasScenarioEntry) => {
    console.log(`Canvas scenario: ${scenario.name} (${scenario.route})`);
    const context = await browser.newContext({ viewport: canvasDevice("s24plus") });
    context.setDefaultTimeout(30000);
    // No other site has a say in the result: Deezer turning a request away failed a build (#3358).
    await context.route(
      ({ origin, protocol }) => protocol.startsWith("http") && origin !== own,
      (route) =>
        route.fulfill({
          status: 503,
          headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
        }),
    );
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
      // Paint readiness cannot rule out a delayed exception from an opener.
      // Observe both in parallel and catch fonts that started during the window.
      const waitForLayout = () =>
        page.waitForFunction(async () => {
          await document.fonts.ready;
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          return document.fonts.status === "loaded";
        });
      await Promise.all([waitForLayout(), page.waitForTimeout(1000)]);
      if (await page.evaluate(() => document.fonts.status === "loading")) await waitForLayout();
      const frameError = await page.locator("[data-canvas-error]").allTextContents();
      errors.push(...frameError);
      if (errors.length) throw new Error(errors.join("\n"));
    } catch (error) {
      throw new Error(
        `Canvas scenario ${scenario.name} (${scenario.route}): ${String(error)}\n${errors.join("\n")}`,
        { cause: error },
      );
    } finally {
      await context.close();
    }
  };

  const run = async () => {
    for (const scenario of queue) {
      if (stopped) return;
      try {
        await check(scenario);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  const results = await Promise.allSettled(Array.from({ length: CONTEXTS_AT_ONCE }, run));
  for (const result of results) if (result.status === "rejected") throw result.reason;
};
