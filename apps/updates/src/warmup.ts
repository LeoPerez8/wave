/**
 * Runs the routes phones and the desktop app call once, at an isolate's start, against a bucket
 * that is only this file's objects, so their code is compiled before the first request (#2222).
 *
 * V8 compiles a function the first time it runs. The update service gets a few hundred requests a
 * day, so nearly every one meets a new isolate and paid for compiling the pass check, the address
 * count and its route: most of its CPU's P99. An isolate's start has its own limit, apart from a
 * request's CPU, so the compiling moves there. Nothing here leaves the isolate: no `fetch`, no
 * binding, no timer, no random value, which the runtime refuses at start-up. It also refuses a
 * `Response` with a body there: a route that answers one gets that far, its own code compiled,
 * and the refusal is dropped. The same sync Worker warm-up is `apps/sync/src/warmup.ts`.
 */

import { UPDATE_PASS_HEADER } from "@wave/core";
import { desktopLatestKey } from "./desktopProtocol.ts";
import { assetKey, latestApkKey, latestKey, notesAnswerKey, updateKey } from "./layout.ts";
import type { RequestCounter } from "./limits.ts";
import { type UpdateStorage, createUpdateService } from "./service.ts";

/**
 * A key made for the warm-up alone, and a pass it signed that ends in 2100. Its private half was
 * thrown away, and no Worker is given this key, so the pass opens nothing but this warm-up.
 */
const WARM_UP_KEY = "MCowBQYDK2VwAyEAEUZUB8ru60NfMPkFjHAM+w/Nt1EAREOvBkHknVDvx7c=";
const WARM_UP_PASS =
  "1.4102444800.RLD8OGNA93NrAVCANYzrZxx0Ao3vV2_rh3Q91xnG9HqqumIhHA8Rk9jh3BWWwLFz2R5AEMpLJmJmTzK0rWX4AA";

const RUNTIME = "warm-up";
const UPDATE_ID = "warm-up-update";
const ASSET = "0".repeat(64);

/** A release line of the notes answer, as `notesAnswer` writes it (layout.ts). */
const release = (version: string) =>
  JSON.stringify({
    version,
    date: "2026-12-18T00:00:00.000Z",
    notes: { en: { new: ["warm-up"] }, "pt-BR": { new: ["warm-up"] } },
  });

/** What the warm-up's bucket holds, by key. */
const OBJECTS = new Map<string, string>([
  [latestKey("ti", RUNTIME), JSON.stringify({ updateId: UPDATE_ID })],
  [
    updateKey("ti", RUNTIME, UPDATE_ID),
    JSON.stringify({ id: UPDATE_ID, signed: { manifest: "{}", signature: 'sig="warm-up"' } }),
  ],
  [latestApkKey("ti"), '{"metadata":"{}","signature":"warm-up"}'],
  [notesAnswerKey("ti"), `{"releases":[\n${release("1.2.0-ti")},\n${release("1.1.0-ti")}\n]}`],
  [assetKey(ASSET), "warm-up"],
  [desktopLatestKey("ti"), "{}"],
]);

/**
 * The bucket as the routes read it. Its objects have no body stream: the runtime refuses a
 * `Response` with a body at start-up, and a route reaches that point either way.
 */
const bucket: UpdateStorage = {
  get: (key, options) => {
    const text = OBJECTS.get(key);
    if (text === undefined) return Promise.resolve(null);
    const bytes = new TextEncoder().encode(text);
    const read = options
      ? bytes.subarray(options.range.offset, options.range.offset + options.range.length)
      : bytes;
    return Promise.resolve({
      size: bytes.byteLength,
      body: null as unknown as ReadableStream,
      text: () => Promise.resolve(new TextDecoder().decode(read)),
      arrayBuffer: () => Promise.resolve(read.slice().buffer),
      httpMetadata: { contentType: "application/json" },
    });
  },
};

/** Every count is within its limit. */
const counter: RequestCounter = { count: () => Promise.resolve(true) };

/** A request with [headers], as the service reads it. */
const request = (path: string, headers: Record<string, string> = {}): Request =>
  ({
    method: "GET",
    url: `https://warm-up.invalid${path}`,
    headers: new Headers(headers),
  }) as unknown as Request;

/** The manifest check as Android's expo-updates sends it, on [current]. */
const check = (current: string, pass: boolean): Request =>
  request("/v1/manifest", {
    "expo-protocol-version": "1",
    "expo-platform": "android",
    "expo-channel-name": "ti",
    "expo-runtime-version": RUNTIME,
    "expo-current-update-id": current,
    "cf-connecting-ip": "192.0.2.1",
    ...(pass ? { [UPDATE_PASS_HEADER]: WARM_UP_PASS } : {}),
  });

/** A request a phone or the desktop app sends with no pass, from an address that is counted. */
const counted = (path: string): Request => request(path, { "cf-connecting-ip": "2001:db8::1" });

/** The requests, in the order a phone's update check sends them, then the rest. */
const requests = (): Request[] => [
  check(UPDATE_ID, true),
  counted("/v1/apk?channel=ti"),
  check("an-older-update", true),
  check(UPDATE_ID, false),
  request(`/v1/assets/${ASSET}`, { [UPDATE_PASS_HEADER]: WARM_UP_PASS }),
  counted(`/v1/assets/${ASSET}`),
  counted("/v1/notes?channel=ti&from=1.1.0-ti&to=1.2.0-ti"),
  counted("/v1/notes?channel=ti&from=0.0.0"),
  counted("/v1/desktop/ti/latest.json"),
];

/**
 * Runs [requests] through a service on the warm-up's bucket, and gives each one's status, or 0
 * for one the runtime stopped at its answer.
 */
export const warmUp = async (): Promise<number[]> => {
  const service = createUpdateService(bucket, {
    counter,
    updatePassPublicKeys: WARM_UP_KEY,
    log: () => undefined,
  });
  const statuses: number[] = [];
  // Three times over: V8 compiles a function again, faster, after its first few runs.
  for (const each of [...requests(), ...requests(), ...requests()]) {
    try {
      statuses.push((await service.fetch(each)).status);
    } catch {
      statuses.push(0);
    }
  }
  return statuses;
};
