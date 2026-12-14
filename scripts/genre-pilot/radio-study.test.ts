import { test } from "node:test";
import assert from "node:assert/strict";
import { capturedVideo, studyProfiles } from "./radio-study.ts";
const code = "USAAA2400001";
const other = "USAAA2400002";
const fields = { energy: 0, valence: 0.8 };
test("only a single video code or a direct link can supply a research profile", () => {
  const video = studyProfiles(
    new Map([
      [code, fields],
      [other, { energy: 1, valence: 1 }],
    ]),
    new Map([["known", code]]),
    [
      { id: "known", codes: [code, other] },
      { id: "partial", codes: [code.toLowerCase()] },
      { id: "tie", codes: [code, other] },
      { id: "repeated", codes: [code] },
      { id: "repeated", codes: [other] },
    ],
  );
  assert.deepEqual(video("known"), fields);
  assert.deepEqual(video("partial"), fields);
  assert.equal(video("tie"), undefined);
  assert.equal(video("repeated"), undefined);
  assert.equal(video("missing"), undefined);
});

test("replaced or unidentified Library recordings cannot borrow current evidence", () => {
  const local = new Map([["1", "new"]]);
  assert.equal(capturedVideo("1", "old", local), undefined);
  assert.equal(capturedVideo("1", "1", local), undefined);
  assert.equal(capturedVideo("1", "new", local), "new");
});

test("exploratory Library links need a stable binding on both sides of the captures", () => {
  const current = new Map([
    ["1", "same"],
    ["2", "changed"],
  ]);
  const prior = new Map([
    ["1", "same"],
    ["2", "old"],
  ]);
  assert.equal(capturedVideo("1", "1", current, prior), "same");
  assert.equal(capturedVideo("2", "2", current, prior), undefined);
  assert.equal(capturedVideo("1", "other", current, prior), undefined);
  assert.equal(capturedVideo("1", null, current, prior), undefined);
});
