import assert from "node:assert/strict";
import { test } from "node:test";

import { GENRE_FAMILIES, genreFamily } from "@wave/core";

import { blocks } from "./lastfm2020.ts";

/** Labels that are a family of their own: rock and electronic music both claim them. */
const ALONE: readonly string[] = ["Industrial"];

test("every label of the Last.fm index is in one of Core's families", () => {
  const curated = new Set(GENRE_FAMILIES.map((family) => family.key));
  const labels = new Set(
    blocks.flatMap((block) => block.split("\n").map((line) => line.split("\t")[2] ?? "")),
  );
  labels.delete("");
  assert.ok(labels.size > 0);
  const outside = [...labels].filter((label) => !curated.has(genreFamily(label)?.key ?? ""));
  assert.deepEqual(outside, ALONE);
});
