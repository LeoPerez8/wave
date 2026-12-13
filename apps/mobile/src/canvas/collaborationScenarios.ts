/**
 * The Collaboration screen, the invite search, the Library's invites, an invite's preview, the
 * slimmer playlist menu, the cover's image card and Up Next's adders (canvas scenarios). The
 * canvas has no sync service to ask: the scenario makes the playlist with the most songs
 * collaborative in the canvas's own database, spreads its songs over four members, and fills
 * the invite stores the screens follow. Nothing here reaches the snapshot file.
 */
import type { PlaylistRow } from "@wave/client";
import type { CollaborationMember, InviteAccount } from "@wave/core";

import { Storage } from "./kvStore";
import { readLibrary as read } from "./libraryRead";
import type { CanvasScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const waitFor = <T>(found: () => T | null | undefined): Promise<T> =>
  waitForControl(found, "Collaboration scenario");

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const person = (accountId: string, name: string): InviteAccount => ({
  accountId,
  name,
  photoUrl: null,
});

const MEMBERS = [
  person("leo", "Leo Perez"),
  person("ana", "Ana Souza"),
  person("bia", "Bia Lima"),
  person("caio", "Caio Mendes"),
];
const OTHERS = [
  person("duda", "Duda Santana"),
  person("eva", "Eva Matos"),
  person("gabi", "Gabi Antunes"),
  person("rafa", "Rafa Andrade"),
];
/** The songs each member added, in tenths: Leo 4, Ana 3, Bia 2, Caio 1. */
const SHARE = ["leo", "leo", "leo", "leo", "ana", "ana", "ana", "bia", "bia", "caio"];

const members = (self: string): CollaborationMember[] =>
  MEMBERS.map((account, index) => ({
    ...account,
    joinedAt: index,
    owner: index === 0,
    self: account.accountId === self,
  }));

/**
 * The playlist [playlist] made collaborative in this page's database, owned by Leo; [self] is the
 * account signed in. Its songs go to the members by [SHARE]; two invites wait, one from Ana.
 */
const seedCollaboration = async (playlist: PlaylistRow, self = "leo"): Promise<string> => {
  // Loaded on use: the registry's test reads the scenarios without the canvas's database.
  const { canvasDatabase } = await import("./canvasDatabase");
  const { exec, row } = canvasDatabase();
  const syncId =
    (row("SELECT sync_id AS id FROM playlists WHERE id = ?", [playlist.id])?.id as
      string | null | undefined) ?? `canvas-${playlist.id}`;
  exec(`UPDATE playlists SET sync_id = '${syncId}' WHERE id = ${playlist.id};`);
  const json = JSON.stringify(members(self)).replaceAll("'", "''");
  exec(
    `INSERT OR REPLACE INTO collaborations (playlist_sync_id, owned, owner_account_id, members, unseen)
     VALUES ('${syncId}', ${self === "leo" ? 1 : 0}, 'leo', '${json}', 0);`,
  );
  const cases = SHARE.map((id, index) => `WHEN ${index} THEN '${id}'`).join(" ");
  exec(
    `UPDATE playlist_items SET added_by = CASE (id % ${SHARE.length}) ${cases} END
     WHERE playlist_id = ${playlist.id};`,
  );
  const { playlistsChanged } = await import("@/library/playlists");
  playlistsChanged([playlist.id]);
  const { inviteSearchFound, pendingInvites } = await import("@/collaboration/invites");
  pendingInvites.set(
    new Map([
      [
        syncId,
        [
          { ...OTHERS[0]!, invitedBy: "ana" },
          { ...OTHERS[1]!, invitedBy: "leo" },
        ],
      ],
    ]),
  );
  // The search's answer: the canvas has no service to ask, so the field narrows these down.
  inviteSearchFound.set({ query: "", accounts: [...MEMBERS, ...OTHERS] });
  return syncId;
};

/** An invite from Ana to the playlist with the most songs after [except]: its real songs. */
const seedReceivedInvite = async (except: number): Promise<string> => {
  const playlists = (await read((store) => store.listPlaylists))
    .filter((each) => each.id !== except && each.trackCount > 0)
    .sort((a, b) => b.trackCount - a.trackCount);
  const picked = playlists.find((each) => each.artworkPaths.length >= 4) ?? playlists[0];
  if (picked === undefined) return "";
  const detail = await read((store) => store.getPlaylist(picked.id));
  const sharing = ["ana", "bia", "gabi"];
  const entries = (detail?.items ?? []).map((entry, index) => ({
    ...entry,
    addedBy: sharing[index % sharing.length]!,
  }));
  const owner = [
    person("ana", "Ana Souza"),
    person("bia", "Bia Lima"),
    person("gabi", "Gabi Antunes"),
  ];
  const { receivedInvites } = await import("@/collaboration/invites");
  receivedInvites.set([
    {
      id: "canvas-invite",
      playlistName: picked.name,
      songCount: picked.trackCount,
      durationMs: picked.durationMs,
      artworkPaths: picked.artworkPaths,
      from: owner[0]!,
      members: owner.map((account, index) => ({
        ...account,
        joinedAt: index,
        owner: index === 0,
        self: false,
      })),
      entries,
    },
  ]);
  return "canvas-invite";
};

const openPlaylistPage = async (playlist: PlaylistRow): Promise<void> => {
  // The release dates' one-time notice would cover the page: it was said before.
  Storage.setItemSync("releaseDates.notice", "true");
  const { openPlaylist } = await import("@/library/routes");
  openPlaylist(playlist.id, playlist);
};

const openCollaborationScreen = async (
  playlist: PlaylistRow,
  options?: { readonly invite: true },
): Promise<void> => {
  await openPlaylistPage(playlist);
  const { openCollaboration } = await import("@/collaboration/routes");
  await pause(300);
  openCollaboration(playlist.id, options);
};

const labelled = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) => {
    const rect = node.getBoundingClientRect();
    return node.getAttribute("aria-label") === label && rect.width > 0 && rect.height > 0;
  });

