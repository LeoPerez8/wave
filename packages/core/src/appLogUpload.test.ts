import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  formatLogEntry,
  LOG_UPLOAD_MAX_BYTES,
  type LogUploadCursor,
  nextLogUpload,
  readLogUploadCursor,
  readSendLogs,
  storedLogUploadCursor,
  storedSendLogs,
  trimLog,
} from "./index.ts";

const at = Date.UTC(2026, 11, 6, 9, 30, 0, 0);
const HEADER = "Wave 0.9.0-ti (build 1)\nAndroid 15 (API 35)\n\n";

const entry = (n: number, message = `entry ${n}`): string =>
  formatLogEntry({ at: at + n, level: "info", tag: "WaveTiming", message });
const log = (from: number, to: number): string => {
  let text = "";
  for (let n = from; n < to; n++) text += entry(n);
  return text;
};
const bytes = (text: string): number => Buffer.byteLength(text, "utf8");

/** Every upload until nothing is new, as the phone would send them, and the cursor after. */
const drain = (
  text: string,
  cursor: LogUploadCursor | null,
  maxBytes?: number,
): { bodies: string[]; cursor: LogUploadCursor | null } => {
  const bodies: string[] = [];
  let at = cursor;
  for (let i = 0; i < 1_000; i++) {
    const upload = nextLogUpload(text, at, HEADER, maxBytes);
    if (upload === null) return { bodies, cursor: at };
    bodies.push(upload.body);
    at = upload.cursor;
  }
  throw new Error("never ran out");
};

const withoutHeaders = (bodies: readonly string[]): string =>
  bodies
    .map((body) => {
      assert.ok(body.startsWith(HEADER), "each upload starts with the header");
      return body.slice(HEADER.length);
    })
    .join("");

