import {
  DEFAULT_THEME_CHOICE,
  SETTINGS_PAGES,
  canvasDevice,
  chooseCustomInk,
  communityLookRow,
  lookSnapshot,
  lyricCardColours,
  writeGlassSettings,
  writeLookSnapshot,
  type GlassSettings,
  type LookRow,
  type PageGradientMode,
} from "@wave/core";
import type { ArtistRow } from "@wave/client";
import { getCanvasParams } from "./params";
import type { CanvasScenario, UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const screen = (name: string, route: string, shows: string): UntargetedScenario => ({
  name,
  route,
  shows,
  target: null,
  open: async () => {},
});

const waitFor = <T>(read: () => T | null | undefined): Promise<T> =>
  waitForControl(read, "Canvas screen");

/** Press a rendered slot (a button, or a toggle such as Lyrics) so its component-local state opens. */
const press = async (label: string): Promise<void> => {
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

const nowPlaying = async (): Promise<void> => {
  const { openNowPlaying } = await import("@/nowPlaying/sheet");
  openNowPlaying();
};

/**
 * [artist]'s page with YouTube Music's songs mixed in (`artistInLibraryFixture`), once its In
 * Library pill shows: pressed when [on], then their Songs screen when [songs].
 */
const artistInLibrary = async (
  artist: ArtistRow,
  { on, songs }: { on: boolean; songs: boolean },
): Promise<void> => {
  const { artistInLibraryFixture } = await import("./artistInLibraryFixture");
  const { openArtist, openArtistSongs } = await import("@/library/routes");
  const { currentLocalisation } = await import("@/localisation/localisation");
  await artistInLibraryFixture(artist);
  openArtist(artist.id, artist);
  const pill = currentLocalisation().strings.library.inLibrary;
  // Shown once the page mixes the Library's songs with YouTube Music's.
  if (on) await press(pill);
  else await waitFor(() => document.querySelector(`[aria-label="${pill}"]`));
  if (songs) openArtistSongs(artist.id, { integrated: true });
};

/** The artist page's tabs, on [artist]'s page mixed with YouTube Music's: [tab] pressed when given. */
const artistTabs = async (
  artist: ArtistRow,
  tab: "discography" | "inLibrary" | "about" | null,
  { scrolled = false, online = true }: { scrolled?: boolean; online?: boolean } = {},
): Promise<void> => {
  const { artistInLibraryFixture } = await import("./artistInLibraryFixture");
  const { openArtist } = await import("@/library/routes");
  const { currentLocalisation } = await import("@/localisation/localisation");
  if (online) await artistInLibraryFixture(artist, { tabs: true });
  openArtist(artist.id, artist);
  const { library } = currentLocalisation().strings;
  // In Library's tab shows once the page mixes the Library's songs with YouTube Music's.
  await waitFor(() =>
    document.querySelector(
      `[role="tab"][aria-label="${online ? library.inLibrary : library.about}"]`,
    ),
  );
  // A first-run notice (release dates) may open over the page: the proposal shows the page.
  await new Promise((done) => setTimeout(done, 2500));
  const ok = [...document.querySelectorAll('[role="button"]')].find(
    (el) => el.textContent === "OK",
  );
  if (ok instanceof HTMLElement) ok.click();
  const label =
    tab === null
      ? null
      : { discography: library.discography, inLibrary: library.inLibrary, about: library.about }[
          tab
        ];
  // A tab is a "tab", not a button: the in-flow bar's, not the pinned copy's.
  const tabEl = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (node) =>
        (label === null || node.getAttribute("aria-label") === label) &&
        node.getBoundingClientRect().top >= 0,
    ),
  );
  if (label !== null) tabEl.click();
  if (scrolled) {
    await new Promise((done) => setTimeout(done, 600));
    // The page's own list: the scroller around its tab bar.
    let node: HTMLElement | null = tabEl.parentElement;
    while (
      node !== null &&
      !(
        node.scrollHeight > node.clientHeight + 100 &&
        ["auto", "scroll"].includes(getComputedStyle(node).overflowY)
      )
    )
      node = node.parentElement;
    if (node !== null) node.scrollTop = 640;
  }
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
const otherOrbits = (chosen: readonly string[]) => async (): Promise<void> => {
  const { otherOrbitsFixture } = await import("./otherOrbitsFixture");
  await otherOrbitsFixture(chosen);
};

/** Signs the made-up account Public profile's scenarios show in (no network). */
const signInMadeUpAccount = async (): Promise<void> => {
  const { signInCanvasAccount } = await import("./canvasAccount");
  signInCanvasAccount({ email: "alex@example.com", name: "Alex", photoUrl: null });
};

export const SCREEN_SCENARIOS: readonly CanvasScenario[] = [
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
    ...screen("up-next", "/", "The saved queue's Up Next screen."),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.playbackText.queue);
    },
  },
  screen("library", "/library", "The Library's sections."),
  ...["songs", "albums", "artists", "genres", "favorites"].map((section) =>
    screen(`library-${section}`, `/library/${section}`, `The Library's ${section} page.`),
  ),
  screen("music-folders", "/music-folders", "Music Folders: scan roots and excluded folders."),
  screen("playlists", "/playlists", "The Playlists tab with its saved layout."),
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
    ...screen("artist", "/library/artists", "The artist with the most songs, opened from Artists."),
    target: "artist",
    open: async (target) => {
      const { openArtist } = await import("@/library/routes");
      openArtist(target.id, target);
    },
  },
  {
    ...screen(
      "artist-in-library-off",
      "/library/artists",
      "The artist with the most songs mixed with YouTube Music's, In Library off.",
    ),
    target: "artist",
    open: (target) => artistInLibrary(target, { on: false, songs: false }),
  },
  {
    ...screen(
      "artist-in-library-on",
      "/library/artists",
      "The artist with the most songs mixed with YouTube Music's, In Library on.",
    ),
    target: "artist",
    open: (target) => artistInLibrary(target, { on: true, songs: false }),
  },
  {
    ...screen(
      "artist-tabs-popular",
      "/library/artists",
      "The artist page's tabs: Popular, mixed with YouTube Music's.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, null),
  },
  {
    ...screen(
      "artist-tabs-pinned",
      "/library/artists",
      "Popular scrolled: the tabs pinned under Back.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, null, { scrolled: true }),
  },
  {
    ...screen("artist-tabs-discography", "/library/artists", "The artist page's Discography tab."),
    target: "artist",
    open: (target) => artistTabs(target, "discography"),
  },
  {
    ...screen("artist-tabs-in-library", "/library/artists", "The artist page's In Library tab."),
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
      "artist-tabs-library-only",
      "/library/artists",
      "The artist page's tabs with no YouTube Music list: Songs, Discography, About.",
    ),
    target: "artist",
    open: (target) => artistTabs(target, null, { online: false }),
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
      "artist-songs-in-library-on",
      "/library/artists",
      "That artist's Songs screen, In Library on.",
    ),
    target: "artist",
    open: (target) => artistInLibrary(target, { on: true, songs: true }),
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
