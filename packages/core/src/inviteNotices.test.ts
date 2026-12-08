import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { inviteNotices, type AnnouncedInvite } from "./index.ts";

/** What the device remembers after posting every notice of [result]. */
const posted = (result: ReturnType<typeof inviteNotices>): string[] => [
  ...result.kept,
  ...result.notices.map((notice) => notice.key),
];

/** The ids and text of [result]'s notices. */
const shown = (result: ReturnType<typeof inviteNotices>) =>
  result.notices.map(({ id, title, body }) => ({ id, title, body }));

const invite = (
  playlistId: string,
  createdAt: number,
  extra: Partial<AnnouncedInvite> = {},
): AnnouncedInvite => ({
  playlistId,
  playlistName: "Road Trip",
  songCount: 23,
  from: { accountId: "ana", name: "Ana Souza", photoUrl: null },
  createdAt,
  ...extra,
});

describe("Which received invites a notification announces", () => {
  test("announces each invite this device hasn't, by who sent it and the playlist", () => {
    assert.deepEqual(shown(inviteNotices([invite("list-1", 100)], [])), [
      { id: "list-1", title: "Ana invited you to Road Trip", body: "23 songs" },
    ]);
  });

  test("speaks Brazilian Portuguese", () => {
    const result = inviteNotices([invite("list-1", 100, { songCount: 1 })], [], "pt-BR");
    assert.deepEqual(shown(result), [
      { id: "list-1", title: "Ana te convidou para Road Trip", body: "1 música" },
    ]);
  });

  test("announces an invite once", () => {
    const first = inviteNotices([invite("list-1", 100)], []);
    const again = inviteNotices([invite("list-1", 100), invite("list-2", 200)], posted(first));
    assert.deepEqual(
      again.notices.map((notice) => notice.id),
      ["list-2"],
    );
    assert.deepEqual(inviteNotices([invite("list-1", 100)], posted(again)).notices, []);
  });

  test("announces again an invite whose notice wasn't posted (notifications off)", () => {
    const first = inviteNotices([invite("list-1", 100)], []);
    const again = inviteNotices([invite("list-1", 100)], first.kept);
    assert.deepEqual(
      again.notices.map((notice) => notice.id),
      ["list-1"],
    );
  });

  test("forgets the invites that no longer wait, so it remembers only the ones that do", () => {
    const both = posted(inviteNotices([invite("list-1", 100), invite("list-2", 200)], []));
    const after = inviteNotices([invite("list-2", 200)], both);
    assert.deepEqual(after.notices, []);
    assert.equal(after.kept.length, 1);
    assert.deepEqual(
      inviteNotices([invite("list-1", 100)], after.kept).notices.map((notice) => notice.id),
      ["list-1"],
    );
  });

  test("announces again an invite sent anew after it was declined or cancelled", () => {
    const announced = posted(inviteNotices([invite("list-1", 100)], []));
    const anew = inviteNotices([invite("list-1", 900)], announced);
    assert.deepEqual(
      anew.notices.map((notice) => notice.id),
      ["list-1"],
    );
  });

  test("names a playlist the service holds no name for as a playlist", () => {
    const { notices } = inviteNotices([invite("list-1", 100, { playlistName: null })], []);
    assert.equal(notices[0]?.title, "Ana invited you to a playlist");
    const ptBr = inviteNotices([invite("list-1", 100, { playlistName: " " })], [], "pt-BR");
    assert.equal(ptBr.notices[0]?.title, "Ana te convidou para uma playlist");
  });
});
