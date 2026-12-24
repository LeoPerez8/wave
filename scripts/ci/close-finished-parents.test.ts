import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { finishedParents, type OpenIssue } from "./close-finished-parents.ts";

const issue = (number: number, total: number, completed: number, parent?: number): OpenIssue => ({
  id: `I_${number}`,
  number,
  parent: parent === undefined ? null : { id: `I_${parent}` },
  subIssuesSummary: { total, completed },
});
const numbers = (issues: OpenIssue[]) => issues.map(({ number }) => number);

describe("finishedParents", () => {
  it("closes a parent whose sub-issues are all closed", () => {
    assert.deepEqual(numbers(finishedParents([issue(1, 3, 3)], ["I_1"])), [1]);
  });

  it("leaves a parent with an open sub-issue, and an issue with none", () => {
    const open = [issue(1, 3, 2), issue(2, 0, 0)];
    assert.deepEqual(finishedParents(open, ["I_1", "I_2"]), []);
    assert.deepEqual(finishedParents(open), []);
  });

  it("follows the chain up while each parent's last open sub-issue is the one just closed", () => {
    const open = [issue(1, 2, 0), issue(2, 2, 1, 1), issue(3, 4, 3, 2), issue(4, 1, 1, 3)];
    assert.deepEqual(numbers(finishedParents(open, ["I_4"])), [4, 3, 2]);
  });

  it("leaves a parent that is already closed", () => {
    assert.deepEqual(finishedParents([issue(1, 1, 1)], ["I_9"]), []);
  });

  it("checks only the closed issue's parent and those above it", () => {
    const open = [issue(1, 1, 1), issue(2, 1, 1)];
    assert.deepEqual(numbers(finishedParents(open, ["I_2"])), [2]);
  });

  it("sweeps every open parent once, whatever order they come in", () => {
    const open = [issue(1, 2, 0), issue(2, 1, 1, 1), issue(3, 1, 1, 1), issue(4, 2, 1)];
    assert.deepEqual(numbers(finishedParents(open)).toSorted(), [1, 2, 3]);
    assert.deepEqual(numbers(finishedParents(open.toReversed())).toSorted(), [1, 2, 3]);
  });
});
