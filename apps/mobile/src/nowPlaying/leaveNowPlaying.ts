import { closeNowPlayingForLink, isNowPlayingShown } from "@/nowPlaying/sheet";

/**
 * Runs [navigate], which opens a page. Pages open under Now Playing, so while it shows it leaves
 * as its own links make it leave; else the page would open out of sight.
 */
export const leaveNowPlayingFor = (navigate: () => void): void =>
  isNowPlayingShown() ? closeNowPlayingForLink(navigate) : navigate();
