import { artworkUri } from "@wave/client/artworkUri";

import type { StatsSong } from "./Stats";

/** The cover of a ranked song at a row's size. */
export const statsSongCover = (item: StatsSong): string | undefined =>
  item.source === "library"
    ? artworkUri(item.track, "thumbnail")
    : (item.song.artworkUrl ?? undefined);
