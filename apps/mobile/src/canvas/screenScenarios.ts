import {
  DEFAULT_THEME_CHOICE,
  JAM_OWNER,
  SETTINGS_PAGES,
  canvasDevice,
  chooseCustomInk,
  communityLookRow,
  lookSnapshot,
  lyricCardColours,
  sortLabelFor,
  upNext,
  writeGlassSettings,
  writeLookSnapshot,
  type BrowseSort,
  type GlassSettings,
  type LookRow,
  type PageGradientMode,
  type QueueContext,
} from "@wave/core";
import type { ArtistRow, PlaylistRow, SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { readLibrary } from "./libraryRead";
import { getCanvasParams } from "./params";
import type { RelatedFixture } from "./relatedFixture";
import type { CanvasScenario, UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const screen = (name: string, route: string, shows: string): UntargetedScenario => ({
  name,
  route,
  shows,
  target: null,
  // The release dates' notice would cover the screen as the Library's lookup starts.
  open: () => releaseNoticeSaid(),
});

const waitFor = <T>(read: () => T | null | undefined): Promise<T> =>
  waitForControl(read, "Canvas screen");

/** Library › Albums or Artists in [sort]'s order (#2659), with its Sort card open when [card]. */
function sortedList(
  list: "albums" | "artists",
  sort: BrowseSort,
  card: boolean,
): UntargetedScenario {
  const label = sortLabelFor("en")(sort);
  return {
    ...screen(
      `library-${list}-${card ? "sort-card" : "sorted"}`,
      `/library/${list}`,
      card
        ? `The Sort card of the Library's ${list}, on "${label}".`
        : `The Library's ${list} sorted by "${label}".`,
    ),
    open: async () => {
      await releaseNoticeSaid();
      const { setBrowseSort } = await import("@/library/browseSort");
      setBrowseSort(list, sort);
      // An empty Library shows its first run, which has no Sort button.
      if (!card || (await readLibrary((store) => store.listAlbums)).length === 0) return;
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { language, strings } = currentLocalisation();
      await press(strings.library.sortButton(sortLabelFor(language)(sort)));
    },
  };
}

/** Press a rendered slot (a button, or a toggle such as Lyrics) so its component-local state opens. */
export const press = async (label: string): Promise<void> => {
  const element = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="button"], [role="switch"]')].find((node) => {
      const rect = node.getBoundingClientRect();
      return (
        node.getAttribute("aria-label") === label &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top >= 0 &&
        rect.top < canvasDevice(getCanvasParams().device).height
      );
    }),
  );
  element.click();
};

export const nowPlaying = async (): Promise<void> => {
  const { openNowPlaying } = await import("@/nowPlaying/sheet");
  openNowPlaying();
};

/** The OK of an alert on screen, if one shows. */
const alertOk = async (): Promise<() => HTMLElement | undefined> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { ok } = currentLocalisation().strings.alert;
  return () =>
    [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) => {
      const rect = node.getBoundingClientRect();
      // The alert's buttons are named by their text alone.
      return node.textContent?.trim() === ok && rect.width > 0 && rect.height > 0;
    });
};

/**
 * The release dates' one-time notice is said: it would cover the page. Stored before it's first
 * read, it never shows; read already (the Library's own lookup may have asked for it as the app
 * opened), it shows or is showing, and its OK is pressed and the card waited out.
 */
export const releaseNoticeSaid = async (): Promise<void> => {
  const { Storage } = await import("./kvStore");
  const { ensureReleaseNotice } = await import("@/library/releaseDates");
  Storage.setItemSync("releaseDates.notice", "true");
  const okButton = await alertOk();
  let said = false;
  const saying = ensureReleaseNotice().then(() => {
    said = true;
  });
  const ok = await waitFor(() => (said ? "said" : okButton()));
  if (ok !== "said") ok.click();
  await saying;
  await waitFor(() => (okButton() === undefined ? true : null));
};

/** Taps the cover on the page of the album called [title], once nothing covers it. */
const openCover = async (title: string): Promise<void> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  await releaseNoticeSaid();
  await press(currentLocalisation().strings.library.viewCover(title));
};

/** Waits for [tab] to be the one on, after it was pressed. */
const tabOn = (tab: HTMLElement): Promise<true> =>
  waitFor(() => (tab.getAttribute("aria-selected") === "true" ? true : null));

/** The list [element] is in, once it's tall enough to scroll past its head. */
export const scrollingList = (element: HTMLElement): Promise<HTMLElement> =>
  waitFor(() => {
    let node: HTMLElement | null = element.parentElement;
    while (
      node !== null &&
      !(
        node.scrollHeight > node.clientHeight + 640 &&
        ["auto", "scroll"].includes(getComputedStyle(node).overflowY)
      )
    )
      node = node.parentElement;
    return node;
  });

/** Scrolls the list around [element] past its page's head, once it's taller than the screen. */
const scrollPast = async (element: HTMLElement): Promise<void> => {
  const list = await scrollingList(element);
  await waitFor(() => {
    list.scrollTop = 640;
    return list.scrollTop >= 640 ? true : null;
  });
};

/** A finger takes [list] and stays, so what its scrolling shows stays too. */
const touchList = (list: HTMLElement): void => {
  list.dispatchEvent(new Event("touchstart"));
};

/** A playlist page's Add Songs tile, right over its first song. */
const addSongsTile = async (): Promise<HTMLElement> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { addSongs } = currentLocalisation().strings.playlists;
  return waitFor(() => document.querySelector<HTMLElement>(`[aria-label="${addSongs}"]`));
};

/** Opens [playlist] by Release date, newest first; its Add Songs tile. */
const playlistByReleaseDate = async (playlist: PlaylistRow): Promise<HTMLElement> => {
  const { openPlaylist } = await import("@/library/routes");
  const { playlistSongSetting } = await import("@/library/playlistSongSetting");
  playlistSongSetting(playlist.syncId ?? String(playlist.id)).set({
    key: "releaseDate",
    descending: true,
  });
  openPlaylist(playlist.id, playlist);
  await releaseNoticeSaid();
  return addSongsTile();
};

/** Has the queue play playlist [playlistId] from its Library song number [start], or its last. */
const playInPlaylist = async (playlistId: number, start: number): Promise<void> => {
  const { queuePlaylist, queueRestored } = await import("./playlistQueue");
  const detail = await readLibrary((store) => store.getPlaylist(playlistId));
  await queueRestored();
  await queuePlaylist(playlistId, detail?.items ?? [], start);
};

/**
 * [artist]'s page and its tabs: mixed with YouTube Music's songs and with an About
 * (`artistInLibraryFixture`) when [online], else the Library's alone. [tab] is pressed when
 * given, and [scrolled] scrolls the page down past its head.
 */
export const artistTabs = async (
  artist: ArtistRow,
  tab: "discography" | "inLibrary" | "about" | null,
  { online = true, scrolled = false }: { online?: boolean; scrolled?: boolean } = {},
): Promise<void> => {
  const { artistInLibraryFixture } = await import("./artistInLibraryFixture");
  const { openArtist } = await import("@/library/routes");
  const { currentLocalisation } = await import("@/localisation/localisation");
  if (online) await artistInLibraryFixture(artist);
  openArtist(artist.id, artist);
  const { library } = currentLocalisation().strings;
  const first = await waitFor(() =>
    document.querySelector<HTMLElement>(`[role="tab"][aria-label="${library.artistHome}"]`),
  );
  await releaseNoticeSaid();
  const pressed =
    tab === null
      ? first
      : await waitFor(() =>
          document.querySelector<HTMLElement>(`[role="tab"][aria-label="${library[tab]}"]`),
        );
  pressed.click();
  await tabOn(pressed);
  if (scrolled) {
    // The page's own list, once it's taller than the screen: the scroller around its tab bar.
    await scrollPast(pressed);
  }
  await releaseNoticeSaid();
};

/**
 * A YouTube Music artist page (an artist the Library doesn't have, opened by browse id) with
 * [artist]'s page as its saved answer (`ytArtistPageFixture`), so its songs mix the Library's
 * files with streams; [tab] is pressed when given.
 */
const ytArtistTabs = async (
  artist: ArtistRow,
  tab: "discography" | "inLibrary" | "about" | null,
): Promise<void> => {
  const { ytArtistPageFixture } = await import("./artistInLibraryFixture");
  const { openYtArtist } = await import("@/ytmusic/routes");
  const { currentLocalisation } = await import("@/localisation/localisation");
  openYtArtist(await ytArtistPageFixture(artist), artist.name);
  const { library } = currentLocalisation().strings;
  const pressed = await waitFor(() =>
    document.querySelector<HTMLElement>(
      `[role="tab"][aria-label="${tab === null ? library.artistHome : library[tab]}"]`,
    ),
  );
  await releaseNoticeSaid();
  pressed.click();
  await tabOn(pressed);
  await releaseNoticeSaid();
};

