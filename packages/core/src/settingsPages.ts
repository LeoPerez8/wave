/**
 * Settings is a short list of rows, each opening a page of its own with the
 * settings of one area. Add a page here (its id, the title its row and header
 * show, the route its screen lives at, and its row's glyph), then give it a
 * screen under `app/settings/` and, if it helps, a summary line.
 */

import { en, type Catalogue } from "./catalogueEn.ts";
import { queuedDownloadsSummary, type QueuedDownloadCounts } from "./queuedDownloads.ts";
import type { SpotifySession } from "./spotifyAccount.ts";
import type { WaveSession } from "./waveAccount.ts";
import type { YtSession } from "./ytAccount.ts";

/** Each Settings page, by id. */
export type SettingsPage =
  | "library"
  | "appearance"
  | "touchAndMotion"
  | "layout"
  | "swipeActions"
  | "playback"
  | "history"
  | "followedArtists"
  | "dislikedSongs"
  | "lyricsAndTags"
  | "downloads"
  | "accounts"
  | "developer"
  | "versionHistory"
  | "about";

/**
 * A Settings row's glyph, by name; the app draws each with a Tabler line icon
 * (`settings/SettingsGlyph.tsx`).
 */
export type SettingsIcon =
  | "history"
  | "userCheck"
  | "circleMinus"
  | "books"
  | "palette"
  | "hand"
  | "layout"
  | "swipe"
  | "play"
  | "quote"
  | "download"
  | "user"
  | "code"
  | "versions"
  | "info";

export interface SettingsPageEntry {
  readonly page: SettingsPage;
  /** What its row in Settings and its own header say. */
  readonly title: string;
  /** Where its screen is (also `wave://settings/<…>`). */
  readonly route: `/settings/${string}`;
  /** Its row's glyph, drawn in the secondary text tone. */
  readonly icon: SettingsIcon;
}

/** The pages, in the order Settings lists them. */
export const SETTINGS_PAGES = [
  { page: "library", title: en.settings.pages.library, route: "/settings/library", icon: "books" },
  {
    page: "appearance",
    title: en.settings.pages.appearance,
    route: "/settings/appearance",
    icon: "palette",
  },
  {
    page: "touchAndMotion",
    title: en.settings.pages.touchAndMotion,
    route: "/settings/touch-and-motion",
    icon: "hand",
  },
  { page: "layout", title: en.settings.pages.layout, route: "/settings/layout", icon: "layout" },
  {
    page: "swipeActions",
    title: en.settings.pages.swipeActions,
    route: "/settings/swipe-actions",
    icon: "swipe",
  },
  {
    page: "playback",
    title: en.settings.pages.playback,
    route: "/settings/playback",
    icon: "play",
  },
  {
    page: "history",
    title: en.settings.pages.history,
    route: "/settings/history",
    icon: "history",
  },
  {
    page: "followedArtists",
    title: en.settings.pages.followedArtists,
    route: "/settings/followed-artists",
    icon: "userCheck",
  },
  {
    page: "dislikedSongs",
    title: en.settings.pages.dislikedSongs,
    route: "/settings/disliked-songs",
    icon: "circleMinus",
  },
  {
    page: "lyricsAndTags",
    title: en.settings.pages.lyricsAndTags,
    route: "/settings/lyrics-and-tags",
    icon: "quote",
  },
  {
    page: "downloads",
    title: en.settings.pages.downloads,
    route: "/settings/downloads",
    icon: "download",
  },
  {
    page: "accounts",
    title: en.settings.pages.accounts,
    route: "/settings/accounts",
    icon: "user",
  },
  {
    page: "developer",
    title: en.settings.pages.developer,
    route: "/settings/developer",
    icon: "code",
  },
  {
    page: "versionHistory",
    title: en.settings.pages.versionHistory,
    route: "/settings/version-history",
    icon: "versions",
  },
  // Last; its row carries the running version.
  { page: "about", title: en.settings.pages.about, route: "/settings/about", icon: "info" },
] as const satisfies readonly SettingsPageEntry[];

/** Settings lists Developer only after this phone's title-tap toggle is on. */
export const visibleSettingsPages = (
  developerVisible = false,
  catalogue: Catalogue = en,
): readonly SettingsPageEntry[] =>
  SETTINGS_PAGES.filter(({ page }) => page !== "developer" || developerVisible).map((entry) => ({
    ...entry,
    title: catalogue.settings.pages[entry.page],
  }));

