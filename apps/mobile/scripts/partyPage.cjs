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
  const contents = "export default " + JSON.stringify(page) + ";\n";
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== contents)
    fs.writeFileSync(file, contents);
  return page;
};
