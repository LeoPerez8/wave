import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  readSearchOnline,
  readYtMobileData,
  writeSearchOnline,
  writeYtMobileData,
  ytOnlineAllowed,
  ytOnlineBlock,
} from "./index.ts";

describe("Use mobile data for YT Music", () => {
  test("is on by default", () => {
    assert.equal(readYtMobileData(null), true);
  });

  test("keeps what was chosen", () => {
    assert.equal(readYtMobileData(writeYtMobileData(true)), true);
    assert.equal(readYtMobileData(writeYtMobileData(false)), false);
  });

  test("on keeps nothing on the phone", () => {
    assert.equal(writeYtMobileData(true), null);
  });

  test("Search online's Always becomes on, Always on Wi-Fi off", () => {
    assert.equal(readYtMobileData(writeSearchOnline("always")), true);
    assert.equal(readYtMobileData(writeSearchOnline("wifi")), false);
  });

  test("an Only on demand kept by name becomes off", () => {
    assert.equal(readYtMobileData("onDemand"), false);
  });

  test("off reads as Only on demand where Search online is still read", () => {
    assert.equal(readSearchOnline(writeYtMobileData(false)), "onDemand");
  });
});

describe("when YT Music goes online on its own", () => {
  test("on Wi-Fi, whatever the switch says", () => {
    assert.equal(ytOnlineAllowed(false, { onMobileData: false }), true);
    assert.equal(ytOnlineAllowed(true, { onMobileData: false }), true);
  });

  test("on mobile data only with the switch on", () => {
    assert.equal(ytOnlineAllowed(true, { onMobileData: true }), true);
    assert.equal(ytOnlineAllowed(false, { onMobileData: true }), false);
  });
});

describe("why Search shows nothing online", () => {
  test("nothing to say when it may go online", () => {
    const network = { online: true, onMobileData: true };
    assert.equal(ytOnlineBlock(true, network), null);
    assert.equal(ytOnlineBlock(false, { ...network, onMobileData: false }), null);
  });

  test("offline, whatever the switch", () => {
    for (const mobileData of [true, false])
      assert.equal(ytOnlineBlock(mobileData, { online: false, onMobileData: true }), "offline");
  });

  test("on mobile data with the switch off", () => {
    assert.equal(ytOnlineBlock(false, { online: true, onMobileData: true }), "mobileData");
  });
});
