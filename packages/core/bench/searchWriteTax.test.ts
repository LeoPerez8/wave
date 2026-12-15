/**
 * Search's write tax (#2248): keeping the lookup up to date costs each incremental Library change
 * work in proportion to the rows it changes, never a pass over the whole Library. Counted in
 * entries filed (exact) and bounded in time against the same run's full build (median of five
 * runs, loose enough for a loaded machine, tight enough that re-filing the Library fails).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { measureWriteTax, nearestRank, writeTaxRun } from "./searchWriteTax.ts";

const SONGS = 10_000;

test("each incremental change files only the entries it changes", () => {
  const run = writeTaxRun("after", SONGS);
  assert.equal(run.build.filed, run.build.prepared, "a build files every entry once");
  assert.equal(run.batch.prepared, 200);
  assert.ok(run.batch.filed <= 200, `a 200-song scan batch filed ${run.batch.filed}`);
  assert.ok(run.tagEdit.filed <= 1, `a tag edit filed ${run.tagEdit.filed}`);
  assert.ok(run.download.filed <= 1, `a download filed ${run.download.filed}`);
  assert.equal(run.deletion.filed, 0, "a deletion files nothing");
});

test("incremental changes cost a small share of a full build", () => {
  const { after } = measureWriteTax(SONGS, 5);
  const median = (work: "build" | "batch" | "tagEdit" | "download" | "deletion") =>
    nearestRank(
      after.map((run) => run[work].ms),
      0.5,
    );
  const build = median("build");
  assert.ok(median("batch") <= build * 0.25, `batch ${median("batch")} ms, build ${build} ms`);
  for (const work of ["tagEdit", "download", "deletion"] as const)
    assert.ok(median(work) <= build * 0.05, `${work} ${median(work)} ms, build ${build} ms`);
});
