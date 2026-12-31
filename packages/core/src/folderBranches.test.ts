import assert from "node:assert/strict";
import { test } from "node:test";

import { folderBranches, type FolderBranchesInput } from "./index.ts";

const MUSIC = "/storage/emulated/0/Music";
const at = (name: string) => `${MUSIC}/${name}`;
const level = (input: Partial<FolderBranchesInput>) =>
  folderBranches({ folder: MUSIC, listing: [], excluded: [], roots: [MUSIC], shown: 30, ...input });

test("one branch per subfolder, by name, each in the Library or left out", () => {
  const { branches, more, note } = level({
    listing: ["Rock", "Ao vivo", "Demos"],
    excluded: [at("Demos")],
  });
  assert.deepEqual(
    branches.map(({ path, name, out }) => [path, name, out]),
    [
      [at("Ao vivo"), "Ao vivo", false],
      [at("Demos"), "Demos", true],
      [at("Rock"), "Rock", false],
    ],
  );
  assert.equal(more, null);
  assert.equal(note, null);
});

test("a folder counts the ones left out inside it", () => {
  const { branches } = level({
    listing: ["Rock", "Rock 2"],
    excluded: [at("Rock/Demos"), at("Rock/Live/1999")],
  });
  assert.deepEqual(
    branches.map(({ name, outInside }) => [name, outInside]),
    [
      ["Rock", 2],
      ["Rock 2", 0],
    ],
  );
});

test("while the folder is read, and when it can't be, the ones left out are there", () => {
  const excluded = [at("Demos"), at("Rock/Live")];
  for (const listing of ["reading", "unreadable", "unlisted"] as const) {
    const { branches, note } = level({ listing, excluded });
    assert.deepEqual(
      branches.map(({ path, out }) => [path, out]),
      [
        [at("Demos"), true],
        [at("Rock/Live"), true],
      ],
    );
    assert.equal(note, listing === "unreadable" ? "unreadable" : null);
  }
});

test("a folder left out that is no longer on the phone can still be put back", () => {
  const { branches } = level({ listing: ["Rock"], excluded: [at("Gone/Deep"), at("Rock/Live")] });
  assert.deepEqual(
    branches.map(({ path, name, out }) => [path, name, out]),
    [
      [at("Gone/Deep"), "Deep", true],
      [at("Rock"), "Rock", false],
    ],
  );
});

test("a long list opens in parts, which say how many folders wait and how many are left out", () => {
  const names = Array.from({ length: 100 }, (_, n) => `Disc ${String(n).padStart(3, "0")}`);
  const input = { listing: names, excluded: [at("Disc 050"), at("Disc 099")] };
  const first = level(input);
  assert.equal(first.branches.length, 30);
  assert.deepEqual(first.more, { folders: 70, out: 2 });
  assert.equal(level({ ...input, shown: 60 }).more?.out, 1);
  assert.equal(level({ ...input, shown: 120 }).more, null);
});

test("a part never leaves a single folder behind", () => {
  const names = Array.from({ length: 31 }, (_, n) => `Disc ${10 + n}`);
  const { branches, more } = level({ listing: names });
  assert.equal(branches.length, 31);
  assert.equal(more, null);
});

test("another music folder has its own tree", () => {
  const { branches } = level({ listing: ["Live", "Rock"], roots: [MUSIC, at("Live")] });
  assert.deepEqual(
    branches.map(({ name }) => name),
    ["Rock"],
  );
});

test("a folder with nothing inside says so", () => {
  assert.equal(level({ listing: [] }).note, "empty");
  assert.equal(level({ listing: "reading" }).note, null);
  assert.equal(level({ listing: ["Live"], roots: [MUSIC, at("Live")] }).note, "empty");
});

test("the trunk is full down to the last folder in the Library, and dashed below it", () => {
  const { branches } = level({
    listing: ["A", "B", "C", "D"],
    excluded: [at("B"), at("D")],
  });
  assert.deepEqual(
    branches.map(({ trunk }) => trunk),
    ["full", "full", "dashed", null],
  );
  const names = Array.from({ length: 40 }, (_, n) => `Disc ${10 + n}`);
  assert.equal(level({ listing: names }).branches.at(-1)!.trunk, "dashed");
});

test("the root of a storage volume joins its names once", () => {
  const { branches } = level({ folder: "/", listing: ["Music"], roots: ["/"] });
  assert.equal(branches[0]!.path, "/Music");
});
