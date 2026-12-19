import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { warmUp } from "./warmup.ts";

describe("the warm-up at an isolate's start", () => {
  const real = {
    fetch: globalThis.fetch,
    error: console.error,
    warn: console.warn,
    Response: globalThis.Response,
    setTimeout: globalThis.setTimeout,
    timeout: AbortSignal.timeout,
  };
  afterEach(() => {
    globalThis.fetch = real.fetch;
    console.error = real.error;
    console.warn = real.warn;
    globalThis.Response = real.Response;
    globalThis.setTimeout = real.setTimeout;
    AbortSignal.timeout = real.timeout;
  });

  test("runs the routes phones and the desktop app call, every one answered, nothing sent or logged", async () => {
    let sent = 0;
    globalThis.fetch = (() => {
      sent++;
      return Promise.reject(new Error("the warm-up sends nothing"));
    }) as typeof fetch;
    const logged: unknown[] = [];
    console.error = (...line: unknown[]) => logged.push(line);
    console.warn = (...line: unknown[]) => logged.push(line);

    const statuses = await warmUp();

    // A manifest check with nothing new, with an update, and without a pass; the APK; an asset
    // with and without a pass; What's New, Version History and the desktop app's check.
    assert.deepEqual(statuses.slice(0, 9), [204, 200, 200, 204, 200, 200, 200, 200, 200]);
    assert.equal(statuses.length, 27);
    assert.equal(sent, 0);
    assert.deepEqual(logged, []);
  });

  test("under the runtime's start-up rules, only the answers' bodies are refused: no timer and no fetch", async () => {
    // Cloudflare refuses I/O, timers, random values and a `Response` with a body in a Worker's
    // global scope. A route reaches its answer before the refusal, so its own code still
    // compiles; anything else would stop it halfway.
    const refused: string[] = [];
    const refuse = (what: string) => {
      refused.push(what);
      throw new Error(`Disallowed operation called within global scope: ${what}`);
    };
    class StartupResponse extends real.Response {
      constructor(body?: BodyInit | null, init?: ResponseInit) {
        if (body !== null && body !== undefined) refuse("body");
        super(body, init);
      }
      static override json(): Response {
        return refuse("body") as never;
      }
    }
    globalThis.Response = StartupResponse as typeof Response;
    globalThis.setTimeout = (() => refuse("timer")) as unknown as typeof setTimeout;
    AbortSignal.timeout = () => refuse("timer") as never;
    globalThis.fetch = (() => refuse("fetch")) as unknown as typeof fetch;
    const randomValues = crypto.getRandomValues;
    crypto.getRandomValues = (() => refuse("random")) as typeof crypto.getRandomValues;
    try {
      await warmUp();
    } finally {
      crypto.getRandomValues = randomValues;
    }
    assert.ok(refused.length > 0);
    assert.deepEqual(
      refused.filter((what) => what !== "body"),
      [],
    );
  });
});
