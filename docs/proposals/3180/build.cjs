const fs = require("fs"),
  read = (p) => fs.readFileSync(p, "utf8"),
  base = (p) => fs.readFileSync(p).toString("base64");

// Keep the deck aligned from first paint and disable press and drag rotation.
const stack = read("Stack.tsx")
  .replace(
    /if \(!s.reduceMotion\) animate\(values.lift, PRESS_SCALE, springFor\(s, 'press'\)\);/,
    "",
  )
  .replace("clamp(offsetX / LEAN_REACH, -1, 1) * 6", "0")
  .replace(
    "s.reduceMotion ? Math.min(position, s.visible - 1) : 0",
    "Math.min(position, s.visible - 1)",
  )
  .replace('aria-label="Card stack"', 'aria-label="Shows"');
fs.writeFileSync("Deck.tsx", stack);
const src = read("Preview.tsx")
  .replace("./Stack", "./Deck")
  .replace("AVATAR", "data:image/jpeg;base64," + base("artist.jpg"));
const files = require("esbuild").buildSync({
  stdin: { contents: src, loader: "tsx", resolveDir: process.cwd() },
  outfile: "out.js",
  jsx: "automatic",
  minify: true,
  bundle: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
}).outputFiles;
const fonts = fs
  .readdirSync(".")
  .filter((p) => /^ticket\d+\w+.woff$/.test(p))
  .map(
    (p) =>
      "@font-face{font-family:Inter;font-weight:" +
      p.slice(6, 9) +
      ";src:url(data:font/woff;base64," +
      base(p) +
      ")}",
  )
  .join("");
const html =
  '<!doctype html><html lang="pt-BR"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Wave</title><!--' +
  read("LICENSE") +
  "--><style>" +
  fonts +
  files.find((f) => f.path.endsWith(".css")).text +
  '</style><body><div id="root"></div><script>' +
  files.find((f) => f.path.endsWith(".js")).text.replaceAll("</script", "<\\/script") +
  "</script></body></html>";
fs.writeFileSync("Wave.html", html);
console.log(html.length);
