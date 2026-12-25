import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Issue, weeklyFailure } from "./weekly-failure.ts";

const RUN = "https://github.com/LeoPerez8/wave/actions/runs/90";
const job = (name: string, conclusion: string | null) => ({
  name,
  conclusion,
  html_url: `${RUN}/job/${name.length}`,
});
const BOT = "github-actions[bot]";
const failure = (version: string, issues: Issue[] = []) =>
  weeklyFailure({
    version,
    runUrl: RUN,
    jobs: [
      job("Checks", "success"),
      job("Desktop", "skipped"),
      job("Mobile / Release gate", "failure"),
      job("Android candidate / Android APK", "cancelled"),
      job("Report the failure", null),
    ],
    issues,
  });

describe("a failed weekly promotion", () => {
  it("opens an issue with the version, the failed jobs and the links", () => {
    const { title, body, issue } = failure("v2.39.0");
    assert.equal(issue, undefined);
    assert.equal(title, "Weekly promotion of v2.39.0 failed");
    assert.ok(body.includes(`[Mobile / Release gate](${RUN}/job/21)`), body);
    assert.ok(body.includes("Android candidate / Android APK"), body);
    assert.ok(body.includes(RUN));
    assert.doesNotMatch(body, /Checks|Desktop|Report the failure/);
  });

  it("comments on the version's issue the next time, the same for its -ti and stable tags", () => {
    const own = { number: 7, title: failure("v2.39.0-ti").title, state: "open", user: BOT };
    assert.deepEqual(failure("v2.39.0", [own]).issue, own);
    assert.equal(failure("v2.40.0", [own]).issue, undefined);
  });

  it("doesn't take an issue somebody else opened under that title", () => {
    const { title } = failure("v2.39.0");
    const other = { number: 7, title, state: "open", user: "someone" };
    assert.equal(failure("v2.39.0", [other]).issue, undefined);
  });

  it("says so when it failed before it had a version", () => {
    for (const version of ["", "anything else"])
      assert.equal(failure(version).title, "Weekly promotion failed before it picked a version");
  });
});
