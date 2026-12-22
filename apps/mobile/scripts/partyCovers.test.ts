import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { createCovers, type CoverAnswer } from "./partyCovers.ts";

class Tile {
  textContent = "\u266b";
  className = "";
  isConnected = true;
  style = { backgroundImage: "" };
  setAttribute() {}
}
const cover = (tile: unknown) => (tile as Tile).style.backgroundImage;

/** A browser where the test says which tiles are on screen. */
const browser = (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const watched = new Set<unknown>();
  let report!: (entries: { target: unknown; isIntersecting: boolean }[]) => void;
  Object.assign(globalThis, {
    document: { createElement: () => new Tile() },
    IntersectionObserver: class {
      constructor(listener: typeof report) {
        report = listener;
      }
      observe(tile: unknown) {
        watched.add(tile);
      }
      unobserve(tile: unknown) {
        watched.delete(tile);
      }
    },
  });
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  return {
    show: async (tiles: readonly unknown[], isIntersecting = true) => {
      report(
        tiles.filter((tile) => watched.has(tile)).map((target) => ({ target, isIntersecting })),
      );
      await settle();
    },
    pass: async (ms: number) => {
      for (let left = ms; left > 0; left -= 500) {
        t.mock.timers.tick(Math.min(left, 500));
        await settle();
      }
    },
  };
};
const everything = (ids: readonly string[]): CoverAnswer => ({
  covers: Object.fromEntries(ids.map((id) => [id, "IMAGE" + id])),
  later: [],
  held: [],
});

test("scrolling through 100 songs takes five requests, each led by the rows on screen", async (t) => {
  const page = browser(t);
  const asked: string[][] = [];
  const covers = createCovers(
    async (ids) => {
      asked.push([...ids]);
      return everything(ids);
    },
    () => 10,
  );
  const tiles = Array.from({ length: 100 }, (_, i) => covers.art("s" + i));
  await page.show(tiles.slice(40, 52));
  assert.deepEqual(
    asked[0]?.slice(0, 13),
    [...Array(13).keys()].map((i) => "s" + (40 + i)),
  );
  for (let top = 0; top < 100; top += 10) await page.show(tiles.slice(top, top + 12));
  assert.equal(asked.length, 5);
  assert.ok(asked.every((ids) => ids.length <= 24));
  assert.equal(new Set(asked.flat()).size, 100);
  assert.equal(cover(tiles[99]), 'url("data:image/jpeg;base64,IMAGEs99")');
  assert.equal((tiles[99] as unknown as Tile).textContent, "");
});

test("one request at a time, and never past the minute's allowance", async (t) => {
  const page = browser(t);
  let asked = 0;
  let answer!: () => void;
  const covers = createCovers(
    (ids) => {
      asked++;
      return new Promise((resolve) => (answer = () => resolve(everything(ids))));
    },
    () => 2,
  );
  const tiles = Array.from({ length: 72 }, (_, i) => covers.art("s" + i));
  await page.show(tiles);
  await page.pass(5000);
  assert.equal(asked, 1);
  answer();
  await page.pass(500);
  assert.equal(asked, 2);
  answer();
  await page.pass(50_000);
  assert.equal(asked, 2);
  await page.pass(10_000);
  assert.equal(asked, 3);
});

test("a late cover is asked for again a few times, one that doesn't exist only once", async (t) => {
  const page = browser(t);
  const asked: string[][] = [];
  let up = false;
  const covers = createCovers(
    async (ids) => {
      asked.push([...ids]);
      return up
        ? everything(ids)
        : { covers: {}, later: ids.filter((id) => id !== "none"), held: [] };
    },
    () => 10,
  );
  const [slow, none] = [covers.art("slow"), covers.art("none")];
  await page.show([slow, none]);
  assert.deepEqual(asked, [["slow", "none"]]);
  await page.pass(300_000);
  assert.deepEqual(asked, [["slow", "none"], ["slow"], ["slow"], ["slow"]]);
  assert.equal((slow as unknown as Tile).textContent, "\u266b");
  assert.equal(cover(slow), "");
  // The connection is back, so the ones given up get their tries again.
  up = true;
  covers.retry();
  await page.pass(500);
  assert.deepEqual(asked.slice(4), [["slow"]]);
  assert.match(cover(slow), /IMAGEslow/);
});

test("a request that fails keeps the placeholder and is bounded too", async (t) => {
  const page = browser(t);
  let asked = 0;
  const covers = createCovers(
    async () => {
      asked++;
      throw new Error("offline");
    },
    () => 10,
  );
  const tile = covers.art("a");
  await page.show([tile]);
  await page.pass(300_000);
  assert.equal(asked, 4);
  assert.equal(cover(tile), "");
});

