import assert from "node:assert/strict";
import { it } from "node:test";
import { parseGfxinfo } from "./device.ts";
import { frameDiagnostics } from "./frameDiagnostics.ts";

const header =
  "Flags,FrameTimelineVsyncId,IntendedVsync,DrawStart,SyncQueued,SwapBuffers,FrameCompleted,DisplayPresentTime,FrameDeadline,";
const block = (
  rows: string[],
  title = "dev.leoperez.wave/dev.leoperez.wave.MainActivity",
  columns = header,
) =>
  ["Window: " + title, "---PROFILEDATA---", columns, ...rows, "---PROFILEDATA---", ""].join("\n");

it("keeps the stale slot among 29 rows without counting it as a completion", () => {
  const dump = block(
    Array.from({ length: 29 }, (_, i) => `1,${100 + i},10,11,12,15,${i === 28 ? 14 : 16},0,20,`),
  );
  assert.equal(parseGfxinfo(dump).frames.length, 28);
  const result = frameDiagnostics(dump);
  assert.equal(result.blocks[0]?.ordinal, 1);
  assert.equal(result.blocks[0]?.rows.length, 29);
  assert.deepEqual(result.blocks[0]?.rows[28], {
    ordinal: 29,
    flags: "1",
    token: "128",
    intendedNs: "10",
    drawNs: "11",
    queuedNs: "12",
    swapNs: "15",
    completedNs: "14",
    displayNs: "0",
    deadlineNs: "20",
    reasons: ["stale-completion", "zero-display"],
  });
});

it("distinguishes missing, malformed and ambiguous evidence across windows without leaking text", () => {
  const dump =
    block([
      "0,7,10,11,12,15,0,0,20,",
      "0,Private Track,10,11,12,15,,0,20,",
      "0,9007199254740993,10,11,12,9007199254740993,9007199254740992,9007199254740995,20,",
    ]) +
    block(["0,7,10,11,12,15,16,17,20,"], "Private Track") +
    block(
      ["8,10,Private Track"],
      "private.name/PrivateTrack",
      "FrameTimelineVsyncId,IntendedVsync,Private Track",
    );
  const result = frameDiagnostics(dump);
  assert.doesNotMatch(JSON.stringify(result), /private/i);
  const [first, second, third] = result.blocks;
  assert.ok(first?.window);
  assert.equal(second?.window, null);
  assert.ok(second?.rows[0]?.reasons.includes("unknown-window"));
  assert.ok(first.rows[0]?.reasons.includes("zero-completion"));
  assert.ok(first.rows[0]?.reasons.includes("repeated-token"));
  assert.ok(second?.rows[0]?.reasons.includes("repeated-token"));
  assert.ok(first.rows[1]?.reasons.includes("malformed-token"));
  assert.ok(first.rows[1]?.reasons.includes("missing-completion"));
  const unsafe = first.rows[2]!;
  assert.equal(unsafe.token, "9007199254740993");
  assert.equal(unsafe.swapNs, "9007199254740993");
  assert.equal(unsafe.displayNs, "9007199254740995");
  assert.ok(unsafe.reasons.includes("unsafe-token"));
  assert.ok(unsafe.reasons.includes("stale-completion"));
  assert.ok(third?.missingColumns.includes("FrameCompleted"));
  assert.equal(third?.rows[0]?.completedNs, null);
});

it("reports absent, incomplete and overflowing reads explicitly", () => {
  assert.equal(frameDiagnostics("Private Track").status, "missing");
  assert.equal(frameDiagnostics(block([])).status, "missing");
  assert.equal(
    frameDiagnostics(
      block(["0,1"])
        .trimEnd()
        .replace(/---PROFILEDATA---$/, ""),
    ).status,
    "incomplete",
  );
  const result = frameDiagnostics(
    block(Array(300).fill("0,1,10,11,12,15,16,17,20,")) + block([]).repeat(32),
  );
  assert.equal(result.status, "overflow");
  assert.equal(result.blocks.length, 16);
  assert.equal(result.blocks[0]?.rows.length, 256);
  assert.equal(result.blocks[0]?.omittedRows, 44);
  assert.equal(result.omittedBlocks, 17);
});

it("flags a retained token repeated past the row cutoff", () => {
  const rows = Array.from({ length: 256 }, (_, i) => `0,${i + 1},10,11,12,15,16,17,20,`);
  const result = frameDiagnostics(block([...rows, "0,001,10,11,12,15,16,17,20,"]));
  const first = result.blocks[0]!;
  assert.equal(first.rows.length, 256);
  assert.ok(first.rows[0]?.reasons.includes("repeated-token"));
  assert.deepEqual(first.rows[1]?.reasons, []);
});

it("flags a retained token repeated in an unknown window past the block cutoff", () => {
  const dump =
    block([
      "0,9007199254740993,10,11,12,15,16,17,20,",
      "0,9007199254740992,10,11,12,15,16,17,20,",
    ]) +
    block([]).repeat(15) +
    block(
      ["9007199254740993,10,16", "9007199254740992x,10,16"],
      "Private Track",
      "FrameTimelineVsyncId,IntendedVsync,FrameCompleted",
    );
  const result = frameDiagnostics(dump);
  assert.equal(result.blocks.length, 16);
  assert.ok(result.blocks[0]?.rows[0]?.reasons.includes("repeated-token"));
  assert.deepEqual(result.blocks[0]?.rows[1]?.reasons, ["unsafe-token"]);
  assert.doesNotMatch(JSON.stringify(result), /Private Track/);
});
