// Run node scripts/canvas/motion-prototype/build.cjs with the Canvas running on port 8164.
// The throwaway study targets the local December snapshot, dark theme and S24+.
// Keep renders and artwork private. Only the template and this builder belong in git.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const base = "http://localhost:8164";
async function build() {
  const browser = await chromium.launch();
  try {
    const assets = {};
    for (const [name, route] of Object.entries({
      "now-playing": "",
      "up-next-added": "",
      "library-albums": "library/albums",
      home: "",
      week: "library/stats",
      "stats-main": "library/stats",
    })) {
      const p = await browser.newPage({ viewport: { width: 384, height: 832 } });
      await p.goto(
        base +
          "/" +
          route +
          "?theme=dark&lang=pt-BR&state=" +
          (name === "week" ? "stats-main" : name),
        { timeout: 150000 },
      );
      await p.waitForTimeout(13000);
      if (name === "week") await p.getByText("7 dias", { exact: true }).last().click();
      if (name === "home")
        await p.evaluate(() =>
          [...document.querySelectorAll("div")]
            .find((d) => d.innerText === "Mixes e playlists")
            ?.scrollIntoView(),
        );
      await p.waitForTimeout(1500);
      assets[name] = "data:image/png;base64," + (await p.screenshot()).toString("base64");
      await p.close();
    }
    for (const id of [231, 400, 274, 500, 257, 1038, 230, 599, 254, 892]) {
      const r = await fetch(base + "/canvas/artwork/album/" + id);
      if (!r.ok) throw Error("Missing artwork " + id);
      assets[id] =
        "data:" +
        r.headers.get("content-type") +
        ";base64," +
        Buffer.from(await r.arrayBuffer()).toString("base64");
    }
    const source = fs.readFileSync(path.join(__dirname, "template.html"), "utf8");
    fs.writeFileSync(
      path.join(__dirname, "../../../public/canvas/motion-prototype.html"),
      source.replace("ASSETS", () => JSON.stringify(assets)),
    );
  } finally {
    await browser.close();
  }
}
void build();
