import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { stackTransition } from "./index.ts";

describe("stackTransition", () => {
  test("full effects keep the platform's slide: no animation is set", () => {
    assert.deepEqual(stackTransition("full"), {});
  });

  test("simple effects show a pushed or popped screen at once", () => {
    assert.deepEqual(stackTransition("simple"), { animation: "none" });
  });

  test("a page a flight opens fades over its list, unless effects are simple", () => {
    assert.deepEqual(stackTransition("full", true), { animation: "fade" });
    assert.deepEqual(stackTransition("simple", true), { animation: "none" });
    assert.equal(stackTransition("full", true), stackTransition("full", true));
  });

  test("the same effects give the same object, so stack options keep their identity", () => {
    assert.equal(stackTransition("simple"), stackTransition("simple"));
    assert.equal(stackTransition("full"), stackTransition("full"));
  });
});
