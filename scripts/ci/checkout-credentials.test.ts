import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";

// Match the block-style steps used in Wave's workflows and composite actions.
// Identify each checkout by ref too: Apply autofix checks out both the base and the PR.
function retainedCredentials(file: string, source: string): string[] {
  const retained: string[] = [];
  let job = "";
  const yaml = source.replace(/\r/g, "").replace(/^ *(?:#.*)?\n/gm, "");
  for (const block of yaml.split(/\n(?=  [\w-]+: *$| +- )/m)) {
    const key = /^  ([\w-]+): *$/m.exec(block);
    if (key) job = key[1]!;
    if (!/^\s*(?:- +)?uses: +["']?actions\/checkout@/im.test(block)) continue;
    const inputs = /^( +)with: *(?:#.*)?((?:\n\1 .*)*)/m.exec(block)?.[2] ?? "";
    if (/^ +persist-credentials: +false *(?:#.*)?$/m.test(inputs)) continue;
    const ref = /^ +ref: +(.+)$/m.exec(inputs)?.[1]?.trim();
    retained.push([file, job, ref].join(":"));
  }
  return retained;
}

it("checks composite steps individually, including checkout with default inputs", () => {
  const action = [
    "runs:",
    "  using: composite",
    "  steps:",
    "    - uses: actions/checkout@v5",
    "    - name: Read source",
    "      uses: actions/checkout@v5",
    "      with:",
    "        persist-credentials: false",
    "    - uses: actions/checkout@v5",
    "      with:",
    "        persist-credentials: true",
  ];
  assert.deepEqual(retainedCredentials("action.yml", action.join("\n")), [
    "action.yml:steps:",
    "action.yml:steps:",
  ]);
});

it("only keeps checkout credentials for the three pushes", () => {
  const cwd = join(import.meta.dirname, "../../.github");
  const files = globSync(["workflows/*.{yml,yaml}", "actions/**/action.{yml,yaml}"], { cwd });
  const retained = files.flatMap((file) =>
    retainedCredentials(file.replaceAll("\\", "/"), readFileSync(join(cwd, file), "utf8")),
  );
  assert.deepEqual(retained.toSorted(), [
    "workflows/ci.yml:autofix-apply:${{ github.event.pull_request.head.sha }}",
    "workflows/ci.yml:version:${{ github.ref }}",
    "workflows/promote.yml:promote:main",
  ]);
});
