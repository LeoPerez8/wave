import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyStepLoad } from "./verifyLoad.ts";

const scan = JSON.stringify({ playing: true, scan: true, downloads: 0 });
const download = JSON.stringify({ playing: true, scan: false, downloads: 1 });
const quiet = JSON.stringify({ playing: false, scan: false, downloads: 0 });

test("load proof requires every observed input, complete flush and concurrent playback", () => {
  const base = { flushComplete: true, inputLoads: [scan] };
  assert.equal(verifyStepLoad(base, "playback-with-scan"), "matched");
  assert.equal(
    verifyStepLoad({ ...base, inputLoads: [scan, quiet] }, "playback-with-scan"),
    "different",
  );
  assert.equal(
    verifyStepLoad({ ...base, inputLoads: [download] }, "playback-with-download"),
    "matched",
  );
  assert.equal(verifyStepLoad({ ...base, inputLoads: [quiet] }, "quiet"), "matched");
  assert.equal(
    verifyStepLoad(
      { ...base, inputLoads: [JSON.stringify({ playing: false, scan: true, downloads: 0 })] },
      "playback-with-scan",
    ),
    "different",
  );
  assert.equal(verifyStepLoad({ ...base, flushComplete: false }, "playback-with-scan"), "missing");
  assert.equal(verifyStepLoad({ flushComplete: true }, "quiet"), "missing");
  assert.equal(
    verifyStepLoad({ ...base, interactionMarks: ['{"kind":"tab"}'] }, "playback-with-scan"),
    "missing",
  );
  assert.equal(
    verifyStepLoad(
      { ...base, interactionMarks: ['{"load":' + download + "}"] },
      "playback-with-scan",
    ),
    "different",
  );
  assert.equal(verifyStepLoad({ ...base, inputLoads: ["bad"] }, "playback-with-scan"), "missing");
  assert.equal(
    verifyStepLoad(
      { ...base, inputLoads: [JSON.stringify({ playing: null, scan: false, downloads: 0 })] },
      "quiet",
    ),
    "missing",
  );
});
