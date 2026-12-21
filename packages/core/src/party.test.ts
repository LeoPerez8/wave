import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  partyAccept,
  partySubmit,
  partyCanStart,
  partyCleanName,
  partyExpire,
  partyGuestName,
  partyInsertIndex,
  partyMinutesAgo,
  partySongState,
  partySummary,
  PARTY_REQUEST_EXPIRES_MS,
  PARTY_WAITING_LIMIT,
  type PartyRequest,
} from "./party.ts";

const request = (id: string, guestId: string, trackId = `library:${id}`, at = 0): PartyRequest => ({
  id,
  trackId,
  title: id,
  credit: "",
  source: "library",
  guestId,
  plusOnes: [],
  at,
});

test("a vote joins one waiting request once and never queues a duplicate", () => {
  const first = request("a", "one");
  const submit = (guestId: string, waiting: readonly PartyRequest[], upNext: string[] = []) =>
    partySubmit({ ...first, id: "b", guestId }, { waiting, perGuest: 1, upNext, playing: null });
  const voted = submit("two", [first]);
  assert.equal(voted.kind, "vote");
  if (voted.kind !== "vote") return;
  assert.deepEqual(voted.request.plusOnes, ["two"]);
  assert.equal(submit("two", [voted.request]).kind, "yours");
  assert.equal(submit("one", [request("x", "one")]).kind, "guestLimit");
  assert.equal(submit("two", [], [first.trackId]).kind, "queued");
  assert.equal(submit("two", []).kind, "accepted");
});

describe("partyInsertIndex", () => {
  test("the first approved request goes first in Up Next", () => {
    assert.equal(partyInsertIndex([null, null], "marina"), 0);
    assert.equal(partyInsertIndex([], "marina"), 0);
  });

  test("another guest's request follows the approved ones, before the owner's songs", () => {
    assert.equal(partyInsertIndex(["marina", null, null], "caio"), 1);
  });

  test("guests take turns: a second request waits for everyone's first", () => {
    // Marina, Caio, then Marina's second: Caio's second goes after it, Bia's first before it.
    const upNext = ["marina", "caio", "marina", null];
    assert.equal(partyInsertIndex(upNext, "caio"), 3);
    assert.equal(partyInsertIndex(upNext, "bia"), 2);
    assert.equal(partyInsertIndex(upNext, "marina"), 3);
  });
});

describe("partySongState", () => {
  const party = {
    playing: "library:1",
    upNext: ["library:2", "library:3"],
    waiting: [{ ...request("r1", "caio", "library:4"), plusOnes: ["bia"] }],
    playedAt: new Map([
      ["library:5", 1_000_000 - 12 * 60_000],
      ["library:6", 1_000_000 - 45 * 60_000],
    ]),
    now: 1_000_000,
  };

  test("playing, queued with its place, and requested", () => {
    assert.deepEqual(partySongState("library:1", "marina", party), { kind: "playing" });
    assert.deepEqual(partySongState("library:3", "marina", party), { kind: "queued", position: 2 });
    assert.deepEqual(partySongState("library:4", "marina", party), {
      kind: "plusOne",
      requestId: "r1",
    });
    assert.deepEqual(partySongState("library:4", "caio", party), {
      kind: "yours",
      requestId: "r1",
    });
    assert.deepEqual(partySongState("library:4", "bia", party), { kind: "yours", requestId: "r1" });
  });

  test("a song played in the last half hour says so and can still be requested", () => {
    assert.deepEqual(partySongState("library:5", "marina", party), {
      kind: "request",
      playedAgoMs: 12 * 60_000,
    });
    assert.deepEqual(partySongState("library:6", "marina", party), {
      kind: "request",
      playedAgoMs: null,
    });
  });
});

describe("partyAccept", () => {
  test("three waiting per guest, thirty in all", () => {
    const three = ["a", "b", "c"].map((id) => request(id, "marina"));
    assert.equal(partyAccept("marina", three, 3), "guestLimit");
    assert.equal(partyAccept("caio", three, 3), "accepted");
    const full = Array.from({ length: PARTY_WAITING_LIMIT }, (_, i) => request(`${i}`, `g${i}`));
    assert.equal(partyAccept("caio", full, 3), "partyFull");
  });
});

describe("partyExpire", () => {
  test("a request unanswered for 20 minutes didn't get in", () => {
    const old = request("old", "marina", "library:1", 0);
    const fresh = request("fresh", "marina", "library:2", PARTY_REQUEST_EXPIRES_MS - 1);
    const { open, expired } = partyExpire([old, fresh], PARTY_REQUEST_EXPIRES_MS);
    assert.deepEqual(
      open.map((each) => each.id),
      ["fresh"],
    );
    assert.deepEqual(
      expired.map((each) => each.id),
      ["old"],
    );
  });
});

describe("names, network and summary", () => {
  test("a guest without a name is numbered", () => {
    const numbered = (n: number) => `Guest ${n}`;
    assert.equal(partyGuestName({ id: "x", name: "  ", number: 3 }, numbered), "Guest 3");
    assert.equal(partyGuestName({ id: "x", name: "Marina", number: 1 }, numbered), "Marina");
  });

  test("a typed name is trimmed and cut at 24 characters", () => {
    assert.equal(partyCleanName("  Ana   Clara "), "Ana Clara");
    assert.equal(partyCleanName(""), null);
    assert.equal(partyCleanName("Ca\u0000i\u202eo\u2069"), "Caio");
    assert.equal(partyCleanName("x".repeat(40))?.length, 24);
  });

  test("only a Wi-Fi or the phone's hotspot can hold a party", () => {
    assert.equal(partyCanStart({ kind: "none" }), false);
    assert.equal(partyCanStart({ kind: "hotspot", address: "192.168.43.1" }), true);
  });

  test("the summary counts requests and the ones that played", () => {
    assert.deepEqual(
      partySummary([{ kind: "requested" }, { kind: "requested" }, { kind: "played" }]),
      { requested: 2, played: 1 },
    );
    assert.equal(partyMinutesAgo(10_000), 1);
    assert.equal(partyMinutesAgo(12 * 60_000), 12);
  });
});
