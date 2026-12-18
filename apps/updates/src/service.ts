/**
 * The update service's routes, over `UpdateStorage`, which R2 implements in production
 * (worker.ts) and memory in the tests. They answer GET only and write nothing: `UpdateStorage`
 * can only read, though the binding itself can write and delete. A verified update pass skips the
 * address limits (limits.ts). See README.md.
 */

import { desktopRouteOf, serveDesktop } from "./desktopRoute.ts";
import {
  UPDATE_PASS_HEADER,
  importUpdatePassPublicKeys,
  updatePassIsValid,
  versionOrder,
} from "@wave/core";

import {
  type Channel,
  type LatestUpdate,
  type SignedManifest,
  type StoredUpdate,
  assetKey,
  isChannel,
  latestApkKey,
  latestKey,
  NOTES_WINDOW,
  notesAnswerKey,
  updateKey,
} from "./layout.ts";
import {
  type CountKey,
  type CountedRoute,
  DAILY_LIMITS,
  DAILY_LIMIT_PER_ASSET,
  type RequestCounter,
  addressKey,
  assetCountKey,
  dayEndsAt,
  dayOf,
} from "./limits.ts";

export interface UpdateStorage {
  get(
    key: string,
    options?: { range: { offset: number; length: number } },
  ): Promise<{
    readonly size?: number;
    readonly body: ReadableStream;
    text(): Promise<string>;
    arrayBuffer(): Promise<ArrayBuffer>;
    readonly httpMetadata?: { readonly contentType?: string };
  } | null>;
}

// The headers every answer to expo-updates' check carries; max-age=0 so a phone always asks.
const PROTOCOL_HEADERS = {
  "expo-protocol-version": "1",
  "expo-sfv-version": "0",
  "cache-control": "private, max-age=0",
};

const BOUNDARY = "wave-update";

const noUpdate = (): Response => new Response(null, { status: 204, headers: PROTOCOL_HEADERS });
const refuse = (message: string): Response => new Response(message, { status: 400 });
const notFound = (): Response => new Response("Not found", { status: 404 });

const part = (name: string, body: string, signature?: string): string =>
  `--${BOUNDARY}\r\n` +
  `content-disposition: form-data; name="${name}"\r\n` +
  `content-type: application/json; charset=utf-8\r\n` +
  (signature === undefined ? "" : `expo-signature: ${signature}\r\n`) +
  `\r\n${body}\r\n`;

// The manifest goes out byte for byte as it was signed. expo-updates doesn't check the extensions.
const updateAnswer = ({ manifest, signature }: SignedManifest): string =>
  part("manifest", manifest, signature) +
  part("extensions", JSON.stringify({ assetRequestHeaders: {} })) +
  `--${BOUNDARY}--\r\n`;

const latestUpdate = async (
  storage: UpdateStorage,
  channel: Channel,
  runtimeVersion: string,
): Promise<StoredUpdate | null> => {
  const latest = await storage.get(latestKey(channel, runtimeVersion));
  if (!latest) return null;
  const { updateId } = JSON.parse(await latest.text()) as LatestUpdate;
  const update = await storage.get(updateKey(channel, runtimeVersion, updateId));
  if (!update) {
    console.error(`update service: ${channel}/${runtimeVersion} points to a missing ${updateId}`);
    return null;
  }
  return JSON.parse(await update.text()) as StoredUpdate;
};

const manifestRoute = async (request: Request, storage: UpdateStorage): Promise<Response> => {
  const header = (name: string) => request.headers.get(name) ?? "";
  if (header("expo-protocol-version") !== "1") return refuse("Unsupported protocol version");
  if (header("expo-platform") !== "android") return refuse("Unsupported platform");
  const channel = header("expo-channel-name");
  if (!isChannel(channel)) return refuse("Unknown channel");
  const runtimeVersion = header("expo-runtime-version");
  if (runtimeVersion === "") return refuse("No runtime version");

  const update = await latestUpdate(storage, channel, runtimeVersion);
  if (!update || update.id === header("expo-current-update-id")) return noUpdate();

  return new Response(updateAnswer(update.signed), {
    headers: { ...PROTOCOL_HEADERS, "content-type": `multipart/mixed; boundary=${BOUNDARY}` },
  });
};

const GUARDED_CACHE = { "cache-control": "private, no-store" };

const assetRoute = async (
  key: string,
  storage: UpdateStorage,
  guarded: boolean,
): Promise<Response> => {
  const missing = () =>
    new Response("Not found", { status: 404, headers: guarded ? GUARDED_CACHE : {} });
  if (!/^[0-9a-f]{64}$/.test(key)) return missing();
  const object = await storage.get(assetKey(key));
  if (!object) return missing();
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      ...(guarded ? GUARDED_CACHE : { "cache-control": "public, max-age=31536000, immutable" }),
    },
  });
};

const NOTES_HEADERS = { "content-type": "application/json", "cache-control": "private, max-age=0" };