test("a song shown in two places loads once, and a redraw keeps its tile", async (t) => {
  const page = browser(t);
  const asked: string[][] = [];
  const covers = createCovers(
    async (ids) => {
      asked.push([...ids]);
      return everything(ids);
    },
    () => 10,
  );
  const [row, playing] = [covers.art("a"), covers.art("a", "playing")];
  assert.notEqual(row, playing);
  await page.show([row, playing]);
  assert.deepEqual(asked, [["a"]]);
  assert.equal(cover(row), cover(playing));
  assert.equal(covers.art("a"), row);
  // Drawn after it loaded, and a song the phone gave no id.
  assert.equal(cover(covers.art("a", "mine")), cover(row));
  assert.equal(cover(covers.art(null, "playing")), "");
  await page.pass(60_000);
  assert.equal(asked.length, 1);
});

test("rows gone from the page are neither loaded ahead nor kept forever", async (t) => {
  const page = browser(t);
  const asked: string[][] = [];
  const covers = createCovers(
    async (ids) => {
      asked.push([...ids]);
      return everything(ids);
    },
    () => 100,
  );
  const gone = covers.art("gone");
  (gone as unknown as Tile).isConnected = false;
  const first = covers.art("first");
  await page.show([first]);
  assert.deepEqual(asked, [["first"]]);
  (first as unknown as Tile).isConnected = false;
  const tiles = Array.from({ length: 400 }, (_, i) => covers.art("s" + i));
  await page.show(tiles);
  await page.pass(1000);
  assert.notEqual(covers.art("first"), first);
  assert.equal(covers.art("s0"), tiles[0]);
});

test("covers the phone won't download now wait for its word, without a request or a try", async (t) => {
  const page = browser(t);
  const asked: string[][] = [];
  let allowed = false;
  const covers = createCovers(
    async (ids) => {
      asked.push([...ids]);
      const online = ids.filter((id) => id.startsWith("yt"));
      return allowed ? everything(ids) : { covers: {}, later: [], held: online };
    },
    () => 10,
  );
  const tiles = [covers.art("yt1"), covers.art("bare")];
  await page.show(tiles);
  await page.pass(300_000);
  assert.deepEqual(asked, [["yt1", "bare"]]);
  // A change of mind before the phone's word arrived holds them again, however often.
  for (let i = 0; i < 6; i++) {
    covers.allowed();
    await page.pass(500);
  }
  assert.equal(asked.length, 7);
  allowed = true;
  covers.allowed();
  await page.pass(500);
  assert.deepEqual(
    asked.slice(1),
    Array.from({ length: 7 }, () => ["yt1"]),
  );
  assert.match(cover(tiles[0]), /IMAGEyt1/);
});

test("permission that arrives while a batch is on its way isn't missed", async (t) => {
  const page = browser(t);
  const answers: ((answer: CoverAnswer) => void)[] = [];
  const covers = createCovers(
    () => new Promise((resolve) => answers.push(resolve)),
    () => 10,
  );
  const tile = covers.art("yt");
  await page.show([tile]);
  covers.allowed();
  answers[0]!({ covers: {}, later: [], held: ["yt"] });
  await page.pass(500);
  assert.equal(answers.length, 2);
  answers[1]!(everything(["yt"]));
  await page.pass(500);
  assert.match(cover(tile), /IMAGEyt/);
});

test("a long scroll keeps a bounded number of covers, and a row that lost its asks again", async (t) => {
  const page = browser(t);
  const asked: string[][] = [];
  const covers = createCovers(
    async (ids) => {
      asked.push([...ids]);
      return everything(ids);
    },
    () => 10,
  );
  const tiles = Array.from({ length: 3000 }, (_, i) => covers.art("s" + i));
  const playing = covers.art("s0", "now");
  await page.show([playing]);
  const painted = () => tiles.filter((tile) => cover(tile)).length;
  let most = 0;
  const visit = async (top: number) => {
    const screen = tiles.slice(top, top + 12);
    await page.show(screen);
    await page.pass(6000);
    assert.ok(
      screen.every((tile) => cover(tile)),
      `row ${top} on screen has its cover`,
    );
    most = Math.max(most, painted());
    return screen;
  };
  let screen: unknown[] = [];
  for (let top = 0; top < 3000; top += 12) {
    const next = await visit(top);
    await page.show(screen, false);
    screen = next;
  }
  assert.ok(most <= 330, `${most} covers kept`);
  assert.match(cover(playing), /IMAGEs0/);
  assert.equal(cover(tiles[600]), "");
  assert.equal((tiles[600] as unknown as Tile).textContent, "\u266b");
  // The rows just left are still there, without another request.
  const before = asked.length;
  await page.show(screen, false);
  await visit(2900);
  assert.equal(asked.length, before);
  await visit(600);
  assert.equal(asked.length, before + 1);
});

test("with only rows gone from the page near, nothing is asked for", async (t) => {
  const page = browser(t);
  let asked = 0;
  const covers = createCovers(
    async (ids) => {
      asked++;
      return everything(ids);
    },
    () => 10,
  );
  const gone = covers.art("gone");
  covers.art("last");
  (gone as unknown as Tile).isConnected = false;
  await page.show([gone]);
  await page.pass(5000);
  assert.equal(asked, 0);
});