/** Types [text] into the screen's field, as a finger would. */
const type = async (text: string): Promise<void> => {
  const input = await inviteField();
  input.focus();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  set?.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.blur();
};

/**
 * The release dates' one-time notice opens over any screen once a lookup starts in the canvas:
 * OK it, as the owner did long ago, so the screen under it shows.
 */
const dismissNotice = async (): Promise<void> => {
  const until = performance.now() + 6000;
  while (performance.now() < until) {
    const ok = [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
      (node) => node.textContent?.trim() === "OK" && node.getBoundingClientRect().width > 0,
    );
    if (ok !== undefined) {
      ok.click();
      await pause(400);
      return;
    }
    await pause(200);
  }
};

/** The invite search's field: the playlist page under it keeps a Find field of its own. */
const inviteField = async (): Promise<HTMLInputElement> => {
  const placeholder = (await strings()).collaboration.searchPlaceholder;
  return waitFor(() =>
    document.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`),
  );
};

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

const ROUTE = "/library/playlists";

export const COLLABORATION_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "collaboration-screen",
    shows:
      "The owner's Collaboration screen: four members with their minutes, Invite People, two invites waiting and End Collaboration.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      await openCollaborationScreen(playlist);
    },
  },
  {
    name: "collaboration-screen-member",
    shows:
      "Another member's Collaboration screen (Ana): no Remove, Cancel only on her own invite, and Leave Playlist.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist, "ana");
      await openCollaborationScreen(playlist);
    },
  },
  {
    name: "collaboration-member-card",
    shows: "The owner's long press on a member: the card with their name and Remove.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      await openCollaborationScreen(playlist);
      const { openMemberCard } = await import("@/collaboration/memberCard");
      const { runPressedAt } = await import("@/motion/pressedRect");
      const element = await waitFor(() =>
        [...document.querySelectorAll<HTMLElement>("[aria-label]")].find((node) =>
          node.getAttribute("aria-label")?.startsWith("Ana Souza,"),
        ),
      );
      await pause(300);
      const { x, y, width, height } = element.getBoundingClientRect();
      runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, () =>
        openMemberCard("Ana Souza", () => {}),
      );
    },
  },
  {
    name: "invite-search-empty",
    shows: "Invite People before a word: the focused field and the line saying what it finds.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      await openCollaborationScreen(playlist, { invite: true });
    },
  },
  {
    name: "invite-search-results",
    shows: 'Invite People for "an": one member, one already invited, and two to invite.',
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      await openCollaborationScreen(playlist, { invite: true });
      await pause(500);
      await type("an");
    },
  },
  {
    name: "playlists-invites",
    shows: "Library › Playlists with Ana's invite above the playlists: Decline and Accept.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedReceivedInvite(playlist.id);
    },
  },
  {
    name: "invite-preview",
    shows:
      "An invite's preview: the playlist's page to look at, who added each song, and the glass bar with Decline and Accept.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      const id = await seedReceivedInvite(playlist.id);
      const { openInvitePreview } = await import("@/collaboration/routes");
      openInvitePreview(id);
    },
  },
  {
    name: "playlist-members-line",
    shows:
      "A collaborative playlist's page: its members line under the name, which opens Collaboration.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      await openPlaylistPage(playlist);
    },
  },
  {
    name: "playlist-menu-slim",
    shows: "The owner's playlist menu: Collaboration after Share, and no image entries.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      await openPlaylistPage(playlist);
      const label = (await strings()).playlists.playlistActions;
      (await waitFor(() => labelled(label))).click();
    },
  },
  {
    name: "playlist-cover-image-card",
    shows:
      "A tap on the playlist's cover: Change Image (and Adjust and Remove with its own image).",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await openPlaylistPage(playlist);
      const label = (await strings()).playlists.playlistImage;
      (await waitFor(() => labelled(label))).click();
    },
  },
  {
    name: "up-next-adders",
    shows: "Up Next playing a collaborative playlist: each song ends with who added it.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      const detail = await read((store) => store.getPlaylist(playlist.id));
      if (detail === null) return;
      // The canvas's player holds its saved queue: the playlist's queue is set as a play sets it.
      const { queueState } = await import("@/playback/Queue");
      const entries = detail.items.flatMap((entry, index) =>
        entry.source === "library"
          ? [
              {
                key: `canvas-${index}`,
                trackId: String(entry.track.id),
                contextIndex: index,
                itemId: entry.itemId,
              },
            ]
          : [],
      );
      queueState.set({
        ...queueState.get(),
        context: { kind: "playlist", id: String(playlist.id) },
        entries,
        index: 0,
        nextKey: entries.length,
      });
      await pause(800);
      const { openNowPlaying } = await import("@/nowPlaying/sheet");
      openNowPlaying();
      const queue = (await strings()).playbackText.queue;
      (await waitFor(() => labelled(queue))).click();
      await pause(5000);
    },
  },
  {
    name: "now-playing-adder",
    shows: "MOCK: Now Playing on a collaborative playlist song, with who added it.",
    route: ROUTE,
    target: "playlist",
    open: async (playlist) => {
      await dismissNotice();
      await seedCollaboration(playlist);
      const detail = await read((store) => store.getPlaylist(playlist.id));
      if (detail === null) return;
      // The canvas's player holds its saved queue: the playlist's queue is set as a play sets it.
      const { queueState } = await import("@/playback/Queue");
      const entries = detail.items.flatMap((entry, index) =>
        entry.source === "library"
          ? [
              {
                key: `canvas-${index}`,
                trackId: String(entry.track.id),
                contextIndex: index,
                itemId: entry.itemId,
              },
            ]
          : [],
      );
      queueState.set({
        ...queueState.get(),
        context: { kind: "playlist", id: String(playlist.id) },
        entries,
        index: 0,
        nextKey: entries.length,
      });
      await pause(800);
      const { openNowPlaying } = await import("@/nowPlaying/sheet");
      openNowPlaying();
      await pause(3000);
    },
  },
];
