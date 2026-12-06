/**
 * The computer's Library | Online toggle on an album page, an artist page and
 * Search, and the phone's rule for going online in their place (the phone has
 * no toggle: `ytOnlineAllowed`, Use mobile data for YT Music). Online merges in what YouTube Music has; Library goes back to the
 * Library's own content, hiding it with no new request. What each place does
 * with a pick is its own (`stepYtSection`, `ytArtistSectionView`,
 * `ytLibraryAlbumView`); this holds what they share.
 */

/** A segment of the toggle: the Library's own content, or YouTube Music's merged in. */
export type YtPick = "library" | "online";

/**
 * Search online, the one preference behind every Library | Online toggle,
 * chosen by a long press on any of them and listed in Settings: Always
 * opens album and artist pages with Online selected, asking YouTube Music as
 * they open, and has Search ask as you type; Always on Wi-Fi ("wifi") does so
 * off mobile data and is Only on demand on it (`searchOnlineAlways`); Only on
 * demand (the default) asks nothing until Online is tapped, except in
 * integrated views.
 */
export type SearchOnline = "always" | "wifi" | "onDemand";

/** Where Search online is kept, on the phone and the computer alike; each device keeps its own. */
export const SEARCH_ONLINE_SETTING = "settings.searchOnline";

/** The saved preference (what `writeSearchOnline` keeps); Only on demand unless another was chosen. */
export const readSearchOnline = (stored: string | null): SearchOnline =>
  stored === "always" || stored === "wifi" ? stored : "onDemand";

/** What keeps [value] on the phone; null for the default, which keeps nothing. */
export const writeSearchOnline = (value: SearchOnline): string | null =>
  value === "onDemand" ? null : value;

/**
 * Whether views act as Always search online does (the `always` flag of
 * `ytArtistToggle`, `ytLibraryAlbumView`, `stepYtSection`'s `typed` event and
 * the rest): Always on any network, Always on Wi-Fi when the phone isn't
 * [onMobileData], Only on demand never.
 */
export const searchOnlineAlways = (
  preference: SearchOnline,
  { onMobileData }: { readonly onMobileData: boolean },
): boolean => preference === "always" || (preference === "wifi" && !onMobileData);

/**
 * Use mobile data for YT Music, the phone's switch in Settings › Accounts ›
 * YT Music (on, the default, keeps nothing): whether Search, the album and
 * artist pages' YT Music sections and the release-date lookup go online off
 * Wi-Fi. It's kept where Search online was (`SEARCH_ONLINE_SETTING`), so the
 * old choice reads as the switch: Always search online on, Always search on
 * Wi-Fi and Only on demand off. Only on demand, the old default, kept
 * nothing, so it can't be told from a phone that never chose and reads as
 * the new default.
 */
export const readYtMobileData = (stored: string | null): boolean =>
  stored !== "off" && stored !== "wifi" && stored !== "onDemand";

/** What keeps [on] on the phone (`readYtMobileData`); off reads as Only on demand to `readSearchOnline`. */
export const writeYtMobileData = (on: boolean): string | null => (on ? null : "off");

/** Whether YT Music goes online on its own: off mobile data always, on it only with [mobileData] on. */
export const ytOnlineAllowed = (
  mobileData: boolean,
  { onMobileData }: { readonly onMobileData: boolean },
): boolean => !onMobileData || mobileData;

/** Why Search shows nothing online while YT Music is on: no connection, or mobile data off for it. */
export type YtOnlineBlock = "offline" | "mobileData";

/** What keeps Search from asking YT Music now, or null when nothing does (`ytOnlineAllowed`). */
export const ytOnlineBlock = (
  mobileData: boolean,
  network: { readonly online: boolean; readonly onMobileData: boolean },
): YtOnlineBlock | null =>
  !network.online ? "offline" : ytOnlineAllowed(mobileData, network) ? null : "mobileData";

/** Whether the process may look up Library and playlist release dates automatically. */
export const releaseBackgroundAllowed = (
  mobileData: boolean,
  network: { readonly onMobileData: boolean; readonly ytMusic: boolean },
): boolean => network.ytMusic && ytOnlineAllowed(mobileData, network);
