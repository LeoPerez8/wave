import { readSnapshotSongVideoId } from "@wave/core";
import type { ArtistRow } from "@wave/client";
import type { PlayedAlbum, PlayedArtist } from "@wave/client/db/playedEntities";
import type { Ranked, StatsSong } from "@wave/client/db/statsQueries";

import type { ActionItems, TrackItem } from "../playback/actionTargets.ts";
import {
  albumItem,
  artistItem,
  mixedItemKey,
  mixedTarget,
  onlineAlbumItem,
  type MixedItem,
} from "../playback/mixedItems.ts";

/**
 * Selection in Stats' rankings: each ranking checks its own kind and acts as
 * the Library's lists of that kind do. A song or album played only from YT
 * Music acts as YT Music's does elsewhere; a streamed-only artist has no menu,
 * so it isn't selectable.
 */

/** A song of a ranking or of another of Stats' lists. */
type ListedStatsSong = Pick<Ranked<StatsSong>, "item">;

/** A ranked song as the actions take it: the Library's, or YT Music's, streamed. */
const rankedTrack = ({ item }: ListedStatsSong): TrackItem =>
  item.source === "library" ? { song: item.track } : { ytSong: item.song };

/**
 * A song ranking's bar: the songs' own, in ranking order. A song known only from its plays
 * (Core's `snapshotSongVideoId`) never checks, and is never acted on.
 */
export const rankedSongsTarget = (entries: readonly ListedStatsSong[]): ActionItems => ({
  kind: "track",
  items: entries
    .filter(
      ({ item }) => item.source !== "stream" || readSnapshotSongVideoId(item.song.videoId) === null,
    )
    .map(rankedTrack),
});

/** A ranked album as a selection item: the Library's, or a streamed one. */
const rankedAlbumItem = ({ item }: Ranked<PlayedAlbum>): MixedItem =>
  "online" in item ? onlineAlbumItem(item) : albumItem(item);

/** An album ranking's key, which keeps a Library album and a streamed one apart. */
export const rankedAlbumKey = (entry: Ranked<PlayedAlbum>): string =>
  mixedItemKey(rankedAlbumItem(entry));

/**
 * An album ranking's bar: Library albums get the albums' own; with a streamed
 * album checked, the mixed bar, which reads its songs when an action runs.
 */
export const rankedAlbumsTarget = (entries: readonly Ranked<PlayedAlbum>[]): ActionItems =>
  mixedTarget(entries.map(rankedAlbumItem));

/** A ranked artist the Library has. */
export type RankedLibraryArtist = Ranked<ArtistRow>;

const isLibraryArtist = (entry: Ranked<PlayedArtist>): entry is RankedLibraryArtist =>
  !("online" in entry.item);

/** The artists of a ranking that can be checked: the Library's, in ranking order. */
export const selectableArtists = (
  ranking: readonly Ranked<PlayedArtist>[],
): readonly RankedLibraryArtist[] => ranking.filter(isLibraryArtist);

/** An artist ranking's key. */
export const rankedArtistKey = (entry: Ranked<PlayedArtist>): string =>
  "online" in entry.item ? `online-artist-${entry.item.id}` : mixedItemKey(artistItem(entry.item));

/** An artist ranking's bar: the artists' own. */
export const rankedArtistsTarget = (entries: readonly RankedLibraryArtist[]): ActionItems =>
  mixedTarget(entries.map((entry) => artistItem(entry.item)));
