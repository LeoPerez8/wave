import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

import { testDatabaseImage } from "@wave/client/testing";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";

const require = createRequire(import.meta.url);
const skia = createRequire(require.resolve("@shopify/react-native-skia/package.json"));
const data = new Map([
  ["/canvas/data/sql-wasm.wasm", require.resolve("sql.js/dist/sql-wasm.wasm")],
  ["/canvas/data/canvaskit.wasm", skia.resolve("canvaskit-wasm/bin/full/canvaskit.wasm")],
  ...["300Light", "400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"].map(
    (weight): [string, string] => {
      const font = `Inter_${weight}.ttf`;
      return [
        `/canvas/data/fonts/${font}`,
        require.resolve(`@expo-google-fonts/inter/${weight}/${font}`),
      ];
    },
  ),
]);
const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

/** Serve an SPA export and dependency assets, never the developer's public snapshot. */
export const serveCanvasExport = async (directory: string) => {
  const fixture = await createFastAgainFixture();
  let image: Uint8Array;
  try {
    image = testDatabaseImage(fixture.db);
  } finally {
    fixture.close();
  }
  const root = path.resolve(directory);
  const server = createServer((req, res) => {
    void (async () => {
      const pathname = decodeURIComponent(new URL(req.url!, "http://localhost").pathname);
      if (pathname === "/canvas/data/wave.db") {
        res.writeHead(200, { "Content-Type": "application/octet-stream" }).end(image);
        return;
      }
      let file = data.get(pathname);
      if (!file) {
        if (pathname.startsWith("/canvas/data/")) throw new Error("Unknown canvas data file");
        file = path.resolve(root, `.${pathname}`);
        if (file !== root && !file.startsWith(root + path.sep)) throw new Error("Outside export");
        const info = await stat(file).catch(() => null);
        if (!info?.isFile()) {
          if (!req.headers.accept?.includes("text/html")) throw new Error("Missing asset");
          file = path.join(root, "index.html");
        }
      }
      await stat(file);
      res.setHeader("Content-Type", mime[path.extname(file)] ?? "application/octet-stream");
      const stream = createReadStream(file);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    })().catch(() => {
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
};