/** How a release line of the stored answer starts: its version first. */
const RELEASE_START = new TextEncoder().encode('{"version":"');
const RELEASES_OPEN = new TextEncoder().encode('{"releases":[');
const RELEASES_CLOSE = new TextEncoder().encode("]}");
const NEWLINE = 0x0a;
const QUOTE = 0x22;
const COMMA = 0x2c;

/** The version a release line of the answer starts with, or null for any other line. */
const releaseVersion = (bytes: Uint8Array, lineStart: number, lineEnd: number): string | null => {
  const versionStart = lineStart + RELEASE_START.length;
  if (versionStart > lineEnd) return null;
  for (let index = 0; index < RELEASE_START.length; index += 1) {
    if (bytes[lineStart + index] !== RELEASE_START[index]) return null;
  }
  const versionEnd = bytes.indexOf(QUOTE, versionStart);
  if (versionEnd === -1 || versionEnd > lineEnd) return null;
  return String.fromCharCode(...bytes.subarray(versionStart, versionEnd));
};

/**
 * The notes of the channel's releases after `from` and up to `to`, newest first, from the answer
 * publishing notes stored (layout.ts, `notesAnswer`). The whole history is that answer sent as it
 * is. Any other ask reads only its first `NOTES_WINDOW` bytes and picks complete lines by their
 * version, parsing none, so no ask costs more however long the history grows.
 */
const notesRoute = async (url: URL, storage: UpdateStorage): Promise<Response> => {
  const channel = url.searchParams.get("channel") ?? "";
  if (!isChannel(channel)) return refuse("Unknown channel");
  // No `from` asks for the channel's whole history, and so does 0.0.0, as Version History asks.
  const fromParam = url.searchParams.get("from");
  const from = fromParam === null ? 0 : versionOrder(fromParam);
  if (from === null) return refuse("Not a version to count from");
  const toParam = url.searchParams.get("to");
  const to = toParam === null ? Number.POSITIVE_INFINITY : versionOrder(toParam);
  if (to === null) return refuse("Not a version to count up to");

  const key = notesAnswerKey(channel);
  const asksWholeHistory = from === 0 && toParam === null;
  const stored = await storage.get(
    key,
    asksWholeHistory ? undefined : { range: { offset: 0, length: NOTES_WINDOW } },
  );
  if (!stored) {
    // Publishing notes writes it; until then, an ask is a failed fetch the app tries again.
    console.error(`update service: ${key} is missing (apps/updates/README.md, Notes)`);
    return new Response("No notes yet", { status: 503, headers: NOTES_HEADERS });
  }
  if (asksWholeHistory) return new Response(stored.body, { headers: NOTES_HEADERS });

  // Bytes, never text: the window is sliced as it came, with no decoding and no copy per line.
  const head = new Uint8Array(await stored.arrayBuffer());
  let start = -1;
  let end = -1;
  // What follows the last newline is a release the window cut, or nothing.
  for (
    let lineStart = 0, lineEnd = head.indexOf(NEWLINE);
    lineEnd !== -1;
    lineStart = lineEnd + 1, lineEnd = head.indexOf(NEWLINE, lineStart)
  ) {
    const version = releaseVersion(head, lineStart, lineEnd);
    if (version === null) continue;
    const order = versionOrder(version) ?? 0;
    // Newest first, so every line after this one is older still, and the picked lines are one run.
    if (order <= from) break;
    if (order > to) continue;
    if (start === -1) start = lineStart;
    end = head[lineEnd - 1] === COMMA ? lineEnd - 1 : lineEnd;
  }
  const releases = start === -1 ? [] : [head.subarray(start, end)];
  return new Response(new Blob([RELEASES_OPEN, ...releases, RELEASES_CLOSE]), {
    headers: NOTES_HEADERS,
  });
};

const apkRoute = async (url: URL, storage: UpdateStorage): Promise<Response> => {
  const channel = url.searchParams.get("channel") ?? "";
  if (!isChannel(channel)) return refuse("Unknown channel");
  const object = await storage.get(latestApkKey(channel));
  if (!object) return notFound();
  return new Response(object.body, {
    headers: { "content-type": "application/json", "cache-control": "private, max-age=0" },
  });
};

/** The counted route a path belongs to, or null for one that's answered 404 at no cost. */
const routeOf = (pathname: string): CountedRoute | null => {
  if (pathname === "/v1/manifest") return "manifest";
  if (pathname === "/v1/notes") return "notes";
  if (pathname === "/v1/apk") return "apk";
  return /^\/v1\/assets\/[^/]+$/.test(pathname) ? "assets" : null;
};

/**
 * The answer once an address has had its answers for the day. The manifest's is the protocol's
 * "nothing new", which expo-updates takes as a finished check: the phone stays on what it runs
 * and checks again later. The other routes say to come back after the next UTC midnight.
 */
