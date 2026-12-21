// A party with guests' requests waiting, for timing Now Playing and the Queue during one (#2447).
// The runner's `party` setup action: Wi-Fi on for the local network only, then, where the build
// has Party Requests, a party started from Now Playing's menu and [requests] guests each asking
// for a song over the party's own HTTP server, as a guest's browser would. The requests come from
// the emulator itself (toybox `nc` to the Wi-Fi address), which is inside the server's subnet.
import type { Target } from "./device.ts";

/** The playing song's card, from Now Playing's ⋮, and the start card's button. */
export const PARTY_TARGETS = {
  open: { descPrefix: "Now playing:" },
  menu: { desc: "More" },
  entry: { text: "Party Requests" },
  start: { text: "Start" },
  close: { desc: "Close Now Playing" },
} as const satisfies Record<string, Target>;

/** The party page's address as the QR card shows it: `http://<ip>:<port>/f/<code>`. */
export interface PartyAddress {
  readonly host: string;
  readonly port: number;
  readonly code: string;
}

/** The party's address from a UI dump of Now Playing with the QR card on it, or null. */
export const parsePartyAddress = (xml: string): PartyAddress | null => {
  const match = /http:\/\/(\d{1,3}(?:\.\d{1,3}){3}):(\d+)\/f\/([A-Za-z0-9_-]+)/.exec(xml);
  return match === null ? null : { host: match[1]!, port: Number(match[2]), code: match[3]! };
};

/** wlan0's IPv4 network from `ip -4 -o addr show wlan0` ("192.168.232.0/21"), or null. */
export const parseWifiNetwork = (text: string): string | null => {
  const match = /\binet (\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)/.exec(text);
  if (match === null) return null;
  const prefix = Number(match[5]);
  const address = match.slice(1, 5).reduce((value, octet) => (value << 8n) | BigInt(octet), 0n);
  const host = (1n << BigInt(32 - prefix)) - 1n;
  const network = address & ~host;
  const octets = [24n, 16n, 8n, 0n].map((shift) => (network >> shift) & 255n);
  return `${octets.join(".")}/${prefix}`;
};

/**
 * The shell command that leaves Wi-Fi on but lets nothing past [network] out of wlan0, so a
 * party can run while Wave looks nothing up (an A/B runs offline: perf.ts's ISOLATE). Added once.
 */
export const lanOnlyCommand = (network: string): string =>
  [
    `iptables -C OUTPUT -o wlan0 ! -d ${network} -j REJECT 2>/dev/null || iptables -I OUTPUT -o wlan0 ! -d ${network} -j REJECT`,
    "ip6tables -C OUTPUT -o wlan0 -j REJECT 2>/dev/null || ip6tables -I OUTPUT -o wlan0 -j REJECT",
  ].join("; ");

/** A guest's browser id, as the page makes one: 32 hex digits. */
export const guestId = (index: number): string => (index + 1).toString(16).padStart(32, "0");

/** An HTTP/1.1 request to the party's server, as the guest page sends it. */
export const partyRequest = (
  address: PartyAddress,
  method: "GET" | "POST",
  path: string,
  body?: string,
): string => {
  const head = [
    `${method} /f/${address.code}${path} HTTP/1.1`,
    `Host: ${address.host}:${address.port}`,
    ...(body === undefined
      ? []
      : ["Content-Type: application/json", `Content-Length: ${Buffer.byteLength(body)}`]),
  ];
  return `${head.join("\r\n")}\r\n\r\n${body ?? ""}`;
};

/** The device command that sends stdin to the party and prints the reply's body, un-gzipped. */
export const partyFetchCommand = (address: PartyAddress, gzip: boolean): string =>
  `nc ${address.host} ${address.port} > /data/local/tmp/wave-party.reply; ` +
  `sed '1,/^\\r$/d' /data/local/tmp/wave-party.reply${gzip ? " | gzip -dc" : ""}; rm -f /data/local/tmp/wave-party.reply`;

/** The first [count] song ids of the catalogue the party serves (`GET /f/<code>/catalogue`). */
export const catalogueIds = (json: string, count: number): string[] => {
  const songs = JSON.parse(json) as readonly { readonly id: string }[];
  if (songs.length < count)
    throw new Error(`The party's catalogue has ${songs.length} songs; ${count} are needed.`);
  return songs.slice(0, count).map((song) => song.id);
};

/** A guest's request for the song [id] (`POST /f/<code>/request`). */
export const requestBody = (id: string, index: number): string =>
  JSON.stringify({ id, guest: guestId(index), name: `Guest ${index + 1}` });

/** What the party's pill says with [waiting] requests (Core's `party.pill`, English). */
export const pillLabel = (waiting: number): string =>
  `Party · ${waiting === 0 ? "no requests" : waiting === 1 ? "1 request" : `${waiting} requests`}`;
