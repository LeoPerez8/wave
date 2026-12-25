import assert from "node:assert/strict";
import { test } from "node:test";
import { makeExternalStore } from "@wave/client/externalStore";
import { catalogueOf, EMPTY_QUEUE, reduceQueue, upNext, type UpNextPlace } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { makePlaybackStores } from "../playback/playbackStores.ts";
import type { NativePlayerState } from "../native/wavePlayer.ts";

test("the owner's queue and notification share one fair writer, and guests see only receipts", async () => {
  const queue = makeExternalStore(
    reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds: ["playing", "owner"],
      context: { kind: "songs", id: null },
    }).state,
  );
  const playback = makePlaybackStores(() => {});
  const player = playback.playbackState;
  const playing = (id: string): NativePlayerState => ({
    isPlaying: true,
    status: "ready",
    item: { id, title: "Playing", artist: null, album: null, artworkUri: null },
    index: 0,
    playWhenReady: true,
    waitingForConnection: false,
    waitRanOut: false,
    errorCode: null,
    positionMs: 0,
    durationMs: 10000,
    at: 0,
  });
  const notices: string[] = [];
  const cancelled: string[] = [];
  const network = { covers: true, yt: true, changed: () => {} };
  let status = "";
  let event!: (data: Record<string, string>) => void;
  const replies = new Map<string, string>();
  Object.assign(globalThis, {
    partyFixture: {
      queue,
      player,
      strings: catalogueOf("en"),
      network,
      add: async (id: string, at: UpNextPlace) =>
        queue.set(
          reduceQueue(queue.get(), { type: "addToQueue", party: true, at, trackIds: [id] }).state,
        ),
      native: {
        addListener: (_: string, listener: typeof event) => {
          event = listener;
          return { remove() {} };
        },
        partyTokens: async () => ["token"],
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
    "@/native/waveNative": stubModule(
      `export const WaveNative=globalThis.partyFixture.native;
       export const subscribeConnectivity=(listener)=>{
         globalThis.partyFixture.network.changed=listener;
         return ()=>{globalThis.partyFixture.network.changed=()=>{}};
       };`,
    ),
    "@/settings/ytMobileData": stubModule(
      `export const ytOnlineAllowedNow=()=>globalThis.partyFixture.network.covers;
       export const ytMobileData={subscribe:()=>()=>{}};`,
    ),
    "@/playback/actions": stubModule(
      "export const queuePartySong=globalThis.partyFixture.add;export const queuePartyStream=(song,at)=>queuePartySong('yt:'+song.videoId,at)",
    ),
    "@/settings/dontPlayExplicit": stubModule("export const dontPlayExplicit=()=>false"),
    "@/settings/ytMusic": stubModule(
      "export const ytMusicEnabled=()=>globalThis.partyFixture.network.yt; export const subscribeYtMusicEnabled=()=>()=>{}",
    ),
    "@/party/partySearch": stubModule(
      "export const searchPartySongs=async()=>[{videoId:'hidden',title:'Stream',artists:['Artist'],album:null,durationMs:null,artworkUrl:'https://lh3.googleusercontent.com/cover=w60-h60-l90-rj',explicit:false}]",
    ),
    "@/playback/Player": stubModule("export const playbackState=globalThis.partyFixture.player"),
    "@/playback/Queue": stubModule("export const queueState=globalThis.partyFixture.queue"),
    "@/localisation/localisation": stubModule(
      "export const currentLocalisation=()=>globalThis.partyFixture",
    ),
  });
  // JS reconnects after a failure. There is no error event to replay.
  const first = queue.get().entries[0]!.key;
  playback.reportState({
    ...playing(first),
    status: "idle",
    isPlaying: false,
    playWhenReady: false,
    errorCode: "ytUnavailable",
  });
  const cold = session.listenForRequests([
    {
      id: "cold",
      title: "Cold",
      credit: "",
      album: "",
      durationMs: 5000,
      artwork: null,
      trackId: "playing",
    },
  ]);
  store.startParty({ kind: "hotspot", address: "localhost" }, "cold", 1234);
  event({ action: "request", id: "cold", guest: "uno", token: "cold", name: "" });
  assert.deepEqual(JSON.parse(replies.get("cold")!), { request: "cold" });
  store.endParty();
  cold.stop();
  notices.length = 0;
  playback.reportState(playing(first));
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
  playback.reportState({ ...playing(key), isPlaying: false, status: "idle" });
  playback.reportError({ itemId: key, message: "unavailable", code: "ytUnavailable" });
  assert.equal(JSON.parse(status).byGuest.uno.a.status, "missed");
  assert.equal(store.partyState.get()?.played, 0);
  playback.reportState(playing(key));
  assert.equal(JSON.parse(status).byGuest.uno.a.status, "playing");
  ask("d", "dos");
  queue.set(
    reduceQueue(queue.get(), {
      type: "addToQueue",
      trackIds: [...Array.from({ length: 101 }, (_, i) => "secret" + i), "private-a"],
    }).state,
  );
  // Add To Queue goes to the end of "Added by you", ahead of the guests' two requests.
  assert.equal(JSON.parse(status).queued.a, 102);
  assert.doesNotMatch(status, /private|secret/);
  assert.deepEqual(store.endParty(), { requested: 4, played: 1 });
  assert.equal(upNext(queue.get()).length, 105);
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
  store.partySettings.set({ approveEach: true, perGuest: 1 });
  const streams = session.listenForRequests([]);
  store.startParty({ kind: "hotspot", address: "localhost" }, "stream", 1234);
  assert.equal(JSON.parse(status).yt, true);
  event({ action: "search", query: "artist", id: "lookup" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(JSON.parse(replies.get("lookup")!).songs[0].id, "token");
  // For the phone alone, at 56 px on a 3x screen. The native inbox keeps it off the page.
  assert.equal(
    JSON.parse(replies.get("lookup")!).songs[0].cover,
    "https://lh3.googleusercontent.com/cover=w168-h168-l90-rj",
  );
  // The owner's mobile data choice reaches the phone's cover downloads as the network changes.
  assert.equal(JSON.parse(status).covers, true);
  network.covers = false;
  network.changed();
  assert.equal(JSON.parse(status).covers, false);
  Object.assign(network, { covers: true, yt: false });
  network.changed();
  assert.equal(JSON.parse(status).covers, false, "nothing comes from YouTube Music while it's off");
  network.yt = true;
  network.changed();
  ask("online", "uno", "token");
  ask("vote2", "dos", "token");
  assert.equal(store.partyState.get()?.waiting[0]?.source, "ytMusic");
  assert.equal(store.partyState.get()?.waiting[0]?.more, 1);
  session.decideRequest("online", true);
  await new Promise((resolve) => setImmediate(resolve));
  const streamEntry = upNext(queue.get())[0]!;
  assert.equal(streamEntry.trackId, "yt:hidden");
  queue.set(reduceQueue(queue.get(), { type: "playerMoved", key: streamEntry.key }).state);
  // An error can arrive before the new item. The store clears the old text
  // on a move but preserves the error code belonging to this stream.
  playback.reportError({ itemId: streamEntry.key, message: "unavailable", code: "ytUnavailable" });
  const failure: NativePlayerState = {
    ...playing(streamEntry.key),
    isPlaying: false,
    playWhenReady: false,
    status: "idle",
    errorCode: "ytUnavailable",
  };
  playback.reportState(failure);
  assert.equal(player.get().error, null);
  assert.equal(player.get().errorCode, "ytUnavailable");
  assert.equal(JSON.parse(status).byGuest.uno.online.status, "missed");
  assert.equal(JSON.parse(status).byGuest.dos.online.status, "missed");
  ask("retry", "uno", "token");
  assert.deepEqual(JSON.parse(replies.get("retry")!), { request: "retry" });
  session.decideRequest("retry", true);
  await new Promise((resolve) => setImmediate(resolve));
  const retry = upNext(queue.get())[0]!;
  assert.equal(retry.trackId, "yt:hidden");
  queue.set(reduceQueue(queue.get(), { type: "playerMoved", key: retry.key }).state);
  playback.reportState(playing(retry.key));
  ask("during", "uno", "token");
  assert.equal(JSON.parse(replies.get("during")!).kind, "playing");
  playback.reportState({ ...playing(retry.key), isPlaying: false, status: "ended" });
  ask("again", "uno", "token");
  assert.deepEqual(JSON.parse(replies.get("again")!), { request: "again" });
  queue.set(
    reduceQueue(EMPTY_QUEUE, {
      type: "play",
      context: { kind: "songs", id: null },
      trackIds: [...Array.from({ length: 105 }, (_, i) => "secret" + i), "yt:hidden", "yt:hidden"],
    }).state,
  );
  assert.deepEqual(JSON.parse(status).queued, { token: 105 });
  assert.doesNotMatch(status, /secret|yt:hidden/);
  const following = upNext(queue.get())[0]!;
  queue.set(reduceQueue(queue.get(), { type: "playerMoved", key: following.key }).state);
  assert.deepEqual(JSON.parse(status).queued, { token: 104 });
  store.endParty();
  streams.stop();
});