/** A seeded Look of yours: its primary, Colour at the Top and glass; it leaves the mode as it is. */
const seededLook = (
  id: string,
  name: string,
  published: boolean,
  primary: string,
  pageGradient: PageGradientMode,
  glass: GlassSettings,
): LookRow => {
  const { appearance: _mode, ...snapshot } = lookSnapshot({
    appearance: null,
    theme: JSON.stringify(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", primary)),
    pageGradient,
    nowPlayingColours: "off",
    glass: writeGlassSettings(glass),
    icon: null,
  });
  return { id, name, snapshot: writeLookSnapshot(snapshot), published, updatedAt: 0 };
};

/**
 * Appearance with Your Looks seeded (#1836): Night, Mist (published) and Amber. `applied` applies
 * Night; `changed` then moves Colour at the Top off it, so the Changed notice shows (#1837);
 * `publishedChanged` applies Mist and moves its Blur; `current` applies none, so the Appearance
 * matches no Look and the Current card leads.
 */
const looksRows =
  (state: "applied" | "changed" | "publishedChanged" | "current") => async (): Promise<void> => {
    const { applyLook, previewLook, syncedLooks } = await import("@/settings/looks");
    const looks = [
      seededLook("canvas-night", "Night", false, "#9b70e8", "custom", {
        blur: 24,
        refraction: 12,
        tint: 61,
        rim: 100,
      }),
      seededLook("canvas-mist", "Mist", true, "#2a7f86", "off", {
        blur: 8,
        refraction: 12,
        tint: 86,
        rim: 0,
      }),
      seededLook("canvas-amber", "Amber", false, "#d9822b", "custom", {
        blur: 48,
        refraction: 12,
        tint: 50,
        rim: 200,
      }),
    ];
    syncedLooks.apply(
      looks.map((look) => ({ ...look, deleted: false as const, changedAt: 0, phoneId: "canvas" })),
    );
    if (state === "current") return;
    previewLook(looks[state === "publishedChanged" ? 1 : 0]!);
    await applyLook(async () => "alternative");
    if (state === "changed") {
      const { setPageGradient } = await import("@/settings/pageGradient");
      setPageGradient("off");
    }
    if (state === "publishedChanged") {
      const { setGlassSetting } = await import("@/settings/glass");
      setGlassSetting("blur", 32);
    }
  };

/** The Save sheet (#1837) over the seeded Looks, with Publish Too offered or not. */
const lookSaveSheet = (publishToo: boolean) => async (): Promise<void> => {
  await looksRows("current")();
  const { currentSnapshot, suggestedName } = await import("@/settings/looks");
  const { askLookName } = await import("@/settings/LookNameSheet");
  const { currentLocalisation } = await import("@/localisation/localisation");
  void askLookName({
    heading: currentLocalisation().strings.looks.saveTitle,
    name: suggestedName(),
    snapshot: currentSnapshot(),
    publishToo,
  });
};

/** Your Look's menu (#1838) over the seeded Looks: Night (applied) or Mist (published). */
const yourLookMenu = (id: "canvas-night" | "canvas-mist") => async (): Promise<void> => {
  await looksRows("applied")();
  const { lookMenu } = await import("@/settings/looks");
  const { openLookMenu } = await import("@/settings/LookMenu");
  openLookMenu(lookMenu(id, true)!.look, { publishing: true });
};

/** A community Look's menu (#1838): Peach, by Rafa. */
const communityMenu = async (): Promise<void> => {
  await looksRows("applied")();
  const { openLookMenu } = await import("@/settings/LookMenu");
  openLookMenu(canvasPeach(), { author: "Rafa" });
};

/** Peach by Rafa, the community Look the canvas menus and previews show. */
const canvasPeach = (): LookRow => {
  const peach = seededLook("canvas-peach", "Peach", false, "#c0583d", "custom", {
    blur: 16,
    refraction: 12,
    tint: 86,
    rim: 0,
  });
  return communityLookRow({
    id: peach.id,
    name: peach.name,
    snapshot: peach.snapshot,
    author: { name: "Rafa", photoUrl: null },
  });
};

/**
 * A Look previewed across the app (#1839), with the floating preview bar: Amber (one of yours,
 * picked on Appearance) or Peach by Rafa (picked in Community Looks). [then] opens a screen.
 */
const lookPreview =
  (which: "amber" | "peach", then: () => Promise<void> = async () => {}) =>
  async (): Promise<void> => {
    await looksRows("applied")();
    const { lookMenu, previewLook } = await import("@/settings/looks");
    if (which === "amber")
      previewLook(lookMenu("canvas-amber", true)!.look, { origin: "appearance" });
    else previewLook(canvasPeach(), { author: "Rafa", origin: "community" });
    await then();
  };

/**
 * The Publish sheet (#1838) for Amber, signed in as a made-up account: below the limit (Mist the
 * one published), or at it (twenty more published Looks seeded), where Publish is off.
 */
const publishSheet = (atLimit: boolean) => async (): Promise<void> => {
  await looksRows("applied")();
  const { lookMenu, publishOffer, syncedLooks } = await import("@/settings/looks");
  if (atLimit)
    syncedLooks.apply(
      Array.from({ length: 19 }, (_, i) => ({
        ...seededLook(`canvas-published-${i}`, `Look ${i + 1}`, true, "#5b8def", "off", {
          blur: 24,
          refraction: 12,
          tint: 61,
          rim: 100,
        }),
        deleted: false as const,
        changedAt: 0,
        phoneId: "canvas",
      })),
    );
  const { askPublish } = await import("@/settings/PublishSheet");
  const offer = publishOffer("canvas-amber", true);
  if (offer.kind !== "sheet") throw new Error(`Publish offered ${offer.kind}`);
  void askPublish({
    look: lookMenu("canvas-amber", true)!.look,
    offer,
    account: { email: "alex@example.com", name: "Alex", photoUrl: null },
  });
};

/** Other orbits (#1965) filled with made-up people, signed in, [chosen] in order. */
const otherOrbits =
  (chosen: readonly string[], options?: { listening?: boolean }) => async (): Promise<void> => {
    const { otherOrbitsFixture } = await import("./otherOrbitsFixture");
    await otherOrbitsFixture(chosen, options);
  };

/** Signs the made-up account Public profile's scenarios show in (no network). */
const signInMadeUpAccount = async (): Promise<void> => {
  const { signInCanvasAccount } = await import("./canvasAccount");
  signInCanvasAccount({ email: "alex@example.com", name: "Alex", photoUrl: null });
};

/** DJ Jam (spec #2118): Other orbits' made-up people, YT Music on, DJ left in Jam with [picked]. */
const djJamScenario =
  (picked: readonly string[], people = true) =>
  async (): Promise<void> => {
    if (people) {
      const { CHOSEN } = await import("./otherOrbitsFixture");
      await otherOrbits(CHOSEN)();
    } else {
      await signInMadeUpAccount();
      const { keepOtherOrbits } = await import("@/home/otherOrbitsStore");
      keepOtherOrbits({ readAt: Date.now(), orbits: [] });
    }
    const { setYtMusicEnabled } = await import("@/settings/ytMusic");
    setYtMusicEnabled(true);
    const { djJamRemembered } = await import("@/dj/djJam");
    djJamRemembered.set({ mode: "jam", picked });
    await releaseNoticeSaid();
  };

/**
 * Now Playing's Related over the playing song, answered by `relatedFixture`, opened by the title's
 * chevron. [then] runs once its songs' heading, or the failure, is in sight.
 */
const related =
  (fixture: RelatedFixture, then?: () => Promise<void>) =>
  async (playing: SongRow): Promise<void> => {
    await releaseNoticeSaid();
    const { setYtMusicEnabled } = await import("@/settings/ytMusic");
    setYtMusicEnabled(true);
    const { relatedFixture } = await import("./relatedFixture");
    await relatedFixture(playing, fixture);
    await nowPlaying();
    const { currentLocalisation } = await import("@/localisation/localisation");
    const { playbackText } = currentLocalisation().strings;
    await press(playbackText.related);
    const says = (text: string) =>
      [...document.querySelectorAll<HTMLElement>("*")].find((node) => {
        if (node.childElementCount > 0 || node.textContent !== text) return false;
        const { top, height } = node.getBoundingClientRect();
        return height > 0 && top > 0 && top < canvasDevice(getCanvasParams().device).height / 2;
      });
    await waitFor(() =>
      says(fixture === "failed" ? playbackText.couldntLoadTheRelatedSongs : playbackText.songs),
    );
    await then?.();
    // The first open's edit hint sits over the header for a moment.
    await waitFor(() => (says(playbackText.holdAButtonToEditThisScreen) ? null : true));
  };

/** Related's carousel scrolled to its last page, as the dots' own turn leaves it. */
const relatedLastPage = async (): Promise<void> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { pageValueOfValue } = currentLocalisation().strings.playbackText;
  // The fixture's 12 songs make two pages, or three where only 4 rows fit.
  const label = [2, 3].map((count) => `[aria-label="${pageValueOfValue(1, count)}"]`).join();
  const dots = await waitFor(() => document.querySelector<HTMLElement>(label));
  // The pages' scroller is the only one beside the dots' heading that is wider than its frame.
  const pages = await waitFor(() =>
    [...(dots.parentElement?.parentElement?.children ?? [])].find(
      (node) => node.scrollWidth > node.clientWidth,
    ),
  );
  pages.scrollLeft = pages.scrollWidth;
};

