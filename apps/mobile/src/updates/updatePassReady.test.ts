import assert from "node:assert/strict";
import { it } from "node:test";
import { createRetryableReadiness } from "./updatePassReady.ts";

it("asks for the account again after the first session read fails", async () => {
  let calls = 0;
  const ready = createRetryableReadiness(
    async () => {
      if (++calls === 1) throw new Error("Session unavailable");
    },
    () => {},
  );

  await ready();
  assert.equal(calls, 1);
  await ready();
  assert.equal(calls, 2);
  await ready();
  assert.equal(calls, 2);
});
