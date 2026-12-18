import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { warmUp } from "./warmup.ts";

describe("the warm-up at an isolate's start", () => {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const realWarn = console.warn;
  afterEach(() => {
    globalThis.fetch = realFetch;
    console.error = realError;
    console.warn = realWarn;
  });

  test("runs the routes a phone's sync calls, every one answered, nothing sent and nothing logged", async () => {
    let sent = 0;
    globalThis.fetch = (() => {
      sent++;
      return Promise.reject(new Error("the warm-up sends nothing"));
    }) as typeof fetch;
    const logged: unknown[] = [];
    console.error = (...line: unknown[]) => logged.push(line);
    console.warn = (...line: unknown[]) => logged.push(line);

    const statuses = await warmUp();

    // The pull, a collaborative playlist's pull (refused: the account isn't in it), invites,
    // Soulseek, the log upload (no content) and two rows pushed to each table, three times over.
    assert.ok(statuses.length >= 18);
    assert.deepEqual(
      statuses.filter((status) => ![200, 204, 403].includes(status)),
      [],
    );
    assert.equal(statuses.filter((status) => status === 403).length, 3);
    assert.equal(sent, 0);
    assert.deepEqual(logged, []);
  });

  test("under the runtime's start-up rules, only the answers' bodies are refused: no timer and no fetch", async () => {
    // Cloudflare refuses I/O, timers and a `Response` with a body in a Worker's global scope.
    // A route reaches its answer before the refusal, so its own code still compiles; a timer
    // or a fetch would stop it halfway.
    const real = {
      Response: globalThis.Response,
      setTimeout: globalThis.setTimeout,
      timeout: AbortSignal.timeout,
    };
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
    const logged: unknown[] = [];
    console.error = (...line: unknown[]) => logged.push(line);
    console.warn = (...line: unknown[]) => logged.push(line);
    try {
      await warmUp();
    } finally {
      globalThis.Response = real.Response;
      globalThis.setTimeout = real.setTimeout;
      AbortSignal.timeout = real.timeout;
    }
    assert.ok(refused.length > 0);
    assert.deepEqual(
      refused.filter((what) => what !== "body"),
      [],
    );
    assert.deepEqual(logged, []);
  });
});