/** Related selecting, its second and fourth songs checked. */
const relatedSelecting = async (): Promise<void> =>
  (await waitFor(() => window.waveCanvasSelect))([1, 3]);

/**
 * Up Next over a Jam of the owner, Marina and Caio (spec #2118): the saved queue turned into the
 * Jam's Magic Queue, each Up Next song attributed by turns as a fair batch shares them, every
 * fourth one brought by both Marina and Caio, so their photos stack. Without people or a saved
 * queue (an empty database) it leaves the queue as it is.
 */
const upNextJam = async (): Promise<void> => {
  const { CHOSEN } = await import("./otherOrbitsFixture");
  await otherOrbits(CHOSEN)();
  const { jamSeed, MAGIC_QUEUE_CONTEXT, magicTasteMemberId, OWNER_TASTE_MEMBER, startMagicQueue } =
    await import("@wave/core");
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { currentOtherOrbits } = await import("@/home/otherOrbitsStore");
  const [marina, caio] = currentOtherOrbits().carousels.map(({ orbit }) => orbit);
  // An empty database (CI's smoke test) has no songs for the people, or no saved queue.
  if (marina === undefined || caio === undefined) return;
  const members = [OWNER_TASTE_MEMBER, marina, caio];
  const { queueState } = await import("@/playback/Queue");
  const queue = queueState.get();
  const playing = queue.entries[queue.index];
  if (playing === undefined) return;
  const started = startMagicQueue(
    jamSeed(members, currentLocalisation().strings),
    [{ trackId: playing.trackId, artists: [], genre: null, style: null }],
    { id: "canvas-jam", random: () => 0, tasteMembers: members },
  );
  if (started === null) return;
  const ids = members.map(magicTasteMemberId);
  const jamAttribution = Object.fromEntries(
    queue.entries
      .slice(queue.index + 1)
      .map((entry, at) => [
        entry.trackId,
        at % 4 === 3 ? [marina.accountId, caio.accountId] : [ids[at % ids.length]!],
      ]),
  );
  const { magicSession } = await import("@/playback/magicSessionStore");
  magicSession.set({ ...started.session, jamAttribution });
  queueState.set({
    ...queue,
    context: { kind: MAGIC_QUEUE_CONTEXT, id: "canvas-jam" },
    entries: queue.entries.map((entry, at) => ({ ...entry, contextIndex: at })),
  });
  await releaseNoticeSaid();
  await nowPlaying();
  await press(currentLocalisation().strings.playbackText.queue);
};

/** The playing song's card from Now Playing's ⋮ over the same Jam: Save as Playlist leads it. */
const playingCardJam = async (): Promise<void> => {
  await upNextJam();
  const { openPlayingActions } = await import("@/playback/ActionsMenu");
  openPlayingActions("full");
};

/** Hold a phase of the opening radio over the saved player song, without asking a provider. */
const upNextMagic = (phase: "search" | "refining" | "ready") => async (playing: SongRow) => {
  await releaseNoticeSaid();
  const { showMagicOpening } = await import("./magicOpeningFixture");
  showMagicOpening(playing, phase);
  await nowPlaying();
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { playbackText } = currentLocalisation().strings;
  await press(playbackText.queue);
  await waitFor(() =>
    document.body.textContent?.includes(playbackText.holdAButtonToEditThisScreen) ? null : true,
  );
};

/** Saves a Magic Queue that [trackId] started, from the artist [title]; answers its queue's context. */
const magicQueueOf = async (trackId: string, title: string): Promise<QueueContext> => {
  const { MAGIC_QUEUE_CONTEXT, startMagicQueue } = await import("@wave/core");
  const { magicSession } = await import("@/playback/magicSessionStore");
  const context = { kind: MAGIC_QUEUE_CONTEXT, id: "canvas-added" } as const;
  const started = startMagicQueue(
    { kind: "artist", id: "canvas", title },
    [{ trackId, artists: [], genre: null, style: null }],
    { id: context.id, random: () => 0 },
  );
  if (started !== null) magicSession.set(started.session);
  return context;
};

/**
 * The Queue with "Added by you" (#2804): after the saved queue's playing song, three
 * favorites lined up by hand, over more as a playlist's, over a Magic Queue's, or alone. Without a
 * saved queue (an empty database) it leaves the queue as it is.
 */
const upNextAdded = (rest: "playlist" | "magic" | "alone") => async (): Promise<void> => {
  const { queueState } = await import("@/playback/Queue");
  const { currentLocalisation } = await import("@/localisation/localisation");
  await releaseNoticeSaid();
  const songs = (await readLibrary((store) => store.listFavorites))
    .flatMap((song) => (song.path === null ? [] : [{ ...song, path: song.path }]))
    .slice(0, rest === "alone" ? 3 : 30);
  const queue = queueState.get();
  const playing = queue.entries[queue.index];
  if (playing !== undefined) {
    const context: QueueContext = { kind: "playlist", id: "1" };
    if (rest === "magic")
      Object.assign(context, await magicQueueOf(playing.trackId, songs[0]?.artist ?? ""));
    const { learnQueueTracks, toQueueTrack } = await import("@/playback/queueTracks");
    learnQueueTracks(songs.map(toQueueTrack));
    queueState.set({
      ...queue,
      shuffle: false,
      context,
      entries: [
        ...queue.entries.slice(0, queue.index + 1),
        ...songs.map((song, at) => ({
          key: String(queue.nextKey + at),
          trackId: String(song.id),
          contextIndex: at < 3 ? null : queue.entries.length + at,
        })),
      ],
      nextKey: queue.nextKey + songs.length,
    });
  }
  await nowPlaying();
  await press(currentLocalisation().strings.playbackText.queue);
};

/** What the playing song plays from (#2803): a made-up playlist with [name], a Magic Queue, an album, or the owner's hand. */
const playingFrom =
  (from: { readonly playlist: string } | "magic" | "added" | "album") =>
  async (): Promise<void> => {
    const { queueState } = await import("@/playback/Queue");
    await releaseNoticeSaid();
    const queue = queueState.get();
    const playing = queue.entries[queue.index];
    // Without a saved queue (an empty database) nothing plays from anywhere.
    if (playing === undefined) return nowPlaying();
    let context: QueueContext = { kind: "album", id: "1" };
    if (from === "magic") context = await magicQueueOf(playing.trackId, "");
    else if (typeof from === "object") {
      const { createPlaylist } = await import("@/library/playlists");
      context = { kind: "playlist", id: String((await createPlaylist(from.playlist)).playlistId) };
    }
    queueState.set({
      ...queue,
      context,
      entries: queue.entries.map((entry) =>
        entry === playing
          ? { ...entry, party: undefined, contextIndex: from === "added" ? null : 0 }
          : entry,
      ),
    });
    await nowPlaying();
  };

/** Opens Up Next and removes its first [count] songs as the × and the selection bar do. */
const removedFromUpNext = async (count: number): Promise<void> => {
  await releaseNoticeSaid();
  await nowPlaying();
  const { currentLocalisation } = await import("@/localisation/localisation");
  await press(currentLocalisation().strings.playbackText.queue);
  const { queueState } = await import("@/playback/Queue");
  const { removeQueueEntries } = await import("@/playback/actions");
  await removeQueueEntries(
    upNext(queueState.get())
      .slice(0, count)
      .map((entry) => entry.key),
  );
};

/** Unstars the newest [count] favorites as the selection bar does; the snapshot keeps them. */
const removedFromFavorites = async (count: number): Promise<void> => {
  await releaseNoticeSaid();
  const { readLibrary } = await import("./libraryRead");
  const { starSongs } = await import("@/library/starSongs");
  const favorites = await readLibrary((store) => store.listFavorites);
  const tracks = favorites.slice(0, count);
  await starSongs({ tracks, ytSongs: [] }, false, () => null, "selection");
};

