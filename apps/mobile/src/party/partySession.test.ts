import assert from "node:assert/strict";
import { test } from "node:test";
import { makeExternalStore } from "@wave/client/externalStore";
import { catalogueOf, EMPTY_QUEUE, reduceQueue, upNext, type UpNextPlace } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("the owner's queue and notification share one fair writer, and guests see only receipts", async () => {
  const queue = makeExternalStore(
    reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds: ["playing", "owner"],
      context: { kind: "songs", id: null },
    }).state,
  );
  const player = makeExternalStore({
    isPlaying: true,
    item: { id: "1" },
    error: null as string | null,
  });
  const notices: string[] = [];
  const cancelled: string[] = [];
  let status = "";
  let event!: (data: Record<string, string>) => void;
  const replies = new Map<string, string>();
  Object.assign(globalThis, {
    partyFixture: {
      queue,
      player,
      strings: catalogueOf("en"),
      add: async (id: string, at: UpNextPlace) =>
        queue.set(
          reduceQueue(queue.get(), { type: "addToQueue", party: true, at, trackIds: [id] }).state,
        ),
      native: {
        addListener: (_: string, listener: typeof event) => {
          event = listener;
          return { remove() {} };
        },
        partyNotify: async (_: string, _channel: string, line: string) => notices.push(line),
        partyCancel: async (id: string) => cancelled.push(id),
        partyPublish: async (json: string) => {
          status = json;
        },
        partyReply: async (id: string, json: string) => replies.set(id, json),
      },
    },
  });
  const [session, store] = await loadWithStubs<
    [typeof import("./partySession.ts"), typeof import("./party.ts")]
  >([import.meta.resolve("./partySession.ts"), import.meta.resolve("./party.ts")], {
    "@/native/waveNative": stubModule("export const WaveNative=globalThis.partyFixture.native"),
    "@/playback/actions": stubModule("export const queuePartySong=globalThis.partyFixture.add"),
    "@/playback/Player": stubModule("export const playbackState=globalThis.partyFixture.player"),
    "@/playback/Queue": stubModule("export const queueState=globalThis.partyFixture.queue"),
    "@/localisation/localisation": stubModule(
      "export const currentLocalisation=()=>globalThis.partyFixture",
    ),
  });
  const host = session.listenForRequests(
    ["a", "b", "c", "d"].map((id) => ({
      id,
      title: id,
      credit: "artist",
      album: "album",
      durationMs: 5000,
      artwork: null,
      trackId: "private-" + id,
    })),
  );
  store.startParty({ kind: "hotspot", address: "localhost" }, "code", 1234);
  const ask = (id: string, guest: string, token = id) =>
    event({ action: "request", id, guest, token, name: "" });
  ask("a", "uno");
  ask("b", "uno");
  ask("vote", "dos", "a");
  ask("c", "dos");
  assert.deepEqual(notices, [
    "Request from Guest 1: a",
    "Request from Guest 1: b",
    "Request from Guest 2: c",
  ]);
  assert.equal(store.partyState.get()?.waiting[0]?.more, 1);
  assert.equal(replies.get("vote"), replies.get("a"));
  event({ action: "approve", id: "a" });
  session.decideRequest("a", true);
  session.decideRequest("b", true);
  event({ action: "approve", id: "c" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    upNext(queue.get()).map((entry) => entry.trackId),
    ["private-a", "private-c", "private-b", "owner"],
  );
  assert.deepEqual(cancelled, ["a", "b", "c"]);
  assert.equal(JSON.parse(status).byGuest.dos.c.position, 2);
  assert.equal(JSON.parse(status).byGuest.dos.a.position, 1);
  assert.equal(JSON.parse(status).byGuest.dos.b, undefined);
  assert.equal(JSON.parse(status).byGuest.uno.c, undefined);
  assert.doesNotMatch(status, /private|Guest [0-9]/);
  const key = upNext(queue.get())[0]!.key;
  queue.set(reduceQueue(queue.get(), { type: "playerMoved", key }).state);
  assert.equal(JSON.parse(status).byGuest.uno.a.status, "queued");
  player.set({ isPlaying: false, item: { id: key }, error: "unavailable" });
  assert.equal(JSON.parse(status).byGuest.uno.a.status, "missed");
  assert.equal(store.partyState.get()?.played, 0);
  player.set({ isPlaying: true, item: { id: key }, error: null });
  assert.equal(JSON.parse(status).byGuest.uno.a.status, "playing");
  ask("d", "dos");
  assert.deepEqual(store.endParty(), { requested: 4, played: 1 });
  assert.equal(upNext(queue.get()).length, 3);
  host.stop();
  store.partySettings.set({ approveEach: false, perGuest: 1 });
  store.startParty({ kind: "hotspot", address: "localhost" }, "other", 1234);
  const automatic = session.listenForRequests([
    {
      id: "e",
      title: "e",
      credit: "artist",
      album: "album",
      durationMs: 5000,
      artwork: null,
      trackId: "private-e",
    },
  ]);
  ask("e", "uno");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(upNext(queue.get())[0]?.trackId, "private-e");
  assert.equal(store.partyState.get()?.waiting.length, 0);
  assert.equal(notices.length, 4);
  store.endParty();
  automatic.stop();
  assert.equal(queue.listenerCount(), 0);
});
