import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  dropReceivedInvite,
  receivedInvite,
  receivedInvites,
  type InvitePreview,
} from "./invites.ts";

const invite = (id: string): InvitePreview =>
  ({ id, playlistName: `List ${id}` }) as unknown as InvitePreview;

describe("A received invite, as its preview finds it", () => {
  test("is still loading before the Library's invites are read, as on a cold start", () => {
    assert.equal(receivedInvite("a"), undefined);
  });

  test("is there once read, and gone when the read invites lack it", () => {
    const a = invite("a");
    receivedInvites.set([a]);
    assert.equal(receivedInvite("a"), a);
    assert.equal(receivedInvite("b"), null);
  });

  test("is gone once answered", () => {
    receivedInvites.set([invite("a"), invite("b")]);
    dropReceivedInvite("a");
    assert.equal(receivedInvite("a"), null);
    assert.equal(receivedInvite("b")?.id, "b");
  });
});
