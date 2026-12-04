import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createArtworkProxy } from "./artworkProxy.ts";

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const LARGE = "https://cdn-images.dzcdn.net/large.jpg";

type Track = { id: number; title: string; artist: string; album: string; albumId: number };

const snapshot = (folder: string, name: string, tracks: Track[]): string => {
  const file = join(folder, name);
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE albums (id INTEGER PRIMARY KEY, title TEXT);
    CREATE TABLE tracks (id INTEGER PRIMARY KEY, title TEXT, artist_credit TEXT,
      album_id INTEGER, duration_ms INTEGER);`);
  for (const t of tracks) {
    db.prepare("INSERT OR IGNORE INTO albums (id, title) VALUES (?, ?)").run(t.albumId, t.album);
    db.prepare("INSERT INTO tracks VALUES (?, ?, ?, ?, ?)").run(
      t.id,
      t.title,
      t.artist,
      t.albumId,
      120000,
    );
  }
  db.close();
  return file;
};

/** A provider that knows one song and answers its cover with `image`. */
const provider = (image: Buffer = PNG) => {
  const asked: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    if (url === LARGE) return new Response(new Uint8Array(image));
    return Response.json({
      data: [
        {
          id: 2,
          title: "Road",
          artist: { name: "Nick Drake" },
          album: { id: 20, title: "Pink Moon", cover_xl: LARGE, cover_medium: LARGE },
        },
        {
          id: 3,
          title: "Road",
          artist: { name: "Nick Drake" },
          album: { id: 21, title: "Pink Moon (Remaster)", cover_xl: LARGE, cover_medium: LARGE },
        },
      ],
    });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
};

const serve = async (proxy: ReturnType<typeof createArtworkProxy>) => {
  let passed = 0;
  const server = createServer((req, res) => {
    void proxy(req, res, () => {
      passed++;
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    request: (path: string, init?: RequestInit) => globalThis.fetch(base + path, init),
    passed: () => passed,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};

const setup = (t: { after: (fn: () => void) => void }) => {
  const folder = mkdtempSync(join(tmpdir(), "wave-artwork-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return { folder, directory: join(folder, "cache") };
};

const pinkMoon: Track[] = [
  { id: 1, title: "Road", artist: "Nick Drake", album: "Pink Moon", albumId: 7 },
];

test("an album's cover comes from the lookup for its songs and is kept on disk", async (t) => {
  const { folder, directory } = setup(t);
  const { fetch, asked } = provider();
  const server = await serve(
    createArtworkProxy({ snapshot: snapshot(folder, "a.db", pinkMoon), directory, fetch }),
  );
  t.after(server.close);

  const response = await server.request("/canvas/artwork/album/7");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
  assert.equal(asked.length, 2);
  const [search = "", download] = asked;
  assert.match(search, /^https:\/\/api\.deezer\.com\/search\/track\?/);
  assert.match(decodeURIComponent(search), /Road/);
  assert.equal(download, LARGE);
  assert.equal(readdirSync(directory).filter((f) => f.endsWith(".image")).length, 1);
});

test("a cached cover is served without asking the provider, even from a new snapshot", async (t) => {
  const { folder, directory } = setup(t);
  const first = provider();
  const warm = await serve(
    createArtworkProxy({
      snapshot: snapshot(folder, "a.db", pinkMoon),
      directory,
      fetch: first.fetch,
    }),
  );
  await (await warm.request("/canvas/artwork/album/7")).arrayBuffer();
  await warm.close();

  // A fresh snapshot gives the same songs new row ids; the cache is keyed by their metadata.
  const renumbered = pinkMoon.map((track) => ({ ...track, id: 40, albumId: 93 }));
  const unexpected = (async () =>
    assert.fail("should serve the cached cover")) as typeof globalThis.fetch;
  const cold = await serve(
    createArtworkProxy({
      snapshot: snapshot(folder, "b.db", renumbered),
      directory,
      fetch: unexpected,
    }),
  );
  t.after(cold.close);
  const response = await cold.request("/canvas/artwork/album/93");
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
});

test("albums with different songs keep different cache entries", async (t) => {
  const { folder, directory } = setup(t);
  const { fetch } = provider();
  const tracks = [
    ...pinkMoon,
    { id: 2, title: "Road", artist: "Nick Drake", album: "Pink Moon (Remaster)", albumId: 8 },
  ];
  const server = await serve(
    createArtworkProxy({ snapshot: snapshot(folder, "a.db", tracks), directory, fetch }),
  );
  t.after(server.close);
  await (await server.request("/canvas/artwork/album/7")).arrayBuffer();
  await (await server.request("/canvas/artwork/album/8")).arrayBuffer();
  const entries = readdirSync(directory).filter((f) => f.endsWith(".image"));
  assert.equal(entries.length, 2);
});

test("anything other than an album cover lookup is refused without a provider request", async (t) => {
  const { folder, directory } = setup(t);
  const { fetch, asked } = provider();
  const server = await serve(
    createArtworkProxy({ snapshot: snapshot(folder, "a.db", pinkMoon), directory, fetch }),
  );
  t.after(server.close);

  const refusals: [string, RequestInit | undefined, number][] = [
    ["/canvas/artwork/album/7", { method: "POST" }, 405],
    ["/canvas/artwork/album/7", { method: "DELETE" }, 405],
    ["/canvas/artwork/album/abc", undefined, 400],
    ["/canvas/artwork/album/0", undefined, 400],
    ["/canvas/artwork/album/07", undefined, 400],
    ["/canvas/artwork/album/7?url=https://example.com/x.jpg", undefined, 400],
    ["/canvas/artwork/album/..%2F..%2Fwave.db", undefined, 400],
    ["/canvas/artwork/artist/7", undefined, 400],
    ["/canvas/artwork/album/999", undefined, 404],
  ];
  for (const [path, init, status] of refusals) {
    const response = await server.request(path, init);
    await response.arrayBuffer();
    assert.equal(response.status, status, `${init?.method ?? "GET"} ${path}`);
  }
  assert.deepEqual(asked, []);
  assert.equal(server.passed(), 0);
});

test("requests outside the artwork endpoint go on to Metro", async (t) => {
  const { folder, directory } = setup(t);
  const { fetch, asked } = provider();
  const server = await serve(
    createArtworkProxy({ snapshot: snapshot(folder, "a.db", pinkMoon), directory, fetch }),
  );
  t.after(server.close);
  const response = await server.request("/index.bundle?platform=web");
  assert.equal(response.status, 204);
  assert.equal(server.passed(), 1);
  assert.deepEqual(asked, []);
});

test("a download that isn't an image is not served or cached, and not retried at once", async (t) => {
  const { folder, directory } = setup(t);
  const { fetch, asked } = provider(Buffer.from("<html>not a cover</html>"));
  const server = await serve(
    createArtworkProxy({ snapshot: snapshot(folder, "a.db", pinkMoon), directory, fetch }),
  );
  t.after(server.close);
  const first = await server.request("/canvas/artwork/album/7");
  await first.arrayBuffer();
  assert.equal(first.status, 404);
  const again = await server.request("/canvas/artwork/album/7");
  await again.arrayBuffer();
  assert.equal(again.status, 404);
  assert.equal(asked.length, 2, "the second request waits out the miss");
  const cached = existsSync(directory) ? readdirSync(directory) : [];
  assert.deepEqual(cached, []);
});
