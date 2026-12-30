import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlaylistMark } from "@wave/core";

import { landingCover, landingStep } from "./landingStep.ts";

const here = { line: "Already here", spoken: "already here", trailing: { kind: "check" } };
const adds = { line: "3 of 8", spoken: "adds 5", trailing: { kind: "adds", text: "+5" } };

test("a cover lands only where there is one, it adds something and animations are on", () => {
  const lands = (mark: unknown, reduced = false) =>
    landingCover("cover", { mark: mark as PlaylistMark | null, reduced });
  assert.equal(lands(null), "cover");
  assert.equal(lands(adds), "cover");
  assert.equal(lands(here), undefined);
  assert.equal(lands(null, true), undefined);
  assert.equal(landingCover(undefined, { mark: null, reduced: false }), undefined);
});

test("the cover leaves once it is up, drawn and the song is in", () => {
  const up = { risen: true, ready: true, added: 1, late: false };
  assert.equal(landingStep(up), "fly");
  for (const missing of [{ risen: false }, { ready: false }, { added: undefined }]) {
    assert.equal(landingStep({ ...up, ...missing }), "wait");
    assert.equal(landingStep({ ...up, ...missing, late: true }), "close");
  }
  assert.equal(landingStep({ ...up, risen: false, added: 0 }), "close", "nothing was added");
});
