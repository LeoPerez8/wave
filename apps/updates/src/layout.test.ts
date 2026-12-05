import assert from "node:assert/strict";
import { it } from "node:test";
import { WAVE_UPDATES_ORIGIN } from "@wave/core";
import { UPDATES_ORIGIN } from "./layout.ts";

it("keeps the publish scripts' Worker origin aligned with Core", () => {
  assert.equal(UPDATES_ORIGIN, WAVE_UPDATES_ORIGIN);
});
