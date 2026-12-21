const fs = require("node:fs");
const path = require("node:path");
const { buildSync } = require("esbuild");

/** Bundle the browser code and Core search into a string Metro can ship in an update.
 * Reuse the approved guest preview's markup and styles, excluding its sample script. */
module.exports = function partyPage() {
  const preview = fs.readFileSync(path.join(__dirname, "../public/guest.html"), "utf8");
  const { outputFiles } = buildSync({
    entryPoints: [path.join(__dirname, "partyGuest.js")],
    bundle: true,
    minify: true,
    write: false,
    platform: "browser",
    target: "es2020",
  });
  const page = preview.split("<script>")[0] + "<script>" + outputFiles[0].text + "</script>";
  const file = path.join(__dirname, "../src/party/guest.generated.js");
  // A wrong code and any unknown route get exactly this unbranded page, never party data.
  const { partyEn } = require("../../../packages/core/src/catalogue/partyEn.ts");
  const { partyPtBr } = require("../../../packages/core/src/catalogue/partyPtBr.ts");
  const expired = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><p></p><script>document.querySelector("p").textContent = navigator.language.toLowerCase().startsWith("pt") ? ${JSON.stringify(partyPtBr.invalid)} : ${JSON.stringify(partyEn.invalid)}</script>`;
  const contents =
    "export const expiredPage = " +
    JSON.stringify(expired) +
    ";\n" +
    "export default " +
    JSON.stringify(page) +
    ";\n";
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== contents)
    fs.writeFileSync(file, contents);
  return page;
};
