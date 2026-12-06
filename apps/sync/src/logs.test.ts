import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, test } from "node:test";
import { gzipSync } from "node:zlib";
import { SYNC_LIMITS } from "./limits.ts";
import { type Harness, fakeLogBucket, harness, requestAccountDeletion } from "./testing.ts";

const GZIP = { "content-type": "application/gzip" };

const upload = (
  service: Harness,
  session: string | undefined,
  body: Uint8Array,
): Promise<Response> =>
  service.request("POST", "/v1/logs", {
    ...(session === undefined ? {} : { session }),
    body,
    headers: GZIP,
  });

const accountId = async (service: Harness, email = "ana@example.com"): Promise<string> =>
  String(
    (await service.db.execute({ sql: "SELECT id FROM accounts WHERE email = ?", args: [email] }))
      .rows[0]?.id,
  );

const bruno = { sub: "google-sub-bruno", email: "bruno@example.com", name: "Bruno" };

describe("POST /v1/logs", () => {
  test("keeps the exact bytes it was sent under the account's prefix", async () => {
    const service = await harness();
    const session = await service.signIn();
    const body = gzipSync("Wave 0.9.0-ti (build 1)\n\n2026-10-14T12:00:00.000Z I app: started\n");
    const response = await upload(service, session, body);
    assert.equal(response.status, 204);
    const [key, stored] = [...service.logBucket.objects][0] ?? [];
    assert.match(
      key ?? "",
      new RegExp(
        `^logs/${await accountId(service)}/2026-10-14/12-00-00\\.000-[0-9a-f]{8}\\.log\\.gz$`,
      ),
    );
    assert.deepEqual(stored?.bytes, new Uint8Array(body));
    assert.equal(stored?.contentType, "application/gzip");
  });

  test("two uploads in the same millisecond keep both", async () => {
    const service = await harness();
    const session = await service.signIn();
    await upload(service, session, gzipSync("one"));
    await upload(service, session, gzipSync("two"));
    assert.equal(service.logBucket.objects.size, 2);
  });

  test("without a session answers 401 and keeps nothing", async () => {
    const service = await harness();
    assert.equal((await upload(service, undefined, gzipSync("x"))).status, 401);
    assert.equal((await upload(service, "not-a-session", gzipSync("x"))).status, 401);
    assert.equal(service.logBucket.objects.size, 0);
  });

  test("a body past 512 KB answers 413 and keeps nothing", async () => {
    const service = await harness();
    const session = await service.signIn();
    assert.equal(SYNC_LIMITS.maxLogBytesPerRequest, 512 * 1024);
    const within = await upload(service, session, randomBytes(512 * 1024));
    assert.equal(within.status, 204);
    const over = await upload(service, session, randomBytes(512 * 1024 + 1));
    assert.equal(over.status, 413);
    assert.deepEqual(await over.json(), { error: "limit", limit: "maxLogBytesPerRequest" });
    assert.equal(service.logBucket.objects.size, 1);
  });

  test("a body declared past 512 KB is refused before it's read", async () => {
    const service = await harness();
    const session = await service.signIn();
    let read = false;
    // A stream that's read only when asked, so the test sees whether the route asked.
    const body = new ReadableStream<Uint8Array>(
      {
        pull: (controller) => {
          read = true;
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const response = await service.request("POST", "/v1/logs", {
      session,
      body: body as unknown as Uint8Array,
      headers: { ...GZIP, "content-length": String(600 * 1024) },
    });
    assert.equal(response.status, 413);
    assert.equal(read, false);
  });

  test("the sixth MB in a UTC day answers 429 until the next day", async () => {
    const service = await harness();
    const session = await service.signIn();
    const chunk = randomBytes(512 * 1024);
    // Ten uploads of 512 KB are the day's 5 MB.
    for (let i = 0; i < 10; i++) {
      service.now += 60_000;
      assert.equal((await upload(service, session, chunk)).status, 204, `upload ${i}`);
    }
    service.now += 60_000;
    const refused = await upload(service, session, randomBytes(1));
    assert.equal(refused.status, 429);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxLogBytesPerDay" });
    assert.ok(Number(refused.headers.get("retry-after")) > 0);
    assert.equal(service.logBucket.objects.size, 10);
    // Another account has its own day.
    const other = await service.signIn(bruno);
    assert.equal((await upload(service, other, randomBytes(10))).status, 204);
    // The next UTC day starts afresh.
    service.now = Date.UTC(2026, 9, 15, 0, 0, 1);
    assert.equal((await upload(service, session, chunk)).status, 204);
  });

  test("counts the day without listing the bucket", async () => {
    const service = await harness();
    const session = await service.signIn();
    for (let i = 0; i < 3; i++) await upload(service, session, gzipSync(`entry ${i}`));
    assert.equal(service.logBucket.lists(), 0);
  });

  test("a body that isn't gzip, or is empty, answers 400", async () => {
    const service = await harness();
    const session = await service.signIn();
    const text = await service.request("POST", "/v1/logs", {
      session,
      body: "plain text",
      headers: { "content-type": "text/plain" },
    });
    assert.equal(text.status, 400);
    assert.equal((await upload(service, session, new Uint8Array(0))).status, 400);
    assert.equal(service.logBucket.objects.size, 0);
  });

  test("a Worker without the bucket answers 503", async () => {
    const service = await harness({ logBucket: null });
    const session = await service.signIn();
    assert.equal((await upload(service, session, gzipSync("x"))).status, 503);
  });
});

describe("deleting the account", () => {
  test("removes its log objects, every page of them, and leaves other accounts'", async () => {
    const logBucket = fakeLogBucket(2);
    const service = await harness({ logBucket });
    const ana = await service.signIn();
    const other = await service.signIn(bruno);
    for (let i = 0; i < 5; i++) {
      service.now += 1;
      assert.equal((await upload(service, ana, gzipSync(`ana ${i}`))).status, 204);
    }
    await upload(service, other, gzipSync("bruno"));
    const brunoId = await accountId(service, bruno.email);
    assert.equal((await requestAccountDeletion(service, ana)).status, 204);
    assert.deepEqual(
      [...logBucket.objects.keys()].map((key) => key.split("/")[1]),
      [brunoId],
    );
  });
});
