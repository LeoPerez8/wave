import { smokePartyGuest } from "./partySmoke.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { chromium, type Browser } from "playwright";
import { smokeScenarios } from "./smokeBrowser.ts";

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});

test("the guest browses, searches and follows their requests, with a full allowance too", async () => {
  await smokePartyGuest(browser, "http://localhost");
});

test("a boot error shown in the frame fails with the scenario's name", async () => {
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<pre data-canvas-error="true">Could not migrate Library</pre><script>document.documentElement.dataset.canvasReady = "true"</script>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  try {
    await assert.rejects(
      smokeScenarios(browser, `http://127.0.0.1:${address.port}`, [
        { name: "broken-screen", route: "/search", shows: "Search" },
      ]),
      /broken-screen[\s\S]*Could not migrate Library/,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("a request to another site is answered here, so the site can't fail the smoke (#3358)", async () => {
  const asked: string[] = [];
  const page = createServer((_req, res) => {
    const other = `http://localhost:${(page.address() as { port: number }).port}/other`;
    asked.push(_req.url ?? "");
    res.setHeader("Content-Type", "text/html");
    res.end(
      `<script>fetch("${other}").then((r) => {
        if (r.status !== 503) throw new Error("it was reached");
        document.documentElement.dataset.canvasReady = "true";
      })</script>`,
    );
  });
  await new Promise<void>((resolve) => page.listen(0, resolve));
  const { port } = page.address() as { port: number };
  try {
    await smokeScenarios(browser, `http://127.0.0.1:${port}`, [
      { name: "asks-outside", route: "/search", shows: "Search" },
    ]);
    assert.ok(!asked.includes("/other"));
  } finally {
    await new Promise<void>((resolve) => page.close(() => resolve()));
  }
});

after(async () => {
  await browser?.close();
});

test("an uncaught render exception after boot fails with the scenario's name", async () => {
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<div id="root"><button>Screen</button></div><script>document.documentElement.dataset.canvasReady = "true"; setTimeout(() => { throw new Error("Render exploded") }, 100)</script>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  try {
    await assert.rejects(
      smokeScenarios(browser, `http://127.0.0.1:${address.port}`, [
        { name: "late-error", route: "/search", shows: "Search" },
      ]),
      /late-error[\s\S]*Render exploded/,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("the smoke opens every scenario on its route with an empty Library and default variants", async () => {
  const visits: string[] = [];
  const server = createServer((req, res) => {
    visits.push(req.url!);
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<div id="root"><button>Rendered route</button></div><script>document.documentElement.dataset.canvasReady = "true"</script>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  try {
    await smokeScenarios(browser, `http://127.0.0.1:${address.port}`, [
      { name: "first-screen", route: "/library/songs", shows: "Songs" },
      { name: "second-screen", route: "/search", shows: "Search" },
    ]);
    assert.ok(visits.includes("/library/songs?state=first-screen&db=empty"));
    assert.ok(visits.includes("/search?state=second-screen&db=empty"));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("a render error caught by React's boundary fails even without a window exception", async () => {
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<div id="root"><button>Try again</button></div><script>document.documentElement.dataset.canvasReady = "true"; console.error("Caught render failure")</script>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  try {
    await assert.rejects(
      smokeScenarios(browser, `http://127.0.0.1:${address.port}`, [
        { name: "caught-error", route: "/search", shows: "Search" },
      ]),
      /caught-error[\s\S]*Caught render failure/,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("late layout failures from real network work fail the isolated scenario", async () => {
  const server = createServer((req, res) => {
    if (req.url === "/font") {
      setTimeout(() => res.end("invalid font"), 1300);
      return;
    }
    res.setHeader("Content-Type", "text/html");
    res.end(`<script>
      if (localStorage.getItem('seen')) throw Error("Shared Library");
      localStorage.setItem('seen', 'true');
      if (location.pathname === '/library/songs') {
        setTimeout(() => document.documentElement.dataset.canvasReady = "true", 800);
      } else {
        addEventListener("load", () => setTimeout(() => {
          const font = new FontFace("TestFont", "url(/font)");
          document.fonts.add(font);
          font.load().catch(() => requestAnimationFrame(() => {
            throw Error("Delayed layout failed")
          }));
        }, 0));
        document.documentElement.dataset.canvasReady = "true";
      }
    </script>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  try {
    await assert.rejects(
      smokeScenarios(browser, `http://127.0.0.1:${address.port}`, [
        { name: "one", route: "/library/songs", shows: "Songs" },
        { name: "two", route: "/search", shows: "Search" },
      ]),
      /two[\s\S]*Delayed layout failed/,
    );
    assert.equal(browser.contexts().length, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
