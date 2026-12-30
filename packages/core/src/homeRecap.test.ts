import assert from "node:assert/strict";
import test from "node:test";
import {
  homeRecapVisibility,
  parseKnownRecaps,
  storedKnownRecaps,
  startHomeRecap,
  type RecapPeriod,
} from "./index.ts";

const september: RecapPeriod = { kind: "month", year: 2026, month: 9 };

const year: RecapPeriod = { kind: "year", year: 2026 };

test("mobile Home ignores months, including December released after the year in January", () => {
  const december: RecapPeriod = { kind: "month", year: 2026, month: 12 };
  const previous: RecapPeriod = { kind: "year", year: 2025 };
  const stored = storedKnownRecaps([previous, december, year, september]);
  const available = parseKnownRecaps(stored, new Date(2027, 0, 1).getTime());
  assert.deepEqual(available, [previous, december, year, september]);
  assert.equal(
    startHomeRecap({ available: [september, december], dismissed: [], visible: true }).period,
    null,
  );
  assert.deepEqual(startHomeRecap({ available, dismissed: [], visible: true }).period, year);
  assert.equal(startHomeRecap({ available, dismissed: ["2026"], visible: true }).period, null);
});

test("a cached year from an earlier release waits for local midnight on December 17", () => {
  const stored = storedKnownRecaps([year, september]);
  const release = new Date(2026, 11, 17).getTime();
  assert.deepEqual(parseKnownRecaps(stored, release - 1), [september]);
  assert.deepEqual(parseKnownRecaps(stored, release), [year, september]);
});

test("stored availability preserves yearly and monthly Recaps and distinguishes empty from unknown", () => {
  const periods: readonly RecapPeriod[] = [{ kind: "year", year: 2026 }, september];
  assert.deepEqual(parseKnownRecaps(storedKnownRecaps(periods)), periods);
  assert.deepEqual(parseKnownRecaps(storedKnownRecaps([])), []);
  assert.equal(parseKnownRecaps(storedKnownRecaps(undefined)), undefined);
  for (const stored of ["broken", "null", "{}", '["2026-13"]', "[42]", '["2026",null]']) {
    assert.equal(parseKnownRecaps(stored), undefined);
  }
});

test("a Recap found during a Home visit waits until Home is shown again", () => {
  const first = startHomeRecap({ available: undefined, dismissed: [], visible: true });
  assert.equal(first.period, null);
  const answered = homeRecapVisibility(first, {
    visible: true,
    available: [year],
    dismissed: [],
  });
  assert.equal(answered.period, null);
  const hidden = homeRecapVisibility(answered, {
    visible: false,
    available: [year],
    dismissed: [],
  });
  assert.equal(hidden.period, null);
  const returned = homeRecapVisibility(hidden, {
    visible: true,
    available: [year],
    dismissed: [],
  });
  assert.deepEqual(returned.period, year);
});

test("a known Recap shows on opening and stays put until the next visit", () => {
  const first = startHomeRecap({ available: [year], dismissed: [], visible: true });
  assert.deepEqual(first.period, year);
  const nextYear: RecapPeriod = { kind: "year", year: 2027 };
  const updated = homeRecapVisibility(first, {
    visible: true,
    available: [nextYear, year],
    dismissed: [],
  });
  assert.deepEqual(updated.period, year);
  const hidden = homeRecapVisibility(updated, {
    visible: false,
    available: [nextYear, year],
    dismissed: [],
  });
  assert.deepEqual(
    homeRecapVisibility(hidden, { visible: true, available: [nextYear, year], dismissed: [] })
      .period,
    nextYear,
  );
});

test("a pending or empty answer has no card, including on a later visit", () => {
  assert.equal(startHomeRecap({ available: [], dismissed: [], visible: true }).period, null);
  const hidden = homeRecapVisibility(
    startHomeRecap({ available: undefined, dismissed: [], visible: true }),
    { visible: false, available: undefined, dismissed: [] },
  );
  assert.equal(
    homeRecapVisibility(hidden, { visible: true, available: undefined, dismissed: [] }).period,
    null,
  );
});

test("only dismissing the year removes it on return and after restart", () => {
  const hidden = homeRecapVisibility(
    startHomeRecap({ available: [year], dismissed: [], visible: true }),
    { visible: false, available: [year], dismissed: [] },
  );
  assert.equal(
    homeRecapVisibility(hidden, { visible: true, available: [year], dismissed: ["2026"] }).period,
    null,
  );
  assert.equal(
    startHomeRecap({ available: [year], dismissed: ["2026"], visible: true }).period,
    null,
  );
  assert.deepEqual(
    startHomeRecap({ available: [year], dismissed: [], visible: true }).period,
    year,
  );
});

// Home draws the announced period: a return that announces the same Recap
// hands back the same one, so Home isn't drawn again for it (#1439).
test("a return to Home announcing the same Recap keeps the period it had", () => {
  const first = startHomeRecap({ available: [year], dismissed: [], visible: true });
  const input = { available: [{ ...year }], dismissed: [] };
  const hidden = homeRecapVisibility(first, { ...input, visible: false });
  const returned = homeRecapVisibility(hidden, { ...input, visible: true });
  assert.equal(returned.period, first.period);
});
