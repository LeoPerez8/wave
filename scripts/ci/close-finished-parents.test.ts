import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  closeFinishedAbove,
  finishedParents,
  type OpenIssue,
  type Parent,
} from "./close-finished-parents.ts";

const issue = (number: number, total: number, completed: number, parent?: number): OpenIssue => ({
  id: `I_${number}`,
  number,
  parent: parent === undefined ? null : { id: `I_${parent}` },
  subIssuesSummary: { total, completed },
});
const numbers = (issues: OpenIssue[]) => issues.map(({ number }) => number);

/** Issues as GitHub keeps them, each given as its parent's number: 0 for none. */
const tracker = (parents: Record<number, number>, closed: number[]) => {
  const done = new Set(closed);
  return {
    done,
    parentOf: (child: number): Parent | undefined => {
      const number = parents[child];
      if (!number) return undefined;
      const subIssues = Object.keys(parents).filter((key) => parents[Number(key)] === number);
      return {
        number,
        state: done.has(number) ? "CLOSED" : "OPEN",
        subIssuesSummary: {
          total: subIssues.length,
          completed: subIssues.filter((key) => done.has(Number(key))).length,
        },
      };
    },
  };
};

/** The parents a run from [issue] closes, in order. */
const closedFrom = (issue: number, { done, parentOf }: ReturnType<typeof tracker>) => {
  const closed: number[] = [];
  closeFinishedAbove(issue, parentOf, (number) => {
    done.add(number);
    closed.push(number);
  });
  return closed;
};

describe("closeFinishedAbove", () => {
  it("closes each finished parent in turn, up to one with an open sub-issue", () => {
    const issues = tracker({ 1: 0, 2: 1, 3: 2, 4: 3, 5: 1 }, [4]);
    assert.deepEqual(closedFrom(4, issues), [3, 2]);
  });

  it("does nothing for an issue with no parent", () => {
    assert.deepEqual(closedFrom(1, tracker({ 1: 0 }, [1])), []);
  });

  it("closes a grandparent whose two last sub-issues are closed by two runs at once", () => {
    const issues = tracker({ 1: 0, 2: 1, 3: 1, 4: 2, 5: 3 }, [4, 5]);
    const closed: number[] = [];
    closeFinishedAbove(4, issues.parentOf, (number) => {
      // The other run closes the sibling after this one has read its own parent.
      if (number === 2) issues.done.add(3);
      issues.done.add(number);
      closed.push(number);
    });
    assert.deepEqual(closed, [2, 1]);
  });

  it("goes past a parent an earlier run closed before it failed", () => {
    assert.deepEqual(closedFrom(3, tracker({ 1: 0, 2: 1, 3: 2 }, [3, 2])), [1]);
  });

  it("leaves a finished issue outside the chain", () => {
    const issues = tracker({ 1: 0, 2: 1, 3: 0, 4: 3 }, [2, 4]);
    assert.deepEqual(closedFrom(2, issues), [1]);
  });
});

describe("finishedParents", () => {
  it("leaves a parent with an open sub-issue, and an issue with none", () => {
    assert.deepEqual(finishedParents([issue(1, 3, 2), issue(2, 0, 0)]), []);
  });

  it("sweeps every open parent once, whatever order they come in", () => {
    const open = [issue(1, 2, 0), issue(2, 1, 1, 1), issue(3, 1, 1, 1), issue(4, 2, 1)];
    assert.deepEqual(numbers(finishedParents(open)).toSorted(), [1, 2, 3]);
    assert.deepEqual(numbers(finishedParents(open.toReversed())).toSorted(), [1, 2, 3]);
  });
});
