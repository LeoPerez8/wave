import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  findFieldPlacement,
  findScrollOnPin,
  readKeepFindVisible,
  storedKeepFindVisible,
} from "./index.ts";

describe("Keep Find Field Visible, as stored", () => {
  test("is on when nothing is stored", () => {
    assert.equal(readKeepFindVisible(null), true);
  });

  test("is off when the stored value is off", () => {
    assert.equal(readKeepFindVisible("off"), false);
  });

  test('is on for the "on" phones stored before it became the default', () => {
    assert.equal(readKeepFindVisible("on"), true);
  });

  test('is on for any other stored value: only "off" turns it off', () => {
    for (const stored of ["", "true", "false", "0", "OFF", " off"])
      assert.equal(readKeepFindVisible(stored), true, stored);
  });

  test("stores nothing when on", () => {
    assert.equal(storedKeepFindVisible(true), null);
    assert.equal(readKeepFindVisible(storedKeepFindVisible(true)), true);
  });

  test("stores off when switched off", () => {
    assert.equal(storedKeepFindVisible(false), "off");
    assert.equal(readKeepFindVisible(storedKeepFindVisible(false)), false);
  });
});

describe("findFieldPlacement", () => {
  const field = 68;
  const viewport = 800;

  test("off: the list opens scrolled past the field and can always scroll it out of sight", () => {
    assert.deepEqual(
      findFieldPlacement({ pinned: false, fieldHeight: field, viewportHeight: viewport }),
      { initialOffset: field, minHeight: viewport + field },
    );
  });

  test("pinned: the list opens at its top and is as tall as its rows", () => {
    assert.deepEqual(
      findFieldPlacement({ pinned: true, fieldHeight: field, viewportHeight: viewport }),
      { initialOffset: 0, minHeight: undefined },
    );
  });
});

describe("findScrollOnPin", () => {
  const field = 68;

  test("pinning takes the field out of the list: the rows stay where they were", () => {
    assert.equal(findScrollOnPin(500, field, true), 500 - field);
  });

  test("pinning a list scrolled just past its field shows its top, field above it", () => {
    assert.equal(findScrollOnPin(field, field, true), 0);
  });

  test("pinning a list showing part of its field lands on its top", () => {
    assert.equal(findScrollOnPin(20, field, true), 0);
    assert.equal(findScrollOnPin(0, field, true), 0);
  });

  test("unpinning puts the field back in the list, above the rows on screen", () => {
    assert.equal(findScrollOnPin(0, field, false), field);
    assert.equal(findScrollOnPin(432, field, false), 500);
  });
});
