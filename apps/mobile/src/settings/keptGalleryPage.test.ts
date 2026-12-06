import assert from "node:assert/strict";
import { test } from "node:test";

import { accountKeptPage } from "./keptGalleryPage.ts";

const PAGE = '{"looks":[],"next":null}';

/** The kept page as stored, and the account the phone has (undefined while it can't tell yet). */
const phone = (stored: string | null, account: string | null | undefined) => {
  let value = stored;
  let now = account;
  const kept = accountKeptPage({
    stored: { get: () => value, set: (next) => (value = next) },
    account: () => now,
  });
  return {
    kept,
    stored: () => value,
    become: (next: string | null | undefined) => (now = next),
  };
};

test("a page kept for this account comes back offline", () => {
  const ana = phone(null, "ana@example.com");
  ana.kept.set(PAGE);
  assert.equal(ana.kept.get(), PAGE);
  const signedOut = phone(null, null);
  signedOut.kept.set(PAGE);
  assert.equal(signedOut.kept.get(), PAGE);
});

test("a page kept for another account is never shown, and goes", () => {
  const p = phone(null, "ana@example.com");
  p.kept.set(PAGE);
  p.become("bo@example.com");
  assert.equal(p.kept.get(), null);
  assert.equal(p.stored(), null);
});

test("a page kept signed out isn't shown to an account, whose own Looks it lists", () => {
  const p = phone(null, null);
  p.kept.set(PAGE);
  p.become("ana@example.com");
  assert.equal(p.kept.get(), null);
});

test("a page an older Wave kept was asked with no session: shown signed out, dropped for an account", () => {
  assert.equal(phone(PAGE, null).kept.get(), PAGE);
  const ana = phone(PAGE, "ana@example.com");
  assert.equal(ana.kept.get(), null);
  assert.equal(ana.stored(), null);
});

test("while the phone can't tell its account, nothing kept shows and nothing is kept", () => {
  const p = phone(null, "ana@example.com");
  p.kept.set(PAGE);
  p.become(undefined);
  assert.equal(p.kept.get(), null);
  p.become("ana@example.com");
  assert.equal(p.kept.get(), PAGE, "an unknown account drops nothing");
  p.become(undefined);
  p.kept.set(PAGE);
  assert.equal(p.stored(), null);
});

test("clearing the kept page clears it", () => {
  const p = phone(null, "ana@example.com");
  p.kept.set(PAGE);
  p.kept.set(null);
  assert.equal(p.stored(), null);
  assert.equal(p.kept.get(), null);
});
