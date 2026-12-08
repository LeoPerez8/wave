import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { searchKeyRow, type SearchKeyRowKind } from "./index.ts";

/** A results row as the screen lists it: what it is, and a name to tell it by. */
type Row = { readonly kind: SearchKeyRowKind; readonly name: string };

const heading = (name: string): Row => ({ kind: "other", name });
const result = (name: string): Row => ({ kind: "result", name });
const loading = (name: string): Row => ({ kind: "pending", name });
const kindOf = (row: Row): SearchKeyRowKind => row.kind;

const key = (input: {
  typed: string;
  resultsFor: string | null;
  rows: readonly Row[];
  selecting?: boolean;
}) => searchKeyRow({ selecting: false, kindOf, ...input })?.name ?? null;

describe("the row Search's search key takes", () => {
  test("is the first result row shown, past the section heads", () => {
    const rows = [heading("Top result"), result("Teardrop"), result("Angel")];
    assert.equal(key({ typed: "tear", resultsFor: "tear", rows }), "Teardrop");
  });

  test("is the first result of the sections the filters leave", () => {
    // The pills on leave Albums and Lyrics; the rows shown start with Albums.
    const rows = [heading("Albums"), result("Mezzanine"), heading("Lyrics"), result("Angel")];
    assert.equal(key({ typed: "mezz", resultsFor: "mezz", rows }), "Mezzanine");
  });

  test("is none while the results shown are for an older query", () => {
    const rows = [heading("Top result"), result("Teardrop")];
    assert.equal(key({ typed: "teardro", resultsFor: "tear", rows }), null);
  });

  test("is none while the Library is still getting ready", () => {
    assert.equal(key({ typed: "tear", resultsFor: null, rows: [] }), null);
  });

  test("is none when nothing is found", () => {
    const rows = [heading("Nothing in your library matches")];
    assert.equal(key({ typed: "zzz", resultsFor: "zzz", rows }), null);
  });

  test("is none while results still loading come before any result", () => {
    const rows = [heading("Nothing in your library matches"), loading("YT Music")];
    assert.equal(key({ typed: "tear", resultsFor: "tear", rows }), null);
  });

  test("results loading after the first result leave it taken", () => {
    const rows = [heading("Top result"), result("Teardrop"), loading("YT Music")];
    assert.equal(key({ typed: "tear", resultsFor: "tear", rows }), "Teardrop");
  });

  test("is none with nothing typed", () => {
    assert.equal(key({ typed: "  ", resultsFor: "  ", rows: [result("Teardrop")] }), null);
  });

  test("is none while songs are being selected", () => {
    const rows = [result("Teardrop")];
    assert.equal(key({ typed: "tear", resultsFor: "tear", rows, selecting: true }), null);
  });
});
