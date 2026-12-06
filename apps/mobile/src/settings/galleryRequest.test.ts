import assert from "node:assert/strict";
import { test } from "node:test";

import { galleryRequester, waveAccountKey, watchWaveAccount } from "./galleryRequest.ts";

const PAGE = '{"looks":[],"next":null}';

/** A phone, signed in or not, that records how it asked. */
const phone = (signedIn: boolean, status = 200) => {
  const asked: { readonly how: "session" | "plain"; readonly path: string }[] = [];
  const request = galleryRequester({
    signedIn: async () => signedIn,
    withSession: async (path) => {
      asked.push({ how: "session", path });
      return { status, body: PAGE };
    },
    withoutSession: async (path) => {
      asked.push({ how: "plain", path });
      return { status, body: PAGE };
    },
  });
  return { request, asked };
};

test("signed in, a gallery page is asked with the session, so the account's own Looks are left out", async () => {
  const signedIn = phone(true);
  assert.equal(await signedIn.request("/v1/looks?sort=popular"), PAGE);
  assert.deepEqual(signedIn.asked, [{ how: "session", path: "/v1/looks?sort=popular" }]);
});

test("signed out, a gallery page is asked without one", async () => {
  const signedOut = phone(false);
  assert.equal(await signedOut.request("/v1/looks?sort=popular&cursor=24"), PAGE);
  assert.deepEqual(signedOut.asked, [{ how: "plain", path: "/v1/looks?sort=popular&cursor=24" }]);
});

test("an answer that isn't a success fails, signed in or not", async () => {
  for (const signedIn of [true, false]) {
    await assert.rejects(phone(signedIn, 503).request("/v1/looks"));
  }
});

test("a phone that can't tell whether it is signed in asks without a session", async () => {
  const asked: string[] = [];
  const request = galleryRequester({
    signedIn: async () => {
      throw new Error("no session module");
    },
    withSession: async () => assert.fail("asked with a session"),
    withoutSession: async (path) => {
      asked.push(path);
      return { status: 200, body: PAGE };
    },
  });
  assert.equal(await request("/v1/looks"), PAGE);
  assert.deepEqual(asked, ["/v1/looks"]);
});

const ANA = { email: "ana@example.com", name: "Ana Lima", photoUrl: null };
const BO = { email: "bo@example.com", name: "Bo Reis", photoUrl: null };

test("the gallery's account is the signed-in one; signed out or ended, none", () => {
  assert.equal(waveAccountKey({ status: "signedIn", account: ANA }), "ana@example.com");
  assert.equal(waveAccountKey({ status: "signedOut" }), null);
  assert.equal(waveAccountKey({ status: "ended", account: ANA }), null);
});

/** A Wave account that starts as [initial] and changes when the test says. */
const account = (initial: string | null) => {
  let listener: ((key: string | null) => void) | null = null;
  let changes = 0;
  const known: (string | null)[] = [];
  let answer: (key: string | null) => void = () => {};
  const current = new Promise<string | null>((resolve) => (answer = resolve));
  watchWaveAccount({
    current: () => current,
    onChange: (heard) => {
      listener = heard;
    },
    known: (key) => known.push(key),
    changed: () => {
      // The account is known before the gallery restarts, so the page it keeps is tied to it.
      assert.equal(known.length > 0, true);
      changes++;
    },
  });
  return {
    start: async () => {
      answer(initial);
      await current;
      await Promise.resolve();
    },
    become: (key: string | null) => listener?.(key),
    changes: () => changes,
    known: () => known,
  };
};

test("signing in, signing out and another account each count as a change", async () => {
  const phone = account(null);
  await phone.start();
  assert.equal(phone.changes(), 0);
  phone.become(waveAccountKey({ status: "signedIn", account: ANA }));
  assert.equal(phone.changes(), 1);
  phone.become(waveAccountKey({ status: "signedIn", account: BO }));
  assert.equal(phone.changes(), 2);
  phone.become(waveAccountKey({ status: "ended", account: BO }));
  assert.equal(phone.changes(), 3);
  // Ended, then signed out: still no account.
  phone.become(waveAccountKey({ status: "signedOut" }));
  assert.equal(phone.changes(), 3);
});

test("the same account heard again is no change", async () => {
  const phone = account("ana@example.com");
  await phone.start();
  phone.become("ana@example.com");
  assert.equal(phone.changes(), 0);
});

test("a change heard before the phone said which account it had still counts once", async () => {
  const phone = account(null);
  phone.become("ana@example.com");
  assert.equal(phone.changes(), 1);
  // The first answer was read before the sign-in: it doesn't undo it.
  await phone.start();
  assert.equal(phone.changes(), 1);
  phone.become("ana@example.com");
  assert.equal(phone.changes(), 1);
});

test("the account is told as soon as it is known, and again at each change", async () => {
  const phone = account("ana@example.com");
  assert.deepEqual(phone.known(), []);
  await phone.start();
  assert.deepEqual(phone.known(), ["ana@example.com"]);
  phone.become("ana@example.com");
  phone.become(null);
  assert.deepEqual(phone.known(), ["ana@example.com", null]);
});

test("a change heard before the start is the account known; the late start doesn't undo it", async () => {
  const phone = account(null);
  phone.become("ana@example.com");
  await phone.start();
  assert.deepEqual(phone.known(), ["ana@example.com"]);
});
