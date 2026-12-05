import { mixSectionOfId, TAB_PATH } from "@wave/core";

/** Where a saved mix link opens: genre mixes now live on Home. */
export const discoverMixDestination = (id: string): string =>
  mixSectionOfId(id) === "genre-mixes"
    ? TAB_PATH.index
    : `/library/discover-mix/${encodeURIComponent(id)}`;
