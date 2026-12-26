import assert from "node:assert/strict";
import { test } from "node:test";

import { statsDeviceLine, statsDevices, type DevicePlays } from "./index.ts";

const HOUR = 3_600_000;

const heard = (
  device: DevicePlays["device"],
  id: number,
  countedPlays: number,
  hours: number,
): DevicePlays => ({
  device,
  id,
  sortKey: "",
  countedPlays,
  listenedMs: hours * HOUR,
  latestPlayAt: id,
});

test("each device has its part of the time and its own top songs", () => {
  const devices = statsDevices([
    heard("desktop", 1, 2, 1),
    heard("phone", 1, 3, 3),
    heard("phone", 2, 9, 2),
    heard("phone", 3, 1, 1),
    heard("phone", 4, 4, 1),
    heard("auto", 3, 5, 2),
  ]);
  assert.deepEqual(
    devices.map(({ device, percent, songs }) => [device, percent, songs.map(({ id }) => id)]),
    [
      ["phone", 70, [2, 4, 1]],
      ["auto", 20, [3]],
      ["desktop", 10, [1]],
    ],
  );
});

test("a device with no counted play has no tab, and one device alone says nothing", () => {
  const phone = heard("phone", 1, 3, 3);
  assert.deepEqual(statsDevices([phone, heard("auto", 1, 0, 0)]), []);
  assert.deepEqual(statsDevices([phone]), []);
  assert.deepEqual(statsDevices([]), []);
});

test("a device heard for a moment isn't 0%, nor the other the whole", () => {
  assert.deepEqual(
    statsDevices([heard("phone", 1, 900, 900), heard("auto", 1, 1, 0.05)]).map(
      ({ percent }) => percent,
    ),
    [99, 1],
  );
});

test("a line tells long times in whole hours, in the listener's language", () => {
  const line = (hours: number, language: "en" | "pt-BR") =>
    statsDeviceLine({ percent: 71, listenedMs: hours * HOUR }, language);
  assert.equal(line(325.3, "en").text, "71% of the time, 325 h");
  assert.equal(line(325.3, "pt-BR").text, "71% do tempo, 325 h");
  assert.equal(line(1234.2, "pt-BR").text, "71% do tempo, 1.234 h");
  assert.equal(line(2.5, "en").text, "71% of the time, 2 h 30 min");
  assert.equal(line(325, "en").spoken, "71% of the time, 325 hours");
});