/** A titled group of Settings' root, by id. */
export type SettingsGroup = "listening" | "appearance" | "account";

export interface SettingsGroupEntry {
  /** Its catalog line; null for the untitled group that closes the list (About Wave). */
  readonly heading: string | null;
  readonly pages: readonly SettingsPageEntry[];
}

/**
 * Settings' root, in order: each group and the pages it holds. Version History and Developer
 * aren't here; About Wave lists them (`aboutWavePages`).
 */
const ROOT_GROUPS: readonly {
  readonly group: SettingsGroup | null;
  readonly pages: readonly SettingsPage[];
}[] = [
  {
    group: "listening",
    pages: ["playback", "lyricsAndTags", "downloads", "swipeActions", "dislikedSongs", "history"],
  },
  { group: "appearance", pages: ["appearance", "touchAndMotion", "layout"] },
  { group: "account", pages: ["accounts", "library", "followedArtists"] },
  { group: null, pages: ["about"] },
];

const pageEntry = (page: SettingsPage, catalogue: Catalogue): SettingsPageEntry => {
  const entry = SETTINGS_PAGES.find((candidate) => candidate.page === page);
  if (entry === undefined) throw new Error(`No Settings page ${page}`);
  return { ...entry, title: catalogue.settings.pages[page] };
};

/** Settings' root: Listening, Appearance and Account under their lines, then About Wave. */
export const settingsGroups = (catalogue: Catalogue = en): readonly SettingsGroupEntry[] =>
  ROOT_GROUPS.map(({ group, pages }) => ({
    heading: group === null ? null : catalogue.settings.groups[group],
    pages: pages.map((page) => pageEntry(page, catalogue)),
  }));

/** About Wave's rows: Version History, then Developer once this phone's title-tap toggle is on. */
export const aboutWavePages = (
  developerVisible = false,
  catalogue: Catalogue = en,
): readonly SettingsPageEntry[] =>
  (developerVisible
    ? (["versionHistory", "developer"] as const)
    : (["versionHistory"] as const)
  ).map((page) => pageEntry(page, catalogue));

/**
 * What Settings › Layout opens, by id: a screen and its existing editor.
 */
export type LayoutPage = "home" | "library" | "playlists" | "tabBar" | "nowPlaying";

export interface LayoutPageEntry {
  readonly page: LayoutPage;
  /** What its row on the Layout page says. */
  readonly title: string;
}

/** Layout's editor destinations, in the order the page lists them. */
export const LAYOUT_PAGES = [
  { page: "home", title: en.settings.layoutPages.home },
  { page: "library", title: en.settings.layoutPages.library },
  { page: "playlists", title: en.settings.layoutPages.playlists },
  { page: "tabBar", title: en.settings.layoutPages.tabBar },
  { page: "nowPlaying", title: en.settings.layoutPages.nowPlaying },
] as const satisfies readonly LayoutPageEntry[];

/**
 * The Accounts row's line: the YT Music, Spotify and Wave accounts this phone
 * is signed into, by name (a Wave account without one by its email); null
 * when none is. A session that ended counts as signed out, as its page says.
 */
export const accountsSummary = (
  yt: YtSession,
  wave: WaveSession,
  spotify: SpotifySession = { status: "signedOut" },
): string | null => {
  const parts: string[] = [];
  if (yt.status === "signedIn") parts.push(`YT Music: ${yt.account.name}`);
  if (spotify.status === "signedIn") parts.push(`Spotify: ${spotify.account.name}`);
  if (wave.status === "signedIn") parts.push(`Wave: ${wave.account.name ?? wave.account.email}`);
  return parts.length === 0 ? null : parts.join(" · ");
};

/**
 * The Disliked songs row's line: how many songs are disliked; null with none.
 */
export const dislikedSongsSummary = (count: number, catalogue: Catalogue = en): string | null =>
  count === 0 ? null : catalogue.library.songCount(count);

/**
 * The Downloads row's line: how many songs are on their way while any are
 * ([queued], `queuedDownloadCounts`), then how many songs' downloads failed and
 * wait on its page (`failedDownloadCount`); null while none is either.
 */
export const downloadsSummary = (
  failed: number,
  queued: QueuedDownloadCounts = { downloading: 0, saving: 0, waiting: 0 },
  catalogue: Catalogue = en,
): string | null => {
  const parts = [
    queuedDownloadsSummary(queued, catalogue),
    failed === 0 ? null : catalogue.downloadStatus.failedSongs(failed),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
};
