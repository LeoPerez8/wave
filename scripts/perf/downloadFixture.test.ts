import { test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { once } from "node:events";
import { downloadOrigin } from "./downloadFixture.ts";
import { isolatedArm } from "./isolation.ts";

test("local transfer reports its length and serves inclusive resumed ranges only", async () => {
  const body = Buffer.from("0123456789");
  const server = downloadOrigin(body);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const get = async (start: number, end: number) => {
      const socket = connect(address.port, "127.0.0.1");
      const range = Buffer.alloc(16);
      range.writeBigInt64BE(BigInt(start));
      range.writeBigInt64BE(BigInt(end), 8);
      socket.write(range.subarray(0, 3));
      socket.write(range.subarray(3));
      const received: Buffer[] = [];
      for await (const chunk of socket) received.push(chunk);
      return Buffer.concat(received);
    };
    assert.equal((await get(-1, -1)).readBigInt64BE(), 10n);
    assert.equal((await get(3, 6)).toString(), "3456");
    assert.equal((await get(9, 9)).toString(), "9");
    assert.equal((await get(0, 10)).length, 0);
  } finally {
    server.close();
  }
});

test("only explicit download builds replace the remote source and enqueue synthetic audio", () => {
  const arm = isolatedArm("combined", "download");
  assert.equal(arm.sources.length, 3);
  assert.equal(arm.sources.filter((s) => s.path.endsWith(".kt")).length, 1);
  for (const mode of ["timing", "stall", "bytes"])
    assert.deepEqual(isolatedArm("combined", mode).sources, []);
});
