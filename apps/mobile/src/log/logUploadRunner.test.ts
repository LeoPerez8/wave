import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatLogEntry, LOG_UPLOAD_MAX_BYTES, type LogUploadCursor } from "@wave/core";
import { createLogUploadRunner, type LogUploadDeps } from "./logUploadRunner.ts";

const HEADER = "Wave 0.9.0-ti (build 1)\n\n";
const at = Date.UTC(2026, 11, 6, 9);
const info = (n: number): string =>
  formatLogEntry({ at: at + n, level: "info", tag: "app", message: `entry ${n}` });
const crash = formatLogEntry({ at, level: "fatal", tag: "uncaught", message: "TypeError: boom" });

/** A phone whose log holds [log], signed in and with the switch on unless told otherwise. */
const phone = (log: string, overrides: Partial<LogUploadDeps> = {}) => {
  const sent: string[] = [];
  let cursor: LogUploadCursor | null = null;
  const state = { log, status: 204, enabled: true, signedIn: true };
  const deps: LogUploadDeps = {
    enabled: () => state.enabled,
    signedIn: async () => state.signedIn,
    flush: async () => {},
    read: async () => state.log,
    header: () => HEADER,
    send: async (body) => {
      sent.push(body);
      return state.status;
    },
    cursor: { get: () => cursor, set: (next) => (cursor = next) },
    warn: () => {},
    ...overrides,
  };
  return { runner: createLogUploadRunner(deps), sent, state };
};

describe("log uploads", () => {
  it("going to the background sends what's new, then nothing until more is written", async () => {
    const { runner, sent, state } = phone(info(0) + info(1));
    await runner.background();
    assert.deepEqual(sent, [HEADER + info(0) + info(1)]);
    await runner.background();
    assert.equal(sent.length, 1);
    state.log += info(2);
    await runner.background();
    assert.deepEqual(sent.at(-1), HEADER + info(2));
  });

  it("with the switch off, nothing is sent", async () => {
    const { runner, sent, state } = phone(info(0));
    state.enabled = false;
    await runner.background();
    await runner.launched();
    assert.deepEqual(sent, []);
  });

  it("signed out, nothing is sent", async () => {
    const { runner, sent, state } = phone(info(0) + crash);
    state.signedIn = false;
    await runner.background();
    await runner.launched();
    assert.deepEqual(sent, []);
  });

  for (const gate of ["enabled", "signedIn"] as const) {
    it(`keeps the crash for later if ${gate} changes during the read`, async () => {
      const { runner, sent, state } = phone(crash, {
        read: async () => {
          state[gate] = false;
          return crash;
        },
      });
      await runner.launched();
      assert.deepEqual(sent, []);
    });

    it(`resumes after the successful batch if ${gate} changes during upload`, async () => {
      const log = Array.from({ length: Math.ceil(LOG_UPLOAD_MAX_BYTES / info(0).length) }, (_, i) =>
        info(i),
      ).join("");
      const { runner, sent, state } = phone(log, {
        send: async (body) => {
          sent.push(body);
          state[gate] = false;
          return 204;
        },
      });
      await runner.background();
      assert.equal(sent.length, 1);
      state[gate] = true;
      await runner.background();
      assert.equal(sent.length, 2);
      assert.equal(sent.map((body) => body.slice(HEADER.length)).join(""), log);
    });
  }

  it("honours an opt-out while checking the session before sending", async () => {
    let read = false;
    const { runner, sent, state } = phone(crash, {
      read: async () => {
        read = true;
        return crash;
      },
      signedIn: async () => {
        if (read) state.enabled = false;
        return true;
      },
    });
    await runner.background();
    assert.deepEqual(sent, []);
  });

  it("a failed upload is tried once more at the next background, not in a loop", async () => {
    const { runner, sent, state } = phone(info(0));
    state.status = 503;
    await runner.background();
    assert.equal(sent.length, 1);
    state.status = 204;
    await runner.background();
    assert.deepEqual(sent, [HEADER + info(0), HEADER + info(0)]);
    await runner.background();
    assert.equal(sent.length, 2);
  });

  it("offline, the upload waits for the next turn", async () => {
    let tries = 0;
    const { runner, sent } = phone(info(0), {
      send: async () => {
        tries++;
        throw Object.assign(new Error("offline"), { code: "ERR_WAVE_OFFLINE" });
      },
    });
    await runner.background();
    assert.equal(tries, 1);
    assert.deepEqual(sent, []);
  });

  it("a launch sends only when the last session ended in a crash", async () => {
    const { runner, sent, state } = phone(info(0));
    await runner.launched();
    assert.deepEqual(sent, []);
    state.log += crash;
    await runner.launched();
    assert.deepEqual(sent, [HEADER + info(0) + crash]);
  });
});
