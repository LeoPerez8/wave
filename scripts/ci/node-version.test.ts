import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// One Node version for CI and local work (docs/spec.md, Build and CI): `.node-version` names it,
// every setup-node step reads that file, and package.json's engines agree.

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflows = join(root, ".github/workflows");
const pinned = readFileSync(join(root, ".node-version"), "utf8").trim();

/** Each `- ` step of every workflow, with its file. */
const steps = readdirSync(workflows)
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) =>
    readFileSync(join(workflows, name), "utf8")
      .split(/\n(?=\s*- )/)
      .map((step) => ({ name, step })),
  );

describe("the Node version", () => {
  it("is one major in .node-version", () => {
    assert.match(pinned, /^\d+$/);
  });

  it("is read by every setup-node step, and no workflow sets one of its own", () => {
    const setups = steps.filter(({ step }) => /uses: actions\/setup-node@/.test(step));
    assert.ok(setups.length > 0);
    for (const { name, step } of setups)
      assert.match(step, /\n\s*node-version-file: \.node-version\s*(\n|$)/, name);
    const own = steps.filter(({ step }) => /\n\s*node-version:/.test(step));
    assert.deepEqual(
      own.map(({ name }) => name),
      [],
    );
  });

  it("is the floor of package.json's engines", () => {
    const engines = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).engines;
    assert.equal(engines.node, `>=${pinned}`);
  });
});
