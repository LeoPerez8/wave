/**
 * Party Requests (#48) on the owner's phone: the playing song's menu entry, the Now Playing slot,
 * the start card on a Wi-Fi and off one, the QR code on the cover, the pill with requests
 * waiting, the Queue's Requests section with approved songs showing their guest, End's
 * confirmation and its summary (canvas scenarios). The canvas has no local server and no guests:
 * the scenario fills the party's store with requests for Library songs, one as a YT Music stream.
 */
import type { SongRow } from "@wave/client";
import type { PartyNetwork } from "@wave/core";

import { readLibrary as read } from "./libraryRead";
import type { CanvasScenario } from "./scenarios";
import { nowPlaying, nowPlayingMenu, press, releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

const waitFor = <T>(found: () => T | null | undefined): Promise<T> =>
  waitForControl(found, "Party scenario");

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const ROUTE = "/";

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

/**
 * Now Playing's first-open hint shows now and goes at once: its toast would cover the party's
 * pill. The hint's setting was read at boot, so the scenario spends it the way Now Playing does.
 */
const hintSeen = async (): Promise<void> => {
  const { showNowPlayingEditHint } = await import("@/settings/nowPlayingEditHint");
  const { currentToast, removeToast } = await import("@/overlay/toast");
  showNowPlayingEditHint(true);
  const toast = currentToast.get();
  if (toast !== null) removeToast(toast.id);
};

const setNetwork = async (network: PartyNetwork): Promise<void> => {
  const { partyNetwork } = await import("@/party/partyServer");
  partyNetwork.set(network);
};

/** Library songs with covers, away from the queue's start, for the guests to request. */
const requestable = async (count: number): Promise<SongRow[]> => {
  const songs = await read((store) => store.listSongs);
  const { queueState } = await import("@/playback/Queue");
  const queued = new Set(queueState.get().entries.map((entry) => entry.trackId));
  return songs
    .filter((song) => song.path !== null && song.artworkPath !== null)
    .filter((song) => !queued.has(`library:${song.id}`) && !queued.has(String(song.id)))
    .sort((a, b) => b.title.length - a.title.length)
    .slice(5, 5 + count);
};

/** A party started on Wi-Fi "Casa"; [waiting] requests in, [approved] Up Next songs from guests. */
const seedParty = async ({
  waiting,
  approved,
  qrShown,
}: {
  waiting: number;
  approved: number;
  qrShown: boolean;
}): Promise<void> => {
  await setNetwork({ kind: "wifi", name: "Casa", address: "192.168.0.12" });
  const { startParty, partyState, receivePartyRequest } = await import("@/party/party");
  const { queuePartySong } = await import("@/playback/actions");
  startParty(
    { kind: "wifi", name: "Casa", address: "192.168.0.12" },
    "m5WQ8sbK3dTq0LxZ7fPa2w",
    8417,
  );
  const guests = [
    { guestId: "marina", guest: "Marina", more: 0 },
    { guestId: "caio", guest: "Caio", more: 2 },
    { guestId: "g3", guest: (await strings()).party.guest(3), more: 0 },
  ];
  const songs = await requestable(waiting);
  songs.forEach((song, index) => {
    const who = guests[index % guests.length]!;
    receivePartyRequest({
      id: `request-${song.id}`,
      trackId: String(song.id),
      at: Date.now(),
      token: String(song.id),
      plusOnes: Array.from({ length: who.more }, (_, i) => String(i)),
      title: song.title,
      credit: song.artist,
      // The third arrives from YT Music's results, as when YT Music is on.
      source: index === 2 ? "ytMusic" : "library",
      artwork: song.artworkPath,
      ...who,
      queue: (at) => queuePartySong(String(song.id), at),
    });
  });
  const { queueState } = await import("@/playback/Queue");
  const { upNext } = await import("@wave/core");
  const keys = upNext(queueState.get())
    .slice(0, approved)
    .map((entry) => entry.key);
  const people = [
    { guestId: "ana", guest: "Ana" },
    { guestId: "bia", guest: "Bia" },
    { guestId: "ana", guest: "Ana" },
  ];
  partyState.update((party) =>
    party === null
      ? party
      : {
          ...party,
          qrShown,
          requested: party.requested + approved + 11,
          played: 9,
          approved: new Map(keys.map((key, index) => [key, people[index % people.length]!])),
        },
  );
};

const openStart = async (network: PartyNetwork): Promise<void> => {
  await setNetwork(network);
  await releaseNoticeSaid();
  await nowPlaying();
  await pause(600);
  const { openPartyStart } = await import("@/party/PartyStartCard");
  openPartyStart();
};

/** Puts Party Requests in Now Playing's middle footer slot, in place of Download. */
const partySlot = async (): Promise<void> => {
  const { editSavedNowPlayingButtons } = await import("@/settings/nowPlayingButtons");
  editSavedNowPlayingButtons({ slot: 2, action: "partyRequests" });
};

const withParty =
  (seed: Parameters<typeof seedParty>[0], then?: () => Promise<void>) =>
  async (): Promise<void> => {
    await releaseNoticeSaid();
    await seedParty(seed);
    await nowPlaying();
    await then?.();
  };

const queue = async (): Promise<void> => {
  await pause(600);
  await press((await strings()).playbackText.queue);
  await pause(2500);
};

const endConfirm = async (): Promise<void> => {
  await pause(600);
  const { confirmEndParty } = await import("@/party/PartyQr");
  void confirmEndParty();
};

const ended = async (): Promise<void> => {
  await endConfirm();
  const { end } = (await strings()).party;
  const button = await waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
        (node) =>
          node.textContent?.trim() === end && node.closest("[aria-modal], [role=dialog]") !== null,
      ) ??
      [...document.querySelectorAll<HTMLElement>('[role="button"]')]
        .filter((node) => node.textContent?.trim() === end)
        .at(-1),
  );
  button.click();
  await pause(400);
};

