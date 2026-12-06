import assert from "node:assert/strict";
import { test } from "node:test";
import { isLookApplierId } from "@wave/core";

import { lookApplyRecorder } from "./lookApplies.ts";

const LOOK = "5f0c1a2b3c4d5e6f708192a3b4c5d6e7";

/** A phone, signed in or not, that records what it sends. */
const phone = (signedIn: boolean, kept: string | null = null) => {
  const sent: { readonly how: "session" | "plain"; readonly body: unknown }[] = [];
  let applier = kept;
  const record = lookApplyRecorder({
    signedIn: async () => signedIn,
    sendWithSession: async (path, body) => {
      assert.equal(path, "/v1/looks/apply");
      sent.push({ how: "session", body: JSON.parse(body) });
    },
    sendSignedOut: async (path, body) => {
      assert.equal(path, "/v1/looks/apply");
      sent.push({ how: "plain", body: JSON.parse(body) });
    },
    applierId: { get: () => applier, set: (id) => (applier = id) },
  });
  return { record, sent, applier: () => applier };
};

test("signed in, an apply goes with the session and no phone id", async () => {
  const signedIn = phone(true);
  await signedIn.record(LOOK);
  assert.deepEqual(signedIn.sent, [{ how: "session", body: { look: LOOK } }]);
  assert.equal(signedIn.applier(), null);
});

test("signed out, an apply goes without a session, by the one id this phone keeps", async () => {
  const signedOut = phone(false);
  await signedOut.record(LOOK);
  await signedOut.record(LOOK);
  const id = signedOut.applier();
  assert.ok(isLookApplierId(id));
  assert.deepEqual(signedOut.sent, [
    { how: "plain", body: { look: LOOK, applier: id } },
    { how: "plain", body: { look: LOOK, applier: id } },
  ]);
  assert.notEqual(phone(false).applier(), id);
  const other = phone(false);
  await other.record(LOOK);
  assert.notEqual(other.applier(), id);
});

test("a kept id that can't be one is replaced", async () => {
  const broken = phone(false, "bad id");
  await broken.record(LOOK);
  assert.ok(isLookApplierId(broken.applier()));
});

test("offline or refused, the apply is dropped and Apply never fails", async () => {
  const record = lookApplyRecorder({
    signedIn: async () => {
      throw new Error("no session module");
    },
    sendWithSession: async () => {
      throw new Error("offline");
    },
    sendSignedOut: async () => {
      throw new Error("offline");
    },
    applierId: { get: () => null, set: () => {} },
  });
  await record(LOOK);
  const failing = lookApplyRecorder({
    signedIn: async () => false,
    sendWithSession: async () => {},
    sendSignedOut: async () => {
      throw new Error("offline");
    },
    applierId: { get: () => null, set: () => {} },
  });
  await failing(LOOK);
});
