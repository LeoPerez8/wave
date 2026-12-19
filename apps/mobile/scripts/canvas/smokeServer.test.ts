import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { closeTestDatabase, openTestDatabaseImage } from "@wave/client/testing";
import { listSongs } from "@wave/client/db/libraryQueries";
import { serveCanvasExport } from "./smokeServer.ts";

test("the smoke serves SPA routes and dependency assets without exposing any snapshot", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "wave-canvas-smoke-"));
  await writeFile(path.join(directory, "index.html"), "<main>Canvas export</main>");
  await mkdir(path.join(directory, "canvas/data"), { recursive: true });
  await writeFile(path.join(directory, "canvas/data/wave.db"), "must never be served");
  const server = await serveCanvasExport(directory);
  try {
    for (const route of ["/", "/library/songs?state=song-card-open&db=empty"]) {
      const response = await fetch(server.url + route, { headers: { Accept: "text/html" } });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "<main>Canvas export</main>");
    }
    const wasm = await fetch(`${server.url}/canvas/data/sql-wasm.wasm`);
    assert.equal(wasm.headers.get("content-type"), "application/wasm");
    assert.deepEqual(
      new Uint8Array(await wasm.arrayBuffer()).slice(0, 4),
      new Uint8Array([0, 97, 115, 109]),
    );
    const image = await fetch(server.url + "/canvas/data/wave.db");
    assert.equal(image.status, 200);
    const db = await openTestDatabaseImage(new Uint8Array(await image.arrayBuffer()));
    try {
      assert.ok(listSongs(db).length > 0);
    } finally {
      closeTestDatabase(db);
    }
    for (const file of ["/canvas/data/snapshot.json", "/missing.js"]) {
      assert.equal((await fetch(server.url + file)).status, 404, file);
    }
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