const pastLimit = (route: CountedRoute, now: number): Response => {
  const day = dayOf(now);
  const retryAfter = String(Math.max(1, Math.ceil((dayEndsAt(day) - now) / 1000)));
  if (route === "manifest") {
    return new Response(null, {
      status: 204,
      headers: { ...PROTOCOL_HEADERS, "retry-after": retryAfter },
    });
  }
  return new Response("Too many requests today", {
    status: 429,
    headers: { "retry-after": retryAfter, "cache-control": "private, max-age=0" },
  });
};

/** How many refusals an isolate remembers before it starts over. */
const REMEMBERED_REFUSALS = 10_000;

export interface UpdateServiceOptions {
  /** Counts each address's answers. Without one, nothing is counted. */
  readonly counter?: RequestCounter;
  readonly now?: () => number;
  readonly updatePassPublicKeys?: string;
  readonly requireUpdatePass?: boolean;
  readonly log?: (message: string) => void;
}

/** The service. Make one per isolate: it remembers who it refused today, so as not to ask again. */
export const createUpdateService = (
  storage: UpdateStorage,
  {
    counter,
    now = Date.now,
    updatePassPublicKeys,
    requireUpdatePass = false,
    log = console.warn,
  }: UpdateServiceOptions = {},
) => {
  const loadKeys = async () => {
    try {
      const keys = await importUpdatePassPublicKeys(updatePassPublicKeys ?? "");
      if (requireUpdatePass && keys.length === 0) {
        log("update service: update pass verification keys are missing; using address limits");
      }
      return keys;
    } catch {
      log("update service: update pass verification keys are invalid; using address limits");
      return [];
    }
  };
  let verificationKeys: ReturnType<typeof loadKeys> | undefined;

  /** `<address key> <count key>` to the day it was refused on. */
  const refused = new Map<string, string>();

  /** Whether the address may have one more under `key` today. A failing count lets it through. */
  const counted = async (
    counts: RequestCounter,
    address: string,
    key: CountKey,
    max: number,
  ): Promise<boolean> => {
    const day = dayOf(now());
    const remembered = `${address} ${key}`;
    if (refused.get(remembered) === day) return false;
    let within: boolean;
    try {
      within = await counts.count(address, key, day, max);
    } catch (error) {
      // Only public requests reach the counts. Their outage mustn't stop updates.
      console.error(
        "update service: the request count failed:",
        error instanceof Error ? error.message : "unknown",
      );
      return true;
    }
    if (!within) {
      if (refused.size >= REMEMBERED_REFUSALS) refused.clear();
      refused.set(remembered, day);
    }
    return within;
  };

  /**
   * Whether the address may have this answer today: within its route's count and, for an asset,
   * within that asset's own. The route is counted first, so an address past it writes nothing.
   */
  const withinLimit = async (
    request: Request,
    route: CountedRoute,
    pathname: string,
  ): Promise<boolean> => {
    // Cloudflare sets it on every request that reaches the Worker; only the tests leave it out.
    // Kept only as a hash, and never logged.
    const address = request.headers.get("cf-connecting-ip");
    if (counter === undefined || address === null) return true;
    const key = await addressKey(address);
    if (!(await counted(counter, key, route, DAILY_LIMITS[route]))) return false;
    if (route !== "assets") return true;
    const asset = assetCountKey(pathname.slice("/v1/assets/".length));
    return asset === null || (await counted(counter, key, asset, DAILY_LIMIT_PER_ASSET));
  };

  return {
    fetch: async (request: Request): Promise<Response> => {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      const url = new URL(request.url);
      const { pathname } = url;
      const desktop = desktopRouteOf(pathname);
      const route = desktop?.kind ?? routeOf(pathname);
      if (route === null) return notFound();
      const pass = request.headers.get(UPDATE_PASS_HEADER);
      // The keys matter only to check a pass, or to refuse a request without one.
      const keys =
        pass !== null || requireUpdatePass ? await (verificationKeys ??= loadKeys()) : [];
      const valid =
        keys.length > 0 && pass !== null && (await updatePassIsValid(keys, pass, now()));
      const guarded = requireUpdatePass && keys.length > 0;
      if (guarded && !valid) {
        if (route === "manifest") return noUpdate();
        if (route === "assets") {
          return new Response("Update pass required", { status: 403, headers: GUARDED_CACHE });
        }
      }
      if (!valid && !(await withinLimit(request, route, pathname))) return pastLimit(route, now());
      if (desktop) return serveDesktop(storage, desktop, request.headers.get("range"));
      switch (route) {
        case "desktop":
        case "desktop-file":
          return notFound();
        case "manifest":
          return manifestRoute(request, storage);
        case "notes":
          return notesRoute(url, storage);
        case "apk":
          return apkRoute(url, storage);
        case "assets":
          return assetRoute(pathname.slice("/v1/assets/".length), storage, guarded || valid);
      }
    },
  };
};