const pt = (name: string, shows: string, open: () => Promise<void>): CanvasScenario => ({
  name,
  route: ROUTE,
  shows,
  target: "playing-song",
  open: async () => {
    await hintSeen();
    await open();
  },
});

export const PARTY_SCENARIOS: readonly CanvasScenario[] = [
  pt(
    "party-menu",
    "The playing song's menu expanded: Party Requests right after Share, with its subtitle.",
    async () => {
      await nowPlayingMenu();
      const handle = await waitFor(() =>
        document.querySelector<HTMLElement>('[data-testid="menu-expansion"]'),
      );
      handle.click();
    },
  ),
  pt("party-slot", "Now Playing with Party Requests in the middle footer slot.", async () => {
    await partySlot();
    await releaseNoticeSaid();
    await nowPlaying();
  }),
  pt(
    "party-start",
    "Party Requests' start card on Wi-Fi Casa: who can request, privacy, Approve Each Request and Requests per Guest.",
    () => openStart({ kind: "wifi", name: "Casa", address: "192.168.0.12" }),
  ),
  pt("party-start-hotspot", "The start card with the phone's own hotspot on.", () =>
    openStart({ kind: "hotspot", address: "192.168.43.1" }),
  ),
  pt("party-start-no-wifi", "The start card off a Wi-Fi: Start off and the card says why.", () =>
    openStart({ kind: "none" }),
  ),
  pt(
    "party-qr",
    "A party just started: the QR code in the cover's place, the link field with its copy icon under it, then End, Show Cover and Share; the pill above.",
    withParty({ waiting: 0, approved: 0, qrShown: true }),
  ),
  pt(
    "party-pill",
    "The cover back while the party runs: the pill says 3 requests are waiting, in the accent.",
    withParty({ waiting: 3, approved: 2, qrShown: false }),
  ),
  pt(
    "party-queue",
    "The Queue during a party: Requests · 3 waiting over Up Next with a check and two swipe directions, one from YT Music, one asked by Caio +2; approved songs show their guest.",
    withParty({ waiting: 3, approved: 3, qrShown: false }, queue),
  ),
  pt(
    "party-end",
    "End the party?: waiting requests dropped, approved songs stay in Up Next.",
    withParty({ waiting: 2, approved: 3, qrShown: true }, endConfirm),
  ),
  pt(
    "party-ended",
    "After End: the toast sums up the night, and the cover is back.",
    withParty({ waiting: 2, approved: 3, qrShown: true }, ended),
  ),
];
