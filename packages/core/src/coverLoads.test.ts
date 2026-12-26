import assert from "node:assert/strict";
import { test } from "node:test";

import { createCoverLoads } from "./index.ts";

const phone = () => {
  const lines: string[] = [];
  const clock = { now: 0, route: "/playlists/playlist/7" };
  const loads = createCoverLoads({
    now: () => clock.now,
    route: () => clock.route,
    write: (line) => lines.push(line),
  });
  /** A cover whose view starts after [start] ms and shows [load] ms later. */
  const cover = (
    address: string,
    cache: "memory" | "disk" | "none",
    start: number,
    load: number,
  ) => {
    const asked = loads.asked();
    clock.now += start;
    asked.started();
    clock.now += load;
    asked.loaded(address, cache);
    return asked;
  };
  return { lines, clock, loads, cover };
};

test("a screen's covers make one line: where they came from, and each part of their wait", () => {
  const { lines, loads, cover } = phone();
  cover("https://covers.example/a", "none", 10, 200);
  cover("https://covers.example/b", "none", 20, 40);
  cover("https://covers.example/a", "memory", 5, 1);
  cover("https://covers.example/c", "disk", 6, 8);
  cover("content://covers/d", "none", 7, 9);
  loads.flush();
  assert.deepEqual(lines, [
    "Song covers on /playlists/playlist/7, p50/p90/max: " +
      "2 from the network (start 20/20/20 ms, load 200/200/200 ms, 1 over 100 ms); " +
      "1 from memory (start 5/5/5 ms, load 1/1/1 ms, 0 over 100 ms); " +
      "1 from the image cache (start 6/6/6 ms, load 8/8/8 ms, 0 over 100 ms); " +
      "1 from their files (start 7/7/7 ms, load 9/9/9 ms, 0 over 100 ms)",
  ]);
  assert.ok(!lines[0]!.includes("example"), "no address is logged");
  loads.flush();
  assert.equal(lines.length, 1, "nothing new, no line");
});

test("a row that goes before its cover shows is counted apart, and one that showed it isn't", () => {
  const { lines, clock, loads, cover } = phone();
  cover("content://covers/a", "none", 1, 1).left();
  const gone = loads.asked();
  clock.now += 300;
  gone.left();
  gone.loaded("content://covers/b", "none");
  loads.asked().failed();
  loads.flush();
  assert.match(
    lines[0]!,
    /: 1 from their files .*; 1 rows left first \(after 300\/300\/300 ms\); 1 failed$/,
  );
});

test("a cover counts on the screen that asked for it", () => {
  const { lines, clock, loads } = phone();
  const asked = loads.asked();
  clock.route = "/";
  asked.loaded("content://covers/a", "memory");
  loads.asked().loaded("content://covers/a", "memory");
  loads.flush();
  assert.deepEqual(
    lines.map((line) => line.split(",")[0]),
    ["Song covers on /playlists/playlist/7", "Song covers on /"],
  );
});
