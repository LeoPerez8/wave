import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { orbitSummary, type OrbitSummary } from "@wave/core";

import type { CollaborationTransport } from "./collaborationService.ts";
import { orbitService } from "./orbitService.ts";

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: string | null;
}

/** A transport that answers [reply] and keeps what was sent, or rejects with [error]. */
const transport = (
  reply: { readonly status: number; readonly body: string },
  error?: unknown,
): CollaborationTransport & { readonly sent: Sent[] } => {
  const sent: Sent[] = [];
  return {
    sent,
    request: async (method, path, body) => {
      sent.push({ method, path, body });
      if (error !== undefined) throw error;
      return reply;
    },
  };
};

const coded = (code: string): Error => Object.assign(new Error(code), { code });

const AT = 1_800_000_000_000;

const SUMMARY: OrbitSummary = orbitSummary({
  at: AT,
  orbit: Array.from({ length: 9 }, (_, n) => ({
    title: `Song ${n}`,
    credit: "Bo",
    album: null,
    albumArtist: "Bo",
    discNumber: null,
    trackNumber: null,
    durationMs: null,
    videoId: null,
  })),
  taste: { at: AT, songs: new Map(), artists: new Map(), genres: new Map() },
  dislikes: [],
  librarySong: () => undefined,
})!;

const PHOTO = "https://lh3.googleusercontent.com/a/bo=s96-c";

describe("orbitService", () => {
  test("put sends the account's summary and answers what the service did", async () => {
    const service = transport({ status: 204, body: "" });
    assert.deepEqual(await orbitService(service).put(SUMMARY), { type: "done", value: null });
    assert.deepEqual(service.sent, [
      { method: "PUT", path: "/v1/orbit", body: JSON.stringify(SUMMARY) },
    ]);
  });

  test("remove takes the account's summary off the service", async () => {
    const service = transport({ status: 204, body: "" });
    assert.deepEqual(await orbitService(service).remove(), { type: "done", value: null });
    assert.deepEqual(service.sent, [{ method: "DELETE", path: "/v1/orbit", body: null }]);
  });

  test("list answers the other accounts' orbits, with who each is", async () => {
    const service = transport({
      status: 200,
      body: JSON.stringify({
        orbits: [{ accountId: "bo", name: "Bo Lima", photoUrl: PHOTO, summary: SUMMARY }],
      }),
    });
    assert.deepEqual(await orbitService(service).list(), {
      type: "done",
      value: [{ accountId: "bo", name: "Bo Lima", photo: PHOTO, summary: SUMMARY }],
    });
    assert.deepEqual(service.sent, [{ method: "GET", path: "/v1/orbits", body: null }]);
  });

  test("listening answers the other accounts' last starts, with the service's time", async () => {
    const start = {
      recordingKey: "teardrop|massive attack",
      videoId: null,
      title: "Teardrop",
      credit: "Massive Attack",
      album: null,
      durationMs: 330_000,
    };
    const served = { now: AT, listening: [{ accountId: "bo", song: start, startedAt: AT - 1 }] };
    const service = transport({ status: 200, body: JSON.stringify(served) });
    assert.deepEqual(await orbitService(service).listening(), { type: "done", value: served });
    assert.deepEqual(service.sent, [{ method: "GET", path: "/v1/listening", body: null }]);
  });

  test("a summary past the cap is refused, and nothing reaching the service is told apart", async () => {
    const full = orbitService(
      transport({ status: 413, body: '{"error":"limit","limit":"maxOrbitSummaryBytes"}' }),
    );
    assert.deepEqual(await full.put(SUMMARY), {
      type: "refused",
      refusal: "full",
      limit: "maxOrbitSummaryBytes",
    });
    const offline = orbitService(transport({ status: 0, body: "" }, coded("ERR_WAVE_OFFLINE")));
    assert.deepEqual(await offline.list(), { type: "offline" });
    const signedOut = orbitService(
      transport({ status: 0, body: "" }, coded("ERR_WAVE_SIGNED_OUT")),
    );
    assert.deepEqual(await signedOut.remove(), { type: "failed", status: null });
  });
});