describe("nextLogUpload", () => {
  test("the first upload sends the whole log after the header", () => {
    const text = log(0, 5);
    const upload = nextLogUpload(text, null, HEADER);
    assert.ok(upload !== null);
    assert.equal(upload.body, HEADER + text);
    assert.equal(upload.more, false);
  });

  test("an empty log sends nothing", () => {
    assert.equal(nextLogUpload("", null, HEADER), null);
  });

  test("nothing is sent when no entry is new since the last upload", () => {
    const text = log(0, 5);
    const first = nextLogUpload(text, null, HEADER);
    assert.ok(first !== null);
    assert.equal(nextLogUpload(text, first.cursor, HEADER), null);
  });

  test("the next upload sends only the entries written since", () => {
    const first = nextLogUpload(log(0, 5), null, HEADER);
    assert.ok(first !== null);
    const next = nextLogUpload(log(0, 8), first.cursor, HEADER);
    assert.ok(next !== null);
    assert.equal(next.body, HEADER + log(5, 8));
  });

  test("an upload holds at most the limit, and what's left goes in the next ones", () => {
    const text = log(0, 2_000);
    const max = 20_000;
    const { bodies } = drain(text, null, max);
    assert.ok(bodies.length > 1);
    for (const body of bodies) assert.ok(bytes(body) <= max, `${bytes(body)} > ${max}`);
    assert.equal(withoutHeaders(bodies), text);
    const first = nextLogUpload(text, null, HEADER, max);
    assert.equal(first?.more, true);
  });

  test("the default limit is 512 KB", () => {
    assert.equal(LOG_UPLOAD_MAX_BYTES, 512 * 1024);
    const text = log(0, 20_000);
    assert.ok(bytes(text) > LOG_UPLOAD_MAX_BYTES);
    const { bodies } = drain(text, null);
    for (const body of bodies) assert.ok(bytes(body) <= LOG_UPLOAD_MAX_BYTES);
    assert.equal(withoutHeaders(bodies), text);
  });

  test("a stack's lines stay with their entry, never split across uploads", () => {
    const stack = Array.from({ length: 40 }, (_, i) => `at frame${i} (index.bundle:${i}:1)`).join(
      "\n",
    );
    const crash = formatLogEntry({
      at: at + 100,
      level: "fatal",
      tag: "uncaught",
      message: `TypeError: boom\n${stack}`,
    });
    const text = log(0, 3) + crash + log(3, 6);
    const split = drain(text, null, bytes(HEADER) + bytes(crash) + 10);
    assert.equal(withoutHeaders(split.bodies), text);
    for (const body of split.bodies) {
      const entries = body.slice(HEADER.length);
      assert.ok(!entries.startsWith(" "), "no upload starts inside a stack");
    }
  });

  test("a trim between two uploads neither repeats nor skips an entry", () => {
    const limits = { maxBytes: bytes(log(0, 100)), keepBytes: bytes(log(0, 75)) };
    const first = nextLogUpload(log(0, 80), null, HEADER);
    assert.ok(first !== null);
    // 60 more entries arrive and the log is trimmed from its start.
    const { kept, droppedBytes } = trimLog(log(0, 140), limits);
    assert.ok(droppedBytes > 0);
    // The trim took entries the first upload sent, and none it didn't.
    assert.ok(!kept.startsWith(entry(0)) && kept.includes(entry(79)));
    const next = nextLogUpload(kept, first.cursor, HEADER);
    assert.ok(next !== null);
    assert.equal(next.body, HEADER + log(80, 140));
  });

  test("after a trim past the last entry sent, everything left is new", () => {
    const first = nextLogUpload(log(0, 10), null, HEADER);
    assert.ok(first !== null);
    const text = log(50, 60);
    const next = nextLogUpload(text, first.cursor, HEADER);
    assert.equal(next?.body, HEADER + text);
  });

  test("an entry repeated word for word is told apart by where it was", () => {
    const same = entry(1, "same");
    const text = same + same + same;
    const first = nextLogUpload(text.slice(0, same.length * 2), null, HEADER);
    assert.ok(first !== null);
    const next = nextLogUpload(text, first.cursor, HEADER);
    assert.equal(next?.body, HEADER + same);
  });

  test("an unfinished last line waits for the next upload", () => {
    const text = log(0, 3);
    const partial = "2026-12-06T09:30:00.009Z I app: half";
    const first = nextLogUpload(text + partial, null, HEADER);
    assert.equal(first?.body, HEADER + text);
    assert.ok(first !== null);
    const next = nextLogUpload(`${text + partial} written\n`, first.cursor, HEADER);
    assert.equal(next?.body, `${HEADER + partial} written\n`);
  });

  test("an entry larger than an upload goes cut to fit, and the next starts after it", () => {
    const huge = entry(1, "x".repeat(5_000));
    const text = entry(0) + huge + entry(2);
    const max = bytes(HEADER) + 1_000;
    const { bodies } = drain(text, null, max);
    for (const body of bodies) assert.ok(bytes(body) <= max);
    const sent = withoutHeaders(bodies);
    assert.ok(sent.startsWith(entry(0)));
    assert.ok(sent.endsWith(entry(2)));
  });

  test("says whether what it sends holds a crash", () => {
    const crash = formatLogEntry({ at, level: "fatal", tag: "uncaught", message: "boom" });
    assert.equal(nextLogUpload(log(0, 3), null, HEADER)?.fatal, false);
    assert.equal(nextLogUpload(log(0, 3) + crash, null, HEADER)?.fatal, true);
  });
});

describe("the upload cursor as stored", () => {
  test("round-trips, and anything else reads as none", () => {
    const upload = nextLogUpload(log(0, 3), null, HEADER);
    assert.ok(upload !== null);
    const stored = storedLogUploadCursor(upload.cursor);
    assert.deepEqual(readLogUploadCursor(stored), upload.cursor);
    assert.equal(readLogUploadCursor(null), null);
    assert.equal(readLogUploadCursor("{"), null);
    assert.equal(readLogUploadCursor('{"last":3}'), null);
  });
});

describe("Send logs to Leo", () => {
  test("is on by default in ti builds, off in main and local ones", () => {
    assert.equal(readSendLogs(null, "ti"), true);
    assert.equal(readSendLogs(null, "main"), false);
    assert.equal(readSendLogs(null, null), false);
  });

  test("a choice made stays, whatever the channel", () => {
    assert.equal(readSendLogs(storedSendLogs(false), "ti"), false);
    assert.equal(readSendLogs(storedSendLogs(true), "main"), true);
    assert.equal(readSendLogs(storedSendLogs(true), null), true);
  });
});
