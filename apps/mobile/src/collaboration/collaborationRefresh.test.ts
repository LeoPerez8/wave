import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { makeExternalStore } from "@wave/client/externalStore";
import type { Collaboration, CollaborationResult, PendingInvite, SentInvite } from "@wave/core";

import {
  cancelPendingInvite,
  refreshCollaboration,
  type CollaborationRefreshPorts,
} from "./collaborationRefresh.ts";

const LIST = "list-1";
const DUDA: PendingInvite = {
  accountId: "duda",
  name: "Duda Santana",
  photoUrl: null,
  invitedBy: "ana",
};
const EVA: PendingInvite = {
  accountId: "eva",
  name: "Eva Matos",
  photoUrl: null,
  invitedBy: "leo",
};
const MEMBERS: Collaboration = {
  playlistId: LIST,
  members: [
    {
      accountId: "leo",
      name: "Leo Perez",
      photoUrl: null,
      joinedAt: 1,
      owner: true,
      self: true,
    },
  ],
};

const done = <T>(value: T): CollaborationResult<T> => ({ type: "done", value });

/** The Collaboration screen of [LIST] with [held] invites shown; [over] answers for the service. */
const screen = (
  held: readonly PendingInvite[],
  over: Partial<CollaborationRefreshPorts["service"]> = {},
) => {
  const seen = {
    kept: [] as Collaboration[],
    failures: [] as { title: string; message: string }[],
  };
  const pending = makeExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>(
    new Map([[LIST, held]]),
  );
  const ports: CollaborationRefreshPorts = {
    service: {
      members: async () => done(MEMBERS),
      sentInvites: async () => done([]),
      cancelInvite: async () => done(null),
      ...over,
    },
    pending,
    keepMembers: async (collaboration) => {
      seen.kept.push(collaboration);
    },
    failed: (failure) => seen.failures.push(failure),
    language: () => "en",
  };
  const shown = () => pending.get().get(LIST);
  return { ports, seen, shown };
};

describe("opening the Collaboration screen", () => {
  test("shows the invites the service has waiting for an answer", async () => {
    const sent: SentInvite[] = [
      { ...EVA, createdAt: 5 },
      { ...DUDA, createdAt: 9 },
    ];
    const { ports, shown } = screen([DUDA], { sentInvites: async () => done(sent) });
    await refreshCollaboration(ports, LIST);
    assert.deepEqual(shown(), [EVA, DUDA]);
  });

  test("keeps the members the service lists", async () => {
    const { ports, seen } = screen([]);
    await refreshCollaboration(ports, LIST);
    assert.deepEqual(seen.kept, [MEMBERS]);
  });

  test("offline, or when the service fails or isn't there, keeps what it showed and says nothing", async () => {
    for (const answer of [
      async () => ({ type: "offline" }) as const,
      async () => ({ type: "failed", status: 500 }) as const,
      async () => {
        throw new TypeError("no service");
      },
    ]) {
      const { ports, seen, shown } = screen([DUDA], { sentInvites: answer, members: answer });
      await refreshCollaboration(ports, LIST);
      assert.deepEqual(shown(), [DUDA]);
      assert.deepEqual(seen.kept, []);
      assert.deepEqual(seen.failures, []);
    }
  });
});

describe("Cancel on a pending invite", () => {
  test("takes it off the list at once, without asking, and tells the service", async () => {
    const sent: [string, string][] = [];
    let answer!: (result: CollaborationResult<null>) => void;
    const { ports, shown } = screen([DUDA, EVA], {
      cancelInvite: (playlistId, accountId) => {
        sent.push([playlistId, accountId]);
        return new Promise((resolve) => (answer = resolve));
      },
    });
    const cancelling = cancelPendingInvite(ports, LIST, "duda");
    assert.deepEqual(shown(), [EVA]);
    answer(done(null));
    await cancelling;
    assert.deepEqual(shown(), [EVA]);
    assert.deepEqual(sent, [[LIST, "duda"]]);
  });

  test("an invite already gone (answered or cancelled elsewhere) stays off, with no message", async () => {
    const { ports, seen, shown } = screen([DUDA, EVA], {
      cancelInvite: async () => ({ type: "refused", refusal: "noInvite" }),
    });
    await cancelPendingInvite(ports, LIST, "duda");
    assert.deepEqual(shown(), [EVA]);
    assert.deepEqual(seen.failures, []);
  });

  test("refused or offline, the invite comes back in its place and the reason shows", async () => {
    const { ports, seen, shown } = screen([EVA, DUDA], {
      cancelInvite: async () => ({ type: "refused", refusal: "notInviter" }),
    });
    await cancelPendingInvite(ports, LIST, "eva");
    assert.deepEqual(shown(), [EVA, DUDA]);
    assert.deepEqual(seen.failures, [
      {
        title: "Couldn't cancel the invite",
        message: "Only the person who sent the invite, or the owner, can cancel it.",
      },
    ]);

    const offline = screen([EVA], { cancelInvite: async () => ({ type: "offline" }) });
    await cancelPendingInvite(offline.ports, LIST, "eva");
    assert.deepEqual(offline.shown(), [EVA]);
    assert.match(offline.seen.failures[0]?.message ?? "", /offline/);
  });
});