/** Adds the newest [count] favorites to a made-up playlist as its Add to Playlist card does. */
const addedToPlaylist = async (count: number): Promise<void> => {
  await releaseNoticeSaid();
  const { readLibrary } = await import("./libraryRead");
  const { createPlaylist } = await import("@/library/playlists");
  const { openAddToPlaylist } = await import("@/library/PlaylistSheets");
  const songs = (await readLibrary((store) => store.listFavorites)).slice(0, count);
  // An empty Library has none to add: Songs shows its first run.
  if (songs.length === 0) return;
  await createPlaylist("Na estrada", []);
  openAddToPlaylist({
    title: songs[0]!.title,
    songs: async () => songs.map((song) => ({ source: "library", trackId: song.id })),
  });
  const { currentLocalisation } = await import("@/localisation/localisation");
  // A playlist's row is named with its song count.
  await press(`Na estrada, ${currentLocalisation().strings.playlists.songs(0)}`);
};

/** Deletes the first [count] playlists as their confirmed question does; the snapshot keeps them. */
const deletedPlaylists = async (count: number): Promise<void> => {
  await releaseNoticeSaid();
  const { currentPlaylists, deletePlaylists } = await import("@/library/playlists");
  const ids = (await currentPlaylists()).slice(0, count).map((playlist) => playlist.id);
  // An empty Library has none to delete: Playlists shows its first run.
  if (ids.length > 0) await deletePlaylists(ids);
};

/** Keeps made-up searches in place of the snapshot's, then clears them as Clear does. */
const recentSearchesCleared = async (): Promise<void> => {
  await releaseNoticeSaid();
  const { readLibrary } = await import("./libraryRead");
  const { clearRecentSearches } = await import("@/search/recentSearches");
  await readLibrary((store) => store.clearRecentSearches);
  for (const query of ["night ferry", "harbor lights"])
    await readLibrary((store) => store.rememberSearch(query));
  await clearRecentSearches();
};

/** Made-up recent searches in place of the snapshot's: an artist, an album and a song opened, over two texts. */
const recentSearchesKept = async (): Promise<void> => {
  await releaseNoticeSaid();
  const { madeUpPicture } = await import("./madeUpPicture");
  const { rememberOpened } = await import("@/search/recentSearches");
  const cover = (index: number) => ({
    thumbPath: null,
    artworkPath: null,
    imageUrl: madeUpPicture(index),
  });
  await readLibrary((store) => store.clearRecentSearches);
  for (const query of ["ao vivo", "trilha sonora"])
    await readLibrary((store) => store.rememberSearch(query));
  await readLibrary((store) =>
    store.rememberOpened({
      kind: "song",
      source: "library",
      libraryId: -1,
      // not UI text: a made-up song
      title: "Marés",
      artist: "Os Faróis",
      artists: ["Os Faróis"],
      album: null,
      durationMs: 200_000,
      explicit: false,
      videoId: null,
      ...cover(0),
    }),
  );
  await readLibrary((store) =>
    store.rememberOpened({
      kind: "album",
      // not UI text: a made-up album
      title: "Someone Like Anyone (Live in Porto)",
      artist: "Kings of Nowhere",
      artists: ["Kings of Nowhere"],
      year: null,
      songCount: null,
      libraryId: -1,
      browseId: null,
      ...cover(11),
    }),
  );
  rememberOpened({ kind: "artist", name: "Night Ferry", browseId: null, ...cover(5) });
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { removeValueFromRecentSearches } = currentLocalisation().strings.playbackText;
  const remove = removeValueFromRecentSearches("Night Ferry");
  await waitFor(() => document.querySelector(`[aria-label="${remove}"]`));
};

/** Match number [at], made up: [title] as Shazam names it, found on YT Music, with no cover. */
const madeUpMatch = (title: string, at: number) => {
  const heard = {
    title,
    artist: "Night Ferry",
    album: null,
    coverUrl: null,
    isrc: null,
    releaseYear: null,
  };
  const song: NativeYtSong = {
    videoId: `canvas-${at}`,
    title,
    artists: ["Night Ferry"],
    album: null,
    durationMs: 200_000 + at * 15_000,
    artworkUrl: null,
    albumId: null,
    explicit: false,
  };
  return [heard, { kind: "stream", song }] as const;
};

/** The card as the session reports it, without opening a microphone on the canvas. */
const recognitionCard = async (matched: boolean) => {
  await releaseNoticeSaid();
  const { createElement } = await import("react");
  const { openOverlay } = await import("@/overlay/overlay");
  const { RecognizeCardContent } = await import("@/recognize/RecognizeCard");
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { playbackText } = currentLocalisation().strings;
  const [heard, result] = madeUpMatch("Harbor Lights", 0);
  openOverlay({
    label: playbackText.recognizeSong,
    render: (close) =>
      createElement(RecognizeCardContent, {
        card: matched ? { kind: "resolved", result } : { kind: "listening", source: "microphone" },
        activeSource: "microphone",
        pickSource: close,
        close,
        cancel: () => {},
        retry: close,
      }),
  });
  await waitFor(() =>
    document.body.textContent?.includes(matched ? heard.title : playbackText.listening)
      ? true
      : null,
  );
};

/** Fills Recognized songs with made-up matches of [titles], the last one newest. */
const recognize = async (titles: readonly string[]): Promise<void> => {
  await releaseNoticeSaid();
  const { writeRecognizeMatch } = await import("@wave/core");
  const { readLibrary } = await import("./libraryRead");
  await readLibrary((store) => store.clearRecognizedSongs);
  for (const [at, title] of titles.entries()) {
    const match = writeRecognizeMatch(...madeUpMatch(title, at));
    await readLibrary((store) =>
      store.keepRecognizedSong(match, Date.now() - 60_000 * (titles.length - at), null),
    );
  }
};

const RECOGNIZED = ["Harbor Lights", "Low Lamp", "Glass Tide", "Paper Moonrise"];

/** Recognized songs with made-up matches on screen; answers how to check its rows. */
const recognizedShown = async (): Promise<(indexes: readonly number[]) => void> => {
  await recognize(RECOGNIZED);
  const { keepRecognizedMatch } = await import("@/library/recognizedSongs");
  // The newest is kept as Recognize keeps it, which draws the list again.
  keepRecognizedMatch(...madeUpMatch("Slow Ferry Home", RECOGNIZED.length));
  const { router } = await import("expo-router");
  const { RECOGNIZED_SONGS_PATH } = await import("@/library/recognizedSongs");
  return waitForControl(() => {
    // The page leaves for Home while it has no match, as it does when read before these were kept.
    if (location.pathname !== RECOGNIZED_SONGS_PATH) router.navigate(RECOGNIZED_SONGS_PATH);
    return window.waveCanvasSelect;
  }, "recognized songs");
};

/** Keeps made-up matches, then removes the newest, or all, as Recognized songs does. */
const recognizedRemoved = async (all: boolean): Promise<void> => {
  await recognizedShown();
  const { readLibrary } = await import("./libraryRead");
  const { clearRecognizedSongs, removeRecognizedSong } = await import("@/library/recognizedSongs");
  const [newest] = await readLibrary((store) => store.listRecognizedSongs);
  await (all ? clearRecognizedSongs() : removeRecognizedSong(newest!.id));
};

/** Recognized songs selecting, its three newest matches checked. */
const recognizedSelecting = async (): Promise<void> => {
  (await recognizedShown())([0, 1, 2]);
};

/** The newest match's long-press menu. */
const recognizedMenu = async (): Promise<void> => {
  await recognizedShown();
  const { readRecognizeMatch } = await import("@wave/core");
  const { readLibrary } = await import("./libraryRead");
  const { openRecognizedSongMenu } = await import("@/library/recognizedSongMenu");
  const [newest] = await readLibrary((store) => store.listRecognizedSongs);
  const match = readRecognizeMatch<NativeYtSong>(newest!.match)!;
  const { runPressedAt } = await import("@/motion/pressedRect");
  const row = await waitFor(() =>
    document.querySelector<HTMLElement>(`[aria-label^="${match.song.title}"]`),
  );
  const { left, top, right, bottom } = row.getBoundingClientRect();
  runPressedAt({ left, top, right, bottom }, () =>
    openRecognizedSongMenu({ id: newest!.id, at: newest!.at, match, files: null }, {}),
  );
};

/** Dislikes made-up songs of [titles], which have no cover, the last one newest. */
const dislike = async (titles: readonly string[]): Promise<void> => {
  await releaseNoticeSaid();
  const { keepDislikes } = await import("@/library/dislikes");
  for (const [at, title] of titles.entries())
    await keepDislikes([
      { key: `yt:canvas-${at + 1}`, title, artists: ["Night Ferry"], durationMs: 200_000 },
    ]);
};

/** Removes a made-up song's dislike as Disliked songs' Remove does. */
const dislikeRemoved = async (): Promise<void> => {
  await dislike(["Low Lamp", "Glass Tide"]);
  const { removeDislike } = await import("@/library/dislikeSongs");
  await removeDislike("yt:canvas-1");
};

