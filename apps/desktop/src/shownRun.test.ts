import assert from "node:assert/strict";
import { test } from "node:test";

import { shownOnDesktop } from "../scripts/shownRun.ts";

test("a Playwright run on Windows would open Electron's windows on the PC's desktop", () => {
  assert.match(shownOnDesktop({}, "win32") ?? "", /windows on this PC's desktop/);
  // The gate's Windows leg sets CI too; only CI's own runner may show them.
  assert.match(shownOnDesktop({ CI: "true" }, "win32") ?? "", /windows/);
  assert.equal(shownOnDesktop({ GITHUB_ACTIONS: "true", CI: "true" }, "win32"), null);
});

test("under WSL, WSLg's display and sound server reach the owner's screen and speakers", () => {
  const wsl = { WSL_DISTRO_NAME: "Ubuntu" };
  assert.match(shownOnDesktop({ ...wsl, DISPLAY: ":0" }, "linux") ?? "", /WSLg/);
  assert.match(shownOnDesktop({ ...wsl, WAYLAND_DISPLAY: "wayland-0" }, "linux") ?? "", /WSLg/);
  assert.match(
    shownOnDesktop(
      { ...wsl, DISPLAY: ":99", PULSE_SERVER: "unix:/mnt/wslg/PulseServer" },
      "linux",
    ) ?? "",
    /speakers/,
  );
  // As the gate runs it: xvfb-run's display and no sound server.
  assert.equal(
    shownOnDesktop({ ...wsl, DISPLAY: ":99", PULSE_SERVER: "unix:/nonexistent/pulse" }, "linux"),
    null,
  );
});

test("a Linux runner under xvfb-run shows nothing", () => {
  assert.equal(shownOnDesktop({ DISPLAY: ":99", CI: "true" }, "linux"), null);
});

test("the owner can ask to see the windows", () => {
  assert.equal(shownOnDesktop({ WAVE_SHOW_WINDOWS: "1" }, "win32"), null);
  assert.equal(
    shownOnDesktop({ WAVE_SHOW_WINDOWS: "1", WSL_DISTRO_NAME: "U", DISPLAY: ":0" }, "linux"),
    null,
  );
});
