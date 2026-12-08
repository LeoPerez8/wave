import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { makeExternalStore } from "@wave/client/externalStore";
import {
  INVITE_SEARCH_DEBOUNCE_MS,
  type CollaborationResult,
  type InviteAccount,
  type InviteSearchFound,
  type PendingInvite,
} from "@wave/core";

import { inviteSearch, sendInvite, type InviteSearchPorts } from "./inviteSearch.ts";

const LIST = "list-1";
const ANA: InviteAccount = { accountId: "ana", name: "Ana Souza", photoUrl: null };
const DUDA: InviteAccount = { accountId: "duda", name: "Duda Santana", photoUrl: null };

const done = <T>(value: T): CollaborationResult<T> => ({ type: "done", value });

/** A request sent to the service, answered when the test says. */
interface Asked {
  readonly text: string;
  readonly answer: (result: CollaborationResult<InviteAccount[]>) => Promise<void>;
}

/**
 * The Invite screen of [LIST] with [held] invites shown, on a clock the test moves ([tick]);
 * [over] answers for the service.
 */
const screen = (
  held: readonly PendingInvite[] = [],
  over: Partial<InviteSearchPorts["service"]> = {},
) => {
  const asked: Asked[] = [];
  const toasts: string[] = [];
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  const found = makeExternalStore<InviteSearchFound | null>(null);
  const pending = makeExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>(
    new Map([[LIST, held]]),
  );
  const ports: InviteSearchPorts = {
    service: {
      searchAccounts: (text) =>
        new Promise((resolve) =>
          asked.push({
            text,
            answer: async (result) => {
              resolve(result);
              await new Promise((settle) => setImmediate(settle));
            },
          }),
        ),
      invite: async () => done(null),
      ...over,
    },
    found,
    pending,
    toast: (message) => toasts.push(message),
    language: () => "en",
    later: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => (timers = timers.filter((each) => each !== timer));
    },
  };
  const tick = (ms: number) => {
    now += ms;
    const due = timers.filter((timer) => timer.at <= now);
    timers = timers.filter((timer) => timer.at > now);
    for (const timer of due) timer.run();
  };
  return { ports, asked, toasts, found, tick, shown: () => pending.get().get(LIST) };
};

describe("typing in the invite search", () => {
  test("asks the service once the typing pauses, for what the field holds then", async () => {
    const { ports, asked, found, tick } = screen();
    const search = inviteSearch(ports);
    search.type("a");
    tick(INVITE_SEARCH_DEBOUNCE_MS - 1);
    search.type("an");
    tick(INVITE_SEARCH_DEBOUNCE_MS - 1);
    assert.deepEqual(
      asked.map((each) => each.text),
      [],
    );
    tick(1);
    assert.deepEqual(
      asked.map((each) => each.text),
      ["an"],
    );
    await asked[0]!.answer(done([ANA]));
    assert.deepEqual(found.get(), { query: "an", accounts: [ANA] });
  });

  test("the latest answer wins: an older one arriving after it is dropped", async () => {
    const { ports, asked, found, tick } = screen();
    const search = inviteSearch(ports);
    search.type("d");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    search.type("du");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    await asked[1]!.answer(done([DUDA]));
    await asked[0]!.answer(done([ANA, DUDA]));
    assert.deepEqual(found.get(), { query: "du", accounts: [DUDA] });
  });

  test("an older answer that comes first shows until the newer one does", async () => {
    const { ports, asked, found, tick } = screen();
    const search = inviteSearch(ports);
    search.type("d");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    search.type("du");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    await asked[0]!.answer(done([ANA, DUDA]));
    assert.deepEqual(found.get(), { query: "d", accounts: [ANA, DUDA] });
    await asked[1]!.answer(done([DUDA]));
    assert.deepEqual(found.get(), { query: "du", accounts: [DUDA] });
  });

  test("a blank field asks nothing, and no answer still on its way shows", async () => {
    const { ports, asked, found, tick } = screen();
    const search = inviteSearch(ports);
    search.type("an");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    search.type("  ");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    await asked[0]!.answer(done([ANA]));
    assert.equal(asked.length, 1);
    assert.equal(found.get(), null);
  });

  test("offline or failed, the answer says so; a call that throws changes nothing", async () => {
    const { ports, asked, found, tick } = screen();
    const search = inviteSearch(ports);
    search.type("an");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    await asked[0]!.answer({ type: "offline" });
    assert.deepEqual(found.get(), { query: "an", problem: "offline" });
    search.type("ana");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    await asked[1]!.answer({ type: "failed", status: 500 });
    assert.deepEqual(found.get(), { query: "ana", problem: "failed" });

    const broken = screen([], {
      searchAccounts: async () => {
        throw new TypeError("no service");
      },
    });
    broken.found.set({ query: "", accounts: [ANA] });
    inviteSearch(broken.ports).type("an");
    broken.tick(INVITE_SEARCH_DEBOUNCE_MS);
    await new Promise((settle) => setImmediate(settle));
    assert.deepEqual(broken.found.get(), { query: "", accounts: [ANA] });
  });

  test("closing the screen forgets the answer and drops the ones on their way", async () => {
    const { ports, asked, found, tick } = screen();
    const search = inviteSearch(ports);
    search.type("an");
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    search.type("ana");
    search.close();
    tick(INVITE_SEARCH_DEBOUNCE_MS);
    await asked[0]!.answer(done([ANA]));
    assert.equal(asked.length, 1);
    assert.equal(found.get(), null);
  });
});

describe("Invite on a result", () => {
  test("turns it into Invited at once and tells the service; several in a row", async () => {
    const sent: [string, string][] = [];
    const { ports, shown } = screen([], {
      invite: async (playlistId, accountId) => {
        sent.push([playlistId, accountId]);
        return done(null);
      },
    });
    const first = sendInvite(ports, LIST, ANA, "leo");
    assert.deepEqual(shown(), [{ ...ANA, invitedBy: "leo" }]);
    await first;
    await sendInvite(ports, LIST, DUDA, "leo");
    assert.deepEqual(shown(), [
      { ...ANA, invitedBy: "leo" },
      { ...DUDA, invitedBy: "leo" },
    ]);
    assert.deepEqual(sent, [
      [LIST, "ana"],
      [LIST, "duda"],
    ]);
  });

  test("someone already invited stays Invited, with no message", async () => {
    const { ports, toasts, shown } = screen([], {
      invite: async () => ({ type: "refused", refusal: "alreadyInvited" }),
    });
    await sendInvite(ports, LIST, ANA, "leo");
    assert.deepEqual(shown(), [{ ...ANA, invitedBy: "leo" }]);
    assert.deepEqual(toasts, []);
  });

  test("refused or offline, it can be invited again and the reason shows as a toast", async () => {
    const held: PendingInvite = { ...DUDA, invitedBy: "ana" };
    const { ports, toasts, shown } = screen([held], {
      invite: async () => ({ type: "refused", refusal: "alreadyMember" }),
    });
    await sendInvite(ports, LIST, ANA, "leo");
    assert.deepEqual(shown(), [held]);
    assert.deepEqual(toasts, ["This person is already in the playlist."]);

    const offline = screen([], { invite: async () => ({ type: "offline" }) });
    await sendInvite(offline.ports, LIST, ANA, "leo");
    assert.deepEqual(offline.shown(), []);
    assert.match(offline.toasts[0] ?? "", /offline/);
  });
});
