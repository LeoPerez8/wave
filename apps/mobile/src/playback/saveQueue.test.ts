import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  catalogueOf,
  EMPTY_QUEUE,
  OWNER_TASTE_MEMBER,
  type AppLanguage,
  type QueueState,
} from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

interface Toast {
  readonly message: string;
  readonly action: { readonly label: string; readonly run: () => void };
}

const HARNESS = "__saveQueueTest";
const harness = {
  language: "en" as AppLanguage,
  queue: EMPTY_QUEUE as QueueState,
  session: null as unknown,
  names: [] as string[],
  createFails: false,
  /** Whether the import took songs out, and so shows its own toast. */
  replaces: false,
  nowPlayingShown: false,
  /** What happened, in order. */
  done: [] as unknown[],
  toasts: [] as Toast[],
  localisation: () => ({ language: harness.language, strings: catalogueOf(harness.language) }),
  create: async (name: string, songs: unknown) => {
    if (harness.createFails) throw new Error("disk full");
    harness.done.push(["create", name, songs]);
    return { playlistId: 7, name };
  },
};
Object.assign(globalThis, { [HARNESS]: harness });

const shared = `globalThis.${HARNESS}`;
const [{ saveQueueEntry }] = await loadWithStubs<[typeof import("./saveQueue.ts")]>(
  [import.meta.resolve("./saveQueue.ts")],
  {
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ${shared}.localisation();`,
    ),
    "@/library/importPlaylists": stubModule(
      `export const saveImportedPlaylist = async (name) => {
         ${shared}.done.push(["import", name]);
         return { playlistId: 8, name };
       };
       export const offerImportUndo = () => ${shared}.replaces;`,
    ),
    "@/library/playlists": stubModule(
      `export const playlistNames = async () => ${shared}.names;
       export const createPlaylist = (...args) => ${shared}.create(...args);`,
    ),
    "@/library/routes": stubModule(
      `export const openPlaylist = (id) => ${shared}.done.push(["open", id]);`,
    ),
    "@/nowPlaying/sheet": stubModule(
      `export const isNowPlayingShown = () => ${shared}.nowPlayingShown;
       export const closeNowPlayingForLink = (go) => { ${shared}.done.push(["close"]); go(); };`,
    ),
    "@/overlay/alert": stubModule(
      `export const showError = async (title) => { ${shared}.done.push(["error", title]); };`,
    ),
    "@/overlay/overlay": stubModule(`export const followUp = (work) => work();`),
    "@/overlay/toast": stubModule(
      `export const showToast = (message, action) => { ${shared}.toasts.push({ message, action }); };`,
    ),
    "./magicSessionStore": stubModule(
      `export const magicSession = { get: () => ${shared}.session };`,
    ),
    "./Queue": stubModule(`export const queueState = { get: () => ${shared}.queue };`),
    "./queueTracks": stubModule(
      `export const queueTracks = { get: () => new Map() };
       export const queuedYtSong = () => null;`,
    ),
  },
);

const queueOf = (trackIds: readonly string[], index: number, session?: string): QueueState => ({
  ...EMPTY_QUEUE,
  context: session === undefined ? null : { kind: "magic", id: session },
  entries: trackIds.map((trackId, at) => ({ key: `k${at}`, trackId, contextIndex: at })),
  index,
});

/** Lets a save's awaited steps finish. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  Object.assign(harness, {
    language: "en",
    queue: queueOf(["1", "2", "3"], 1, "s1"),
    session: { id: "s1", seed: { kind: "track", id: "1", title: "Midnight City" } },
    names: [],
    createFails: false,
    replaces: false,
    nowPlayingShown: false,
    done: [],
    toasts: [],
  });
});

test("one tap saves the playing song and Up Next, and the toast's Open shows the playlist", async () => {
  harness.nowPlayingShown = true;
  const { place, entry } = saveQueueEntry();
  assert.equal(place, "sixth");
  assert.equal(entry.label, "Save as Playlist");
  entry.onPress();
  await settled();
  assert.deepEqual(harness.done, [
    [
      "create",
      "Magic Queue · Midnight City",
      [
        { source: "library", trackId: 2 },
        { source: "library", trackId: 3 },
      ],
    ],
  ]);
  const [toast] = harness.toasts;
  assert.equal(toast?.message, "Saved Magic Queue · Midnight City");
  assert.equal(toast?.action.label, "Open");
  toast?.action.run();
  assert.deepEqual(harness.done.slice(1), [["close"], ["open", 7]]);
});

test("a taken name is numbered without asking", async () => {
  harness.language = "pt-BR";
  harness.names = ["Fila Mágica · Midnight City"];
  saveQueueEntry().entry.onPress();
  await settled();
  assert.equal(harness.toasts[0]?.message, "Fila Mágica · Midnight City 2 salva");
  assert.equal(harness.toasts[0]?.action.label, "Abrir");
});

test("saves the queue as it is at the tap, though the song changes while names are read", async () => {
  const { entry } = saveQueueEntry();
  harness.queue = queueOf(["1", "2", "3"], 2, "s1");
  entry.onPress();
  harness.queue = queueOf(["9"], 0);
  await settled();
  assert.deepEqual(harness.done, [
    ["create", "Magic Queue · Midnight City", [{ source: "library", trackId: 3 }]],
  ]);
});

test("a failed save says so, with no toast", async () => {
  harness.createFails = true;
  saveQueueEntry().entry.onPress();
  await settled();
  assert.deepEqual(harness.done, [["error", "Couldn't save the queue as a playlist"]]);
  assert.deepEqual(harness.toasts, []);
});

test("a Jam keeps its own entry, first, named after its people", async () => {
  const marina = {
    accountId: "acc-marina",
    name: "Marina",
    photo: null,
    summary: { at: 0, orbit: [], taste: { songs: [], artists: [], genres: [] }, disliked: [] },
  };
  harness.session = {
    id: "s1",
    seed: { kind: "list", id: "jam:acc-marina", title: "Jam" },
    tasteMembers: [OWNER_TASTE_MEMBER, marina],
  };
  const { place, entry } = saveQueueEntry();
  assert.equal(place, "first");
  entry.onPress();
  await settled();
  assert.deepEqual(harness.done, [["import", "Jam · Marina"]]);
  assert.equal(harness.toasts[0]?.message, "Saved Jam · Marina");
  // Saved over a playlist, only the replace's own toast shows, with Undo.
  harness.replaces = true;
  entry.onPress();
  await settled();
  assert.equal(harness.toasts.length, 1);
});
