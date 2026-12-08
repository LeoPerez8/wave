import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { CollaborationResult, InviteNotification, PlaylistInvite } from "@wave/core";

import { announceInvites, type InviteNotificationPorts } from "./inviteNotifications.ts";

const invite = (playlistId: string, createdAt: number): PlaylistInvite => ({
  playlistId,
  playlistName: "Road Trip",
  songCount: 23,
  from: { accountId: "ana", name: "Ana Souza", photoUrl: null },
  createdAt,
  members: [],
  entries: [],
});

/** A device signed in as [account] whose service answers [answer], posting while [posts]. */
const device = ({
  account = "leo@example.com",
  answer = { type: "done", value: [] },
  posts = true,
}: {
  account?: string | null;
  answer?: CollaborationResult<PlaylistInvite[]> | Error;
  posts?: boolean;
} = {}) => {
  const posted: InviteNotification[] = [];
  const kept: { account: string; invites: readonly PlaylistInvite[] }[] = [];
  let announced: readonly string[] = [];
  let asked = 0;
  const ports: InviteNotificationPorts = {
    account: async () => account,
    receivedInvites: async () => {
      asked += 1;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    keep: async (who, invites) => {
      kept.push({ account: who, invites });
    },
    announced: { get: () => announced, set: (next) => (announced = next) },
    post: (notice) => {
      if (posts) posted.push(notice);
      return posts;
    },
    language: () => "en",
  };
  return {
    ports,
    posted,
    kept,
    asked: () => asked,
    setAnswer: (next: CollaborationResult<PlaylistInvite[]>) => {
      answer = next;
    },
    setPosts: (next: boolean) => {
      posts = next;
    },
  };
};

describe("The background check's invite notifications", () => {
  test("posts each new invite once, and keeps the invites for the Library", async () => {
    const phone = device({ answer: { type: "done", value: [invite("list-1", 100)] } });
    await announceInvites(phone.ports);
    assert.deepEqual(
      phone.posted.map(({ id, title }) => ({ id, title })),
      [{ id: "list-1", title: "Ana invited you to Road Trip" }],
    );
    assert.deepEqual(
      phone.kept.map(({ account, invites }) => [account, invites.map((each) => each.playlistId)]),
      [["leo@example.com", ["list-1"]]],
    );
    phone.setAnswer({ type: "done", value: [invite("list-1", 100), invite("list-2", 200)] });
    await announceInvites(phone.ports);
    assert.deepEqual(
      phone.posted.map((notice) => notice.id),
      ["list-1", "list-2"],
    );
  });

  test("asks nothing while signed out of the Wave account", async () => {
    const phone = device({ account: null });
    await announceInvites(phone.ports);
    assert.equal(phone.asked(), 0);
  });

  test("posts and keeps nothing when the service doesn't answer", async () => {
    const offline = device({ answer: { type: "offline" } });
    await announceInvites(offline.ports);
    const failed = device({ answer: new Error("unreachable") });
    await announceInvites(failed.ports);
    for (const phone of [offline, failed]) {
      assert.deepEqual(phone.posted, []);
      assert.deepEqual(phone.kept, []);
    }
  });

  test("announces an invite whose notification couldn't post at the next check", async () => {
    const phone = device({
      answer: { type: "done", value: [invite("list-1", 100)] },
      posts: false,
    });
    await announceInvites(phone.ports);
    phone.setPosts(true);
    await announceInvites(phone.ports);
    assert.deepEqual(
      phone.posted.map((notice) => notice.id),
      ["list-1"],
    );
  });
});
