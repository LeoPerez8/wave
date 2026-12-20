import assert from "node:assert/strict";
import { it } from "node:test";
import { assess } from "./governance.ts";

it("accepts read-only defaults and enabled secret protections", () => {
  const results = assess(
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

it("distinguishes unavailable settings from disabled protections", () => {
  assert.ok(Object.values(assess()).every((value) => value === undefined));
  const results = assess(
    { default_workflow_permissions: "write", can_approve_pull_request_reviews: true },
    {
      secret_scanning: { status: "disabled" },
      secret_scanning_push_protection: { status: "disabled" },
    },
  );
  assert.ok(Object.values(results).every((value) => value === false));
});
