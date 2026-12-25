import { COVERED_PATH } from "@wave/core";

import { currentPath, currentRouteNow, type CurrentRoute } from "@/library/routes";

import { isNowPlayingShown } from "./sheet";

const COVERED: CurrentRoute = { pathname: COVERED_PATH, params: {} };

/**
 * The page you're on, as a song's menu leaves it out of its links: none while Now Playing covers
 * it, so Go to Artist and Go to Album also lead to the page underneath (#2894).
 */
export const pathInSight = (): string => (isNowPlayingShown() ? COVERED_PATH : currentPath());

/** `pathInSight`, with the page's params. */
export const routeInSight = (): CurrentRoute => (isNowPlayingShown() ? COVERED : currentRouteNow());