export const nowPlayingMenu = async (): Promise<void> => {
  await releaseNoticeSaid();
  await nowPlaying();
  const { currentLocalisation } = await import("@/localisation/localisation");
  await press(currentLocalisation().strings.playbackText.songMenu);
};

/** Reveals the rest of an open menu's actions. */
const expandMenu = async (): Promise<void> => {
  const handle = await waitFor(() =>
    document.querySelector<HTMLElement>('[data-testid="menu-expansion"]'),
  );
  handle.click();
};

/** A made-up YT Music song on an album YouTube Music has a page for, with YT Music on. */
const streamedSong = async (): Promise<NativeYtSong> => {
  await releaseNoticeSaid();
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  const [, { song }] = madeUpMatch("Paper Moonrise", 0);
  return { ...song, album: "Harbor Lights", albumId: "MPREb_canvasHarbor" };
};

/** The streamed song plays alone, as the queue keeps it, with its card open from the mini player. */
const streamedPlayingMenu = async (): Promise<void> => {
  const song = await streamedSong();
  const { queueRestored } = await import("./playlistQueue");
  await queueRestored();
  const { learnQueueTracks, toYtQueueTrack } = await import("@/playback/queueTracks");
  const { queueState } = await import("@/playback/Queue");
  const track = toYtQueueTrack(song, null);
  learnQueueTracks([track]);
  queueState.set({
    ...queueState.get(),
    context: null,
    entries: [{ key: "canvas-streamed", trackId: track.id, contextIndex: 0 }],
    index: 0,
    nextKey: 1,
  });
  const { holdPlayingActions } = await import("@/playback/holdPlayingActions");
  holdPlayingActions();
  await expandMenu();
};

/** The streamed song's long-press menu, as Search's results open it. */
const streamedMenu = async (): Promise<void> => {
  const song = await streamedSong();
  const { openYtSongActions } = await import("@/ytmusic/YtSongActions");
  openYtSongActions(song);
};

