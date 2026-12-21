import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  catalogueIds,
  guestId,
  lanOnlyCommand,
  parsePartyAddress,
  parseWifiNetwork,
  partyFetchCommand,
  partyRequest,
  pillLabel,
  requestBody,
} from "./party.ts";
import { ALL_SCENARIOS, findScenario, type ScenarioConfig } from "./scenarios.ts";

const ADDRESS = { host: "192.168.232.2", port: 41_877, code: "m5WQ8sbK3dTq0LxZ7fPa2w" };
const config: ScenarioConfig = { tabs: ["Home", "Library"], artist: null, playlist: null };

describe("a party with requests waiting, for timing Now Playing and the Queue (#2447)", () => {
  it("reads the party's address from the QR card's label", () => {
    const xml =
      '<node text="" content-desc="QR code for http://192.168.232.2:41877/f/m5WQ8sbK3dTq0LxZ7fPa2w" bounds="[0,0][10,10]" />';
    assert.deepEqual(parsePartyAddress(xml), ADDRESS);
    assert.equal(parsePartyAddress('<node content-desc="Now playing: Song" />'), null);
  });

  it("keeps Wi-Fi to its own network, once", () => {
    assert.equal(
      parseWifiNetwork("3: wlan0    inet 192.168.232.2/21 brd 192.168.239.255 scope global wlan0"),
      "192.168.232.0/21",
    );
    assert.equal(parseWifiNetwork("10.0.2.16/24"), null);
    assert.equal(parseWifiNetwork(""), null);
    const command = lanOnlyCommand("192.168.232.0/21");
    assert.match(command, /iptables -C OUTPUT -o wlan0 ! -d 192\.168\.232\.0\/21 -j REJECT/);
    assert.match(command, /\|\| iptables -I OUTPUT -o wlan0 ! -d 192\.168\.232\.0\/21 -j REJECT/);
    assert.match(command, /ip6tables -C OUTPUT -o wlan0 -j REJECT 2>\/dev\/null \|\| ip6tables -I/);
  });

  it("asks as a guest's browser does: its Host, a 32-digit id, a JSON body with its length", () => {
    assert.equal(
      partyRequest(ADDRESS, "GET", "/catalogue"),
      "GET /f/m5WQ8sbK3dTq0LxZ7fPa2w/catalogue HTTP/1.1\r\nHost: 192.168.232.2:41877\r\n\r\n",
    );
    const body = requestBody("song-7", 2);
    assert.deepEqual(JSON.parse(body), {
      id: "song-7",
      guest: "00000000000000000000000000000003",
      name: "Guest 3",
    });
    assert.match(guestId(9), /^[a-f0-9]{32}$/);
    assert.notEqual(guestId(0), guestId(1));
    assert.equal(
      partyRequest(ADDRESS, "POST", "/request", body),
      `POST /f/m5WQ8sbK3dTq0LxZ7fPa2w/request HTTP/1.1\r\nHost: 192.168.232.2:41877\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`,
    );
    assert.match(
      partyFetchCommand(ADDRESS, true),
      /^nc 192\.168\.232\.2 41877 > .* \| gzip -dc; rm -f/,
    );
    assert.doesNotMatch(partyFetchCommand(ADDRESS, false), /gzip/);
  });

  it("requests the catalogue's first songs, and says so when it has too few", () => {
    const json = JSON.stringify([{ id: "a" }, { id: "b" }, { id: "c" }]);
    assert.deepEqual(catalogueIds(json, 2), ["a", "b"]);
    assert.throws(() => catalogueIds(json, 4), /has 3 songs; 4 are needed/);
  });

  it("waits for the pill to count the requests, in Core's words", () => {
    assert.equal(pillLabel(10), "Party · 10 requests");
    assert.equal(pillLabel(1), "Party · 1 request");
  });

  it("times Now Playing and the Queue after the party's setup, by name only", () => {
    for (const name of ["now-playing-party", "queue-party", "scroll-queue-party"]) {
      const scenario = findScenario(name);
      assert.ok(scenario, name);
      assert.equal(ALL_SCENARIOS.includes(name), false);
      const setup = typeof scenario.setup === "function" ? scenario.setup(config) : scenario.setup;
      assert.deepEqual(setup?.[0], { kind: "party", requests: 10 });
    }
    const plain = (name: string) =>
      findScenario(name)
        ?.steps(config)
        .map((step) => step.action);
    assert.deepEqual(plain("now-playing-party"), plain("now-playing"));
    assert.deepEqual(plain("queue-party"), plain("queue"));
    assert.deepEqual(plain("scroll-queue-party"), plain("scroll-queue"));
  });
});
