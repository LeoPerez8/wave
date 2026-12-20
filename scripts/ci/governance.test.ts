import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { assess } from "./governance.ts";
import template from "./main-ruleset.json" with { type: "json" };

it("stages main rules disabled without a blanket exception", () => {
  assert.equal(template.enforcement, "disabled");
  assert.deepEqual(template.bypass_actors, []);
  assert.deepEqual(template.conditions.ref_name, { include: ["refs/heads/main"], exclude: [] });
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(workflow, /pr-checks:\s+name: PR checks\s/);
  const results = assess(
    template.rules,
    {
      default_workflow_permissions: "read",
      can_approve_pull_request_reviews: false,
    },
    {
      secret_scanning: { status: "enabled" },
      secret_scanning_push_protection: { status: "enabled" },
    },
  );
  assert.ok(Object.values(results).every((value) => value === true));
});

it("distinguishes hidden settings from missing rules and rejects a different check provider", () => {
  assert.ok(Object.values(assess()).every((value) => value === undefined));
  const results = assess(
    [
      {
        type: "required_status_checks",
        parameters: { required_status_checks: [{ context: "PR checks", integration_id: 1 }] },
      },
    ],
    { default_workflow_permissions: "write", can_approve_pull_request_reviews: true },
    {
      secret_scanning: { status: "disabled" },
      secret_scanning_push_protection: { status: "disabled" },
    },
  );
  assert.ok(Object.values(results).every((value) => value === false));
});