export const SCREEN_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "playlist-suggestions-offline",
    route: "/library/playlists",
    shows: "The connection drops after the offers arrive. Dismissing one leaves its place empty.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openPlaylistScenario("offline");
    },
  },
  {
    name: "playlist-suggestions",
    route: "/library/playlists",
    shows:
      "Five saved offers and one spare. Dismiss once for the spare and again for a radio retry.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openPlaylistScenario("suggestions");
    },
  },
  {
    name: "playlist-filtered",
    route: "/library/playlists",
    shows: "Find stays focused above the single match in a three-song playlist.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openPlaylistScenario("filter");
    },
  },
  {
    name: "playlist-timeline-recover",
    route: "/library/playlist-timeline/[id]/version",
    shows: "The missing song selected in Before, with Recover Selected below the songs.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openTimelineScenario("version");
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { playlists } = currentLocalisation().strings;
      const select = await waitFor(() =>
        document.querySelector<HTMLElement>(
          `[aria-label="${playlists.timelineSelectSong("Night Ferry")}"]`,
        ),
      );
      select.click();
      await waitFor(
        () => document.body.textContent?.includes(playlists.timelineRecoverSelected) || null,
      );
    },
  },
  {
    name: "playlist-timeline",
    route: "/library/playlist-timeline/[id]",
    shows:
      "A populated Timeline with a two-song removal batch, one recovered song, search, calendar and End of day.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openTimelineScenario("changes");
    },
  },
  {
    name: "playlist-timeline-removed",
    route: "/library/playlist-timeline/[id]",
    shows:
      "Removed shows the latest absent song from a two-song removal batch with its historical links.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openTimelineScenario("removed");
    },
  },
  {
    name: "playlist-timeline-version",
    route: "/library/playlist-timeline/[id]/version",
    shows:
      "The Before version of a two-song removal batch, with the still-missing song selectable for recovery.",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await (await import("./timelineScenarios")).openTimelineScenario("version");
    },
  },
  screen("dj-artists", "/dj", "DJ's artists in the grid, ready for selection or another page."),
  {
    ...screen(
      "dj-artist-search",
      "/dj",
      "DJ's artist search with the query and its results in place.",
    ),
    open: async () => {
      await releaseNoticeSaid();
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { typeInto } = await import("./typeInto");
      const [artist] = await readLibrary((store) => store.listArtistsPage({ offset: 0, limit: 1 }));
      if (!artist) return;
      await press(currentLocalisation().strings.dj.search);
      typeInto(await waitFor(() => document.querySelector("input")), artist.name);
    },
  },
  {
    ...screen("dj-jam", "/dj", "DJ in Jam: You, Marina and Caio picked from the public profiles."),
    open: djJamScenario([JAM_OWNER, "canvas-marina", "canvas-caio"]),
  },
  {
    ...screen("dj-jam-none", "/dj", "DJ in Jam with nobody picked yet: Play disabled."),
    open: djJamScenario([]),
  },
  {
    ...screen("dj-jam-nobody", "/dj", "DJ in Jam with no public profile but the owner's."),
    open: djJamScenario([JAM_OWNER], false),
  },
  {
    ...screen(
      "home-dj-jam",
      "/",
      "Home's DJ card left in Jam: You, Marina and Caio's faces and its Jam with … line.",
    ),
    open: djJamScenario([JAM_OWNER, "canvas-marina", "canvas-caio"]),
  },
  {
    ...screen(
      "up-next-jam",
      "/",
      "Up Next over a Jam with you, Marina and Caio: its label and each song's person, a shared song's stacked.",
    ),
    target: "playing-song",
    open: upNextJam,
  },
  {
    ...screen(
      "playing-card-jam",
      "/",
      "The playing song's card from Now Playing's ⋮ over a Jam: Save as Playlist comes first.",
    ),
    target: "playing-song",
    open: playingCardJam,
  },
  {
    ...screen(
      "other-orbits",
      "/",
      "Other orbits after In your orbit: Marina's, Caio's and Teo's carousels, with Edit.",
    ),
    open: async () => {
      const { CHOSEN } = await import("./otherOrbitsFixture");
      await otherOrbits(CHOSEN)();
    },
  },
  {
    ...screen(
      "other-orbits-listening",
      "/",
      "Listening now (#2134): Teo listening, first; Caio listened 23 min ago, next; Marina with no line.",
    ),
    open: async () => {
      const { CHOSEN } = await import("./otherOrbitsFixture");
      await otherOrbits(CHOSEN, { listening: true })();
    },
  },
  {
    ...screen(
      "other-orbits-empty",
      "/",
      "Other orbits with nobody chosen: the invitation card with Choose People.",
    ),
    open: otherOrbits([]),
  },
  {
    ...screen(
      "other-orbits-edit",
      "/",
      "Other orbits' Edit: Marina, Caio and Teo chosen, Bia unavailable, the other public profiles to add.",
    ),
    open: async () => {
      const { CHOSEN } = await import("./otherOrbitsFixture");
      await otherOrbits(CHOSEN)();
      const { openOtherOrbitsEditor } = await import("@/home/OtherOrbits");
      openOtherOrbitsEditor();
    },
  },
  {
    ...screen(
      "public-profile-switch",
      "/settings/accounts",
      "Wave Account signed in as a made-up account, with Public profile on and its line.",
    ),
    open: signInMadeUpAccount,
  },
  {
    ...screen(
      "public-profile-notice",
      "/",
      "The one-time card after the account's first sync: the profile is now public, what it shares, Make Private and Keep Public.",
    ),
    open: async () => {
      await signInMadeUpAccount();
      // As the account's first sync of the launch ends; the card follows on its own.
      const { accountSynced } = await import("@/sync/publicOrbit");
      accountSynced.set(true);
    },
  },

  screen("home", "/", "Home with the snapshot's listening history and recommendations."),
  screen("home-recap", "/", "Home announcing the 2026 year in music."),
  screen("home-recap-swipe", "/", "The Recap card partway through a swipe to the right."),
  screen("home-recap-dismissed", "/", "Home after the Recap card and its gap collapse."),
  {
    ...screen(
      "home-title-hint",
      "/",
      "Home with its title's waves held a quarter of the way through the hint's flow (#1998).",
    ),
    open: async () => {
      const { holdHomeTitleFlow } = await import("@/home/homeTitleHint");
      holdHomeTitleFlow(0.25);
    },
  },
  {
    ...screen("now-playing", "/", "Now Playing on the saved queue's current song."),
    target: "playing-song",
    open: nowPlaying,
  },
  {
    ...screen(
      "now-playing-waveform",
      "/",
      "Study: Now Playing with the song's waveform as its progress bar, playing.",
    ),
    target: "playing-song",
    open: async () => {
      const { waveformStudy } = await import("@/nowPlaying/waveformStudy");
      const { positionState } = await import("@/playback/Player");
      const { seekTo, togglePlayPause } = await import("@/playback/actions");
      waveformStudy.set(true);
      await nowPlaying();
      const durationMs = await waitFor(() => positionState.get().durationMs);
      seekTo(durationMs * 0.38, "scrubber");
      await togglePlayPause();
    },
  },
  {
    ...screen(
      "mini-player-menu",
      "/",
      "The compact playing song menu over Home from the mini player.",
    ),
    target: "playing-song",
    open: async () => {
      await releaseNoticeSaid();
      const { holdPlayingActions } = await import("@/playback/holdPlayingActions");
      holdPlayingActions();
    },
  },
  {
    ...screen("now-playing-menu", "/", "The compact playing song menu from Now Playing's header."),
    target: "playing-song",
    open: nowPlayingMenu,
  },
  {
    ...screen(
      "now-playing-menu-expanded",
      "/",
      "Now Playing's menu with the remaining actions revealed.",
    ),
    target: "playing-song",
    open: async () => {
      await nowPlayingMenu();
      await expandMenu();
    },
  },
  {
    ...screen(
      "mini-player-menu-streamed",
      "/",
      "A playing streamed song's menu, expanded: Go to Album names its YT Music album.",
    ),
    open: streamedPlayingMenu,
  },
  {
    ...screen(
      "yt-song-menu",
      "/search",
      "A streamed song's long-press menu, as Search opens it: Go to Album names its album.",
    ),
    open: streamedMenu,
  },
  {
    ...screen(
      "now-playing-lyrics",
      "/",
      "The saved song's lyrics, or its existing no-lyrics state.",
    ),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.playbackText.lyrics);
    },
  },
  {
    ...screen("mini-player-notice", "/", "Playback failure in the mini player's artist line."),
    target: "playing-song",
    open: async () => {
      (await import("./playerFixture")).playerNoticeFixture();
    },
  },
  {
    ...screen("now-playing-notice", "/", "Playback failure in the album line."),
    target: "playing-song",
    open: async () => {
      (await import("./playerFixture")).playerNoticeFixture();
      await nowPlaying();
    },
  },
  ...[false, true].map((fail): CanvasScenario => ({
    ...screen(
      fail ? "now-playing-translation-failed" : "now-playing-translated",
      "/",
      fail
        ? "Translation failed. Try Again restores the translation."
        : "Translated verses below a saved Genius description.",
    ),
    target: "playing-song",
    open: async (song) => {
      await (await import("./playerFixture")).translatedLyricsFixture(song, fail);
      await nowPlaying();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.playbackText.lyrics);
    },
  })),
  {
    ...screen("up-next", "/", "The saved queue's Up Next screen."),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.playbackText.queue);
    },
  },
  {
    ...screen(
      "up-next-magic-search",
      "/",
      "Magic Queue checking its first five picks, with rotating copy and five placeholders.",
    ),
    target: "playing-song",
    open: upNextMagic("search"),
  },
  {
    ...screen(
      "up-next-magic-refining",
      "/",
      "Magic Queue with five checked songs while the rest of the radio is ranked.",
    ),
    target: "playing-song",
    open: upNextMagic("refining"),
  },
  {
    ...screen(
      "up-next-magic-ready",
      "/",
      "Magic Queue with a new second song and nine recommendations, the status gone.",
    ),
    target: "playing-song",
    open: upNextMagic("ready"),
  },
  {
    ...screen("related", "/", "Now Playing's Related: the first of two pages of made-up songs."),
    target: "playing-song",
    open: related("pages"),
  },
  {
    ...screen("related-last", "/", "Related's last page, as wide as the space between margins."),
    target: "playing-song",
    open: related("pages", relatedLastPage),
  },
  {
    ...screen("related-one", "/", "Related with one page of songs: full width, no dots."),
    target: "playing-song",
    open: related("one"),
  },
  {
    ...screen("related-loading", "/", "Related before its answer: one page of skeleton rows."),
    target: "playing-song",
    open: related("loading"),
  },
  {
    ...screen("related-failed", "/", "Related offline: couldn't load, with Try Again."),
    target: "playing-song",
    open: related("failed"),
  },
  {
    ...screen("related-selecting", "/", "Related selecting, two of its songs checked."),
    target: "playing-song",
    open: related("pages", relatedSelecting),
  },
  {
    ...screen(
      "now-playing-from-playlist",
      "/",
      "Now Playing's header: a playlist's name, a link to its page.",
    ),
    target: "playing-song",
    open: playingFrom({ playlist: "Na estrada" }),
  },
  {
    ...screen(
      "now-playing-from-long-name",
      "/",
      "Now Playing's header: a long playlist name ends in an ellipsis.",
    ),
    target: "playing-song",
    open: playingFrom({ playlist: "Músicas para dirigir sem destino numa noite de chuva" }),
  },
  {
    ...screen(
      "now-playing-from-magic",
      "/",
      "Now Playing's header over a Magic Queue's song, with no tap.",
    ),
    target: "playing-song",
    open: playingFrom("magic"),
  },
  {
    ...screen("now-playing-from-added", "/", "Now Playing's header over a song lined up by hand."),
    target: "playing-song",
    open: playingFrom("added"),
  },
  {
    ...screen(
      "now-playing-from-album",
      "/",
      "Now Playing's header with nothing said: the song plays from an album.",
    ),
    target: "playing-song",
    open: playingFrom("album"),
  },
  {
    ...screen("up-next-added", "/", "The Queue: Added by you over three songs, then a playlist's."),
    target: "playing-song",
    open: upNextAdded("playlist"),
  },
  {
    ...screen("up-next-added-magic", "/", "The Queue: Added by you over a Magic Queue's songs."),
    target: "playing-song",
    open: upNextAdded("magic"),
  },
  {
    ...screen("up-next-added-alone", "/", "The Queue holding only the songs under Added by you."),
    target: "playing-song",
    open: upNextAdded("alone"),
  },
  {
    ...screen("up-next-removed", "/", "A song just removed from Up Next: the toast with Undo."),
    target: "playing-song",
    open: () => removedFromUpNext(1),
  },
  {
    ...screen(
      "up-next-removed-several",
      "/",
      "Three songs removed together from Up Next: one toast that counts them, with one Undo.",
    ),
    target: "playing-song",
    open: () => removedFromUpNext(3),
  },
  {
    ...screen(
      "library-favorites-removed",
      "/library/favorites",
      "A favorite just unstarred: the toast with Undo.",
    ),
    open: () => removedFromFavorites(1),
  },
  {
    ...screen(
      "library-favorites-removed-several",
      "/library/favorites",
      "Three favorites unstarred together: the toast's line wraps at font scale 1.3.",
    ),
    open: () => removedFromFavorites(3),
  },
  {
    ...screen(
      "playlist-added",
      "/library/songs",
      "A song just added to a playlist: the toast with Undo.",
    ),
    open: () => addedToPlaylist(1),
  },
  {
    ...screen(
      "playlist-added-several",
      "/library/songs",
      "Songs added to a playlist together: the toast's line wraps at font scale 1.3.",
    ),
    open: () => addedToPlaylist(8),
  },
  {
    ...screen("playlist-deleted", "/playlists", "A playlist just deleted: the toast with Undo."),
    open: () => deletedPlaylists(1),
  },
  {
    ...screen(
      "playlist-deleted-several",
      "/playlists",
      "Three playlists deleted together: one toast that counts them, with one Undo.",
    ),
    open: () => deletedPlaylists(3),
  },
  {
    ...screen(
      "recent-searches",
      "/search",
      "Recent searches: an artist, an album and a song opened from Search, over two texts, each with its ×.",
    ),
    open: recentSearchesKept,
  },
  {
    ...screen("recent-searches-cleared", "/search", "Recent searches just cleared, with Undo."),
    open: recentSearchesCleared,
  },
  {
    ...screen(
      "recognized-removed",
      "/library/recognized",
      "A match just removed from Recognized songs, with Undo.",
    ),
    open: () => recognizedRemoved(false),
  },
  {
    ...screen(
      "recognized-cleared",
      "/library/recognized",
      "Recognized songs just cleared, with Undo.",
    ),
    open: () => recognizedRemoved(true),
  },
  {
    ...screen(
      "recognized-selecting",
      "/library/recognized",
      "Recognized songs selecting, three matches checked and the selection's bar up.",
    ),
    open: recognizedSelecting,
  },
  {
    ...screen(
      "recognized-menu",
      "/library/recognized",
      "A recognized song's long-press menu: Select, then Remove.",
    ),
    open: recognizedMenu,
  },
  {
    ...screen(
      "dislike-removed",
      "/settings/disliked-songs",
      "A dislike just removed in Disliked songs, with Undo.",
    ),
    open: dislikeRemoved,
  },
  {
    ...screen(
      "dislikes-listed",
      "/settings/disliked-songs",
      "Disliked songs with their covers and Remove, one title longer than its row.",
    ),
    open: () =>
      dislike([
        "Low Lamp",
        "Paper Moonrise Over the Harbor at the End of the Longest Summer",
        "Glass Tide",
      ]),
  },
  screen("library", "/library", "The Library's sections."),
  {
    ...screen("library-scanning", "/library", "The Library partway through indexing a new folder."),
    open: async () => {
      await releaseNoticeSaid();
      await waitFor(() =>
        document.querySelector('[role="progressbar"]')?.textContent?.includes("270") ? true : null,
      );
    },
  },
  ...["songs", "albums", "artists", "genres", "favorites"].map((section) =>
    screen(`library-${section}`, `/library/${section}`, `The Library's ${section} page.`),
  ),
  ...(["albums", "artists"] as const).map((section) => ({
    ...screen(
      `library-${section}-favorites`,
      `/library/${section}`,
      `The Library's ${section} page with its Favorites pill on: only the ${section} with a favorite song.`,
    ),
    open: async () => {
      const { setFavoritesFilter } = await import("@/library/favoritesFilter");
      setFavoritesFilter(section, true);
    },
  })),
  {
    ...screen(
      "library-songs-by-date",
      "/library/songs",
      "Library › Songs by Date added, newest first, with its years or months on the spine.",
    ),
    open: async () => {
      await releaseNoticeSaid();
      const { setSongSort } = await import("@/library/songSort");
      setSongSort("songs", { key: "added", descending: true });
    },
  },
  sortedList("albums", { key: "year", descending: true }, false),
  sortedList("albums", { key: "year", descending: true }, true),
  sortedList("artists", { key: "songCount", descending: true }, false),
  sortedList("artists", { key: "songCount", descending: true }, true),
  screen("music-folders", "/music-folders", "Music Folders: scan roots and excluded folders."),
  screen("playlists", "/playlists", "The Playlists tab with its saved layout."),
  {
    ...screen(
      "recognize-listening",
      "/search",
      "Recognize listening through the microphone, with its wave and Cancel.",
    ),
    open: () => recognitionCard(false),
  },
  {
    ...screen("recognize-match", "/search", "Recognize showing a matched song and its actions."),
    open: () => recognitionCard(true),
  },
  {
    ...screen("search-results", "/search", "Search results matching a song in this Library."),
    target: "song",
    open: async (target) => {
      const { openSearch } = await import("@/search/queryRequest");
      const { title } = target;
      openSearch(title);
      (await waitFor(() => document.querySelector<HTMLInputElement>("input"))).blur();
      // The index loads after the query: the scenario is open once a result row shows the song.
      await waitFor(() =>
        [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) =>
          node.textContent?.includes(title),
        ),
      );
    },
  },
  {
    ...screen("album", "/library/albums", "The album with the most songs, opened from Albums."),
    target: "album",
    open: async (target) => {
      const { openAlbum } = await import("@/library/routes");
      openAlbum(target.id, target);
    },
  },
  {
    ...screen(
      "yt-album",
      "/library/albums",
      "The album with the most songs as YouTube Music's page for it (fixture-fed), on the same Album page.",
    ),
    target: "album",
    open: async (target) => {
      const { CANVAS_YT_ALBUM, ytAlbumFixture } = await import("./ytAlbumFixture");
      const head = await ytAlbumFixture(target);
      const { openYtAlbum } = await import("@/ytmusic/routes");
      openYtAlbum(CANVAS_YT_ALBUM, head);
      await releaseNoticeSaid();
    },
  },
  {
    ...screen(
      "album-cover",
      "/library/albums",
      "The cover of the album with the most songs, tapped on its page: at the screen's width.",
    ),
    target: "album",
    open: async (target) => {
      const { openAlbum } = await import("@/library/routes");
      openAlbum(target.id, target);
      await openCover(target.title);
    },
  },
  {
    ...screen(
      "yt-album-cover",
      "/library/albums",
      "The same cover tapped on YouTube Music's page for the album (fixture-fed): the same viewer.",
    ),
    target: "album",
    open: async (target) => {
      const { CANVAS_YT_ALBUM, ytAlbumFixture } = await import("./ytAlbumFixture");
      const head = await ytAlbumFixture(target);
      const { openYtAlbum } = await import("@/ytmusic/routes");
      openYtAlbum(CANVAS_YT_ALBUM, head);
      await openCover(head.title);
    },
  },
  {
    ...screen("artist", "/library/artists", "The artist with the most songs, opened from Artists."),
    target: "artist",
    open: async (target) => {
      const { openArtist } = await import("@/library/routes");
      openArtist(target.id, target);
    },
  },
  {
    ...screen(
      "artist-tabs-popular",
      "/library/artists",
      "The artist page's Home tab, its Popular songs mixed with YouTube Music's songs.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, null),
  },
  {
    ...screen(
      "artist-tabs-pinned",
      "/library/artists",
      "Home scrolled: the tabs pinned under Back, beside the compact title.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, null, { scrolled: true }),
  },
  {
    ...screen(
      "artist-tabs-discography",
      "/library/artists",
      "The artist page's Discography tab: kind pills over two covers to a row.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, "discography"),
  },
  {
    ...screen(
      "artist-tabs-in-library",
      "/library/artists",
      "The artist page's In Library tab: Your albums, then the Library's songs.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, "inLibrary"),
  },
  {
    ...screen("artist-tabs-about", "/library/artists", "The artist page's About tab with Awards."),
    target: "artist",
    open: (target) => artistTabs(target, "about"),
  },
  {
    ...screen(
      "artist-tabs-about-more",
      "/library/artists",
      "The About tab scrolled: Awards, Stats and Fans might also like.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, "about", { scrolled: true }),
  },
  {
    ...screen(
      "artist-tabs-library-only",
      "/library/artists",
      "The artist page with no YouTube Music list: Home's songs are headed Songs, not Popular.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, null, { online: false }),
  },
  {
    ...screen(
      "yt-artist-tabs",
      "/library/artists",
      "A YouTube Music artist page with the same head and tabs: Home, its Popular songs ranked, its songs in the Library playing their files.",
    ),
    target: "artist",
    open: (target) => ytArtistTabs(target, null),
  },
  {
    ...screen(
      "yt-artist-tabs-in-library",
      "/library/artists",
      "The YouTube Music artist page's In Library tab: Your songs, the ones among its songs the Library has.",
    ),
    target: "artist",
    open: (target) => ytArtistTabs(target, "inLibrary"),
  },
  {
    ...screen(
      "yt-artist-tabs-about",
      "/library/artists",
      "The YouTube Music artist page's About tab: its description, Awards and Fans might also like, with no Stats.",
    ),
    target: "artist",
    open: (target) => ytArtistTabs(target, "about"),
  },
  {
    ...screen(
      "playlist",
      "/library/playlists",
      "The playlist with the most songs, opened from Playlists.",
    ),
    target: "playlist",
    open: async (target) => {
      const { openPlaylist } = await import("@/library/routes");
      openPlaylist(target.id, target);
      await releaseNoticeSaid();
    },
  },
  {
    ...screen(
      "playlist-by-release-date",
      "/library/playlists",
      "The playlist with the most songs by Release date, newest first, scrolled past its head: its years on the spine.",
    ),
    target: "playlist",
    open: async (target) => {
      await scrollPast(await playlistByReleaseDate(target));
    },
  },
  {
    ...screen(
      "playlist-current-song",
      "/library/playlists",
      "The playlist with the most songs playing its last song, as a finger takes the list: Current Song's pill, pointing down.",
    ),
    target: "playlist",
    open: async (target) => {
      const { openPlaylist } = await import("@/library/routes");
      openPlaylist(target.id, target);
      await releaseNoticeSaid();
      await playInPlaylist(target.id, Number.POSITIVE_INFINITY);
      touchList(await scrollingList(await addSongsTile()));
    },
  },
  {
    ...screen(
      "playlist-current-song-by-date",
      "/library/playlists",
      "The same playlist by Release date at its end, a song further up playing: the pill points up, beside the years.",
    ),
    target: "playlist",
    open: async (target) => {
      const list = await scrollingList(await playlistByReleaseDate(target));
      await playInPlaylist(target.id, 0);
      await waitFor(() => {
        list.scrollTop = list.scrollHeight;
        return list.scrollTop > 1280 ? true : null;
      });
      touchList(list);
    },
  },
  {
    ...screen(
      "yt-playlist",
      "/library/playlists",
      "The playlist with the most songs as YouTube Music's page for it (fixture-fed), on the same Playlist page.",
    ),
    target: "playlist",
    open: async (target) => {
      const { CANVAS_YT_PLAYLIST, ytPlaylistFixture } = await import("./ytPlaylistFixture");
      const head = await ytPlaylistFixture(target);
      const { openYtPlaylist } = await import("@/ytmusic/routes");
      openYtPlaylist(CANVAS_YT_PLAYLIST, head);
      await releaseNoticeSaid();
    },
  },
  screen("settings", "/settings", "Settings' page list."),
  // About Wave's row opens Version History's route: one scenario each route.
  ...[...new Set(SETTINGS_PAGES.map(({ route }) => route))].map((route) =>
    screen(
      `settings-${route.slice("/settings/".length)}`,
      route,
      `Settings' ${route.slice("/settings/".length)} page.`,
    ),
  ),
  ...(
    [
      [
        "settings-playback-smart-off",
        "Playback with Smart Crossfade off: the seconds slider.",
        false,
        0,
      ],
      [
        "settings-playback-beats-early",
        "Playback's beats slider 2 beats early: the overlap.",
        true,
        -2,
      ],
      ["settings-playback-beats-late", "Playback's beats slider 2 beats late: the pause.", true, 2],
    ] as const
  ).map(([name, shows, smart, beats]) => ({
    ...screen(name, "/settings/playback", shows),
    open: async () => {
      const { setBeatOffset, setSmartCrossfade } = await import("@/settings/smartCrossfade");
      const { setCrossfadeSeconds } = await import("@/settings/crossfade");
      setSmartCrossfade(smart);
      setBeatOffset(beats);
      if (!smart) setCrossfadeSeconds(6);
    },
  })),
  {
    ...screen(
      "settings-follow-preferences",
      "/settings/followed-artists",
      "Preferences open above the artist search.",
    ),
    open: async () => {
      await releaseNoticeSaid();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.settings.preferences);
    },
  },
  ...(["settings-show-states", "settings-show-states-card"] as const).map((name) => ({
    ...screen(
      name,
      "/settings/followed-artists",
      name === "settings-show-states"
        ? "Preferences open in Brazil with São Paulo and Rio de Janeiro chosen for shows."
        : "The States card with São Paulo and Rio de Janeiro ticked.",
    ),
    open: async () => {
      await releaseNoticeSaid();
      (await import("@/settings/followCountry")).followCountry.set("BR");
      (await import("@/settings/showStates")).showStates.set(["RJ", "SP"]);
      const { strings } = (await import("@/localisation/localisation")).currentLocalisation();
      await press(strings.settings.preferences);
      if (name === "settings-show-states-card") {
        const row = await waitFor(() =>
          [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) =>
            node.getAttribute("aria-label")?.startsWith(strings.shows.states),
          ),
        );
        row.click();
      }
    },
  })),
  ...["looks-next-page", "looks-next-failed"].map((name) => ({
    ...screen(
      name,
      "/settings/community-looks",
      name === "looks-next-page"
        ? "Forest joins Ocean and Peach after Load More."
        : "Ocean and Peach stay above the retry prompt.",
    ),
    open: async () => {
      await releaseNoticeSaid();
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { looks } = currentLocalisation().strings;
      const more = await waitFor(() =>
        [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
          (button) => button.textContent?.trim() === looks.loadMore,
        ),
      );
      more.click();
      await waitFor(
        () =>
          document.body.textContent?.includes(
            name === "looks-next-page" ? "Forest" : looks.galleryOffline,
          ) || null,
      );
    },
  })),
  ...["left", "right"].map((side) =>
    screen(
      `settings-swipe-actions-${side}`,
      `/settings/swipe-actions/${side}`,
      `Settings' ${side} swipe actions.`,
    ),
  ),
  {
    ...screen("share-song", "/", "Share Song's Skia preview for a real Library song."),
    target: "song",
    open: async (target) => {
      const { shareLibrarySong } = await import("@/share/songShare");
      shareLibrarySong(target);
    },
  },
  {
    ...screen(
      "share-lyrics",
      "/",
      "Share Lyrics' Skia preview with lines indexed in the snapshot.",
    ),
    target: "lyrics-song",
    open: async (song) => {
      const { snapshotLyrics } = await import("./snapshotLyrics");
      const { artworkUri } = await import("@wave/client/artworkUri");
      const { openLyricCard } = await import("@/share/lyricCard");
      await nowPlaying();
      openLyricCard({
        title: song.title,
        artist: song.artist,
        artworkUri: artworkUri(song, "original"),
        lines: snapshotLyrics()
          .get(song.id)!
          .split(/\r?\n/)
          .filter((line) => line.trim() !== "")
          .slice(0, 4),
        colours: lyricCardColours(null),
      });
    },
  },
  {
    ...screen(
      "looks-rows",
      "/settings/appearance",
      "Your Looks (Night applied, Mist published, Amber) and Community Looks, each mini screen with its glass.",
    ),
    open: looksRows("applied"),
  },
  {
    ...screen(
      "looks-rows-changed",
      "/settings/appearance",
      "Your Looks after an option of the applied Night changed: Night says Changed, and the Changed notice offers Save as New, Update Night and Undo Changes.",
    ),
    open: looksRows("changed"),
  },
  {
    ...screen(
      "looks-rows-current",
      "/settings/appearance",
      "Your Looks led by the Current card, as the Appearance matches none of them.",
    ),
    open: looksRows("current"),
  },
  {
    ...screen(
      "looks-notice-published",
      "/settings/appearance",
      "The Changed notice for the published Mist after its Blur moved, with the Community Looks footnote.",
    ),
    open: looksRows("publishedChanged"),
  },
  {
    ...screen(
      "looks-save-sheet",
      "/settings/appearance",
      "The Save sheet with Look 4 suggested and Publish Too offered (a build with a Wave account).",
    ),
    open: lookSaveSheet(true),
  },
  {
    ...screen(
      "looks-save-sheet-no-account",
      "/settings/appearance",
      "The Save sheet on a build without a Wave account: no Publish Too.",
    ),
    open: lookSaveSheet(false),
  },
  {
    ...screen(
      "looks-menu",
      "/settings/appearance",
      "Night's menu (applied, not published): Apply, Rename, Publish with 1 of 20 published, Delete.",
    ),
    open: yourLookMenu("canvas-night"),
  },
  {
    ...screen(
      "looks-menu-published",
      "/settings/appearance",
      "Mist's menu (published): Apply, Update with Current Appearance, Rename, Unpublish with the count, Delete.",
    ),
    open: yourLookMenu("canvas-mist"),
  },
  {
    ...screen(
      "looks-community-menu",
      "/settings/appearance",
      "A community Look's menu: Peach by Rafa, with Apply and Save to My Looks.",
    ),
    open: communityMenu,
  },
  {
    ...screen(
      "looks-publish-sheet",
      "/settings/appearance",
      "The Publish sheet for Amber: the card as others see it, the note, and 1 of 20 published.",
    ),
    open: publishSheet(false),
  },
  {
    ...screen(
      "looks-publish-sheet-limit",
      "/settings/appearance",
      "The Publish sheet at 20 published: the line says to unpublish one first and Publish is off.",
    ),
    open: publishSheet(true),
  },
  {
    ...screen(
      "looks-preview",
      "/settings/appearance",
      "Amber previewed: the page in Amber, and the floating preview bar with Preview, ×, Apply and •••; the page's last rows scroll clear of the bar.",
    ),
    open: lookPreview("amber"),
  },
  {
    ...screen(
      "looks-preview-community",
      "/settings/community-looks",
      "Peach by Rafa previewed from See All: the bar says Preview · by Rafa.",
    ),
    open: lookPreview("peach"),
  },
  {
    ...screen(
      "looks-preview-home",
      "/",
      "Amber previewed on Home: the bar floats above the mini player and tab bar, whose glass is Amber's.",
    ),
    open: lookPreview("amber"),
  },
  {
    ...screen(
      "looks-preview-album",
      "/library/albums",
      "Amber previewed on the album with the most songs, Colour at the Top in Amber's.",
    ),
    target: "album",
    open: async (target) => {
      await lookPreview("amber")();
      const { openAlbum } = await import("@/library/routes");
      openAlbum(target.id, target);
    },
  },
  {
    ...screen(
      "looks-preview-now-playing",
      "/",
      "Amber previewed over Now Playing: the bar sits at the bottom, and the action row above it.",
    ),
    target: "playing-song",
    open: lookPreview("amber", nowPlaying),
  },
  {
    ...screen(
      "looks-preview-dj",
      "/dj",
      "Amber previewed on DJ: the bar sits at the bottom, and DJ's bar above it.",
    ),
    open: lookPreview("amber"),
  },
  {
    ...screen(
      "colour-picker",
      "/settings/appearance",
      "Appearance's primary colour picker drawn by Skia.",
    ),
    open: async () => {
      const { openColourPicker } = await import("@/settings/ColourPicker");
      openColourPicker("primary", "#bf5af2");
    },
  },
];
