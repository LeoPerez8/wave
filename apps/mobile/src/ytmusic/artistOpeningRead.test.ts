import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_SEARCHES, type YtArtistSaved } from "@wave/core";

import { createArtistOpeningRead } from "./artistOpeningRead.ts";
import type { NativeYtSong } from "../native/waveYtMusic.ts";

// The phone's artist page has no toggle: after an ask that got no answer it
// asks again when the connection comes back, while it may go online.

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
};
/** The phone's page: no pick, and it may go online (`useYtOnlineAllowed`). */
const phonePage = {
  enabled: true,
  settled: true,
  contentReady: true,
  integrated: false,
  always: true,
  pick: null,
};
const found: YtArtistSaved<NativeYtSong> = {
  outcome: "found",
  checkedAt: Date.now(),
  browseId: "justice",
  page: { name: "Justice", songs: [], allSongs: [], albums: [], singles: [], channelId: null },
};

/** A reader over a phone whose connectivity and mobile data a test changes. */
const phone = (answers: (() => Promise<YtArtistSaved<NativeYtSong>>)[]) => {
  const listeners = new Set<() => void>();
  const network = { connected: true, allowed: true, requests: 0 };
  const reader = createArtistOpeningRead<NativeYtSong>({
    restore: async () => null,
    request: () => {
      network.requests++;
      const next = answers.shift();
      return next === undefined ? new Promise(() => {}) : next();
    },
    online: () => network.connected,
    allowance: () => NO_SEARCHES,
    always: () => network.allowed,
    subscribeConnectivity: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return { reader, network, changed, listeners };
};

test("an artist page opened offline asks once the phone is back online", async () => {
  const { reader, network, changed } = phone([async () => found]);
  network.connected = false;
  reader.open("Justice");
  reader.update(phonePage);
  await flush();
  assert.deepEqual(reader.snapshot().state, { status: "ready", saved: null, failure: "offline" });
  assert.equal(network.requests, 0);

  network.connected = true;
  changed();
  await flush();
  assert.equal(network.requests, 1);
  assert.deepEqual(reader.snapshot().state, { status: "ready", saved: found, failure: null });
  reader.close();
});

test("an ask that got no answer is asked again on a connectivity change, not otherwise", async () => {
  const { reader, network, changed } = phone([
    () => Promise.reject({ reason: "failed" }),
    async () => found,
  ]);
  reader.open("Justice");
  reader.update(phonePage);
  await flush();
  assert.equal(network.requests, 1);
  const failed = reader.snapshot().state;
  assert.equal(failed.status === "ready" ? failed.failure : undefined, "failed");

  reader.update(phonePage);
  await flush();
  assert.equal(network.requests, 1, "a render alone doesn't ask again");

  changed();
  await flush();
  assert.equal(network.requests, 2);
  assert.deepEqual(reader.snapshot().state, { status: "ready", saved: found, failure: null });

  changed();
  await flush();
  assert.equal(network.requests, 2, "an answer that stands isn't asked again");
  reader.close();
});

test("back online on mobile data with the switch off, or after the page left, it asks nothing", async () => {
  const { reader, network, changed, listeners } = phone([async () => found]);
  network.connected = false;
  reader.open("Justice");
  reader.update(phonePage);
  await flush();

  network.connected = true;
  network.allowed = false;
  changed();
  await flush();
  assert.equal(network.requests, 0, "mobile data with Use mobile data for YT Music off");

  reader.close();
  assert.equal(listeners.size, 0, "a closed read stops following the network");
  network.allowed = true;
  changed();
  await flush();
  assert.equal(network.requests, 0);
});

test("Try Again under a Library artist's quiet line asks once more, and offline says so again", async () => {
  const { reader, network } = phone([
    () => Promise.reject({ reason: "failed" }),
    async () => found,
  ]);
  reader.open("Justice");
  reader.update(phonePage);
  await flush();
  assert.equal(network.requests, 1);

  network.connected = false;
  reader.tryAgain();
  await flush();
  assert.equal(network.requests, 1);
  assert.deepEqual(reader.snapshot().state, { status: "ready", saved: null, failure: "offline" });

  network.connected = true;
  reader.tryAgain();
  await flush();
  assert.equal(network.requests, 2);
  assert.deepEqual(reader.snapshot().state, { status: "ready", saved: found, failure: null });
  reader.close();
});
