import { en, type Catalogue } from "./catalogueEn.ts";
import { importedPlaylistName } from "./m3u.ts";
import { magicSessionAccounts, type MagicSession } from "./magicQueue.ts";
import { readUnsearchedTrackId, type PlaylistSong } from "./playlistEntries.ts";
import { parseTrackId, type YtSong } from "./ytMusic.ts";

/**
 * The playlist a Jam is saved as (Save as Playlist on the playing song's card,
 * spec #2118): named "Jam · <names>" in [catalogue]'s language, its accounts
 * in selection order (the owner, whose playlist it is, left out), holding
 * [trackIds] (the queue's songs, played then Up Next) in order. A Library
 * song is kept by id, a streamed one as a YT Music entry with the details
 * [streamed] knows (left out when it knows none), an unsearched one as is.
 */
export const jamPlaylist = <S extends YtSong>(
  session: Pick<MagicSession, "tasteMembers">,
  trackIds: readonly string[],
  streamed: (trackId: string) => S | null,
  catalogue: Catalogue = en,
): { readonly name: string; readonly songs: readonly PlaylistSong<S>[] } => ({
  name: importedPlaylistName(
    catalogue.playbackText.jamPlaylistName(
      magicSessionAccounts(session).map((member) => member.name),
    ),
  ),
  songs: trackIds.flatMap((trackId): PlaylistSong<S>[] => {
    const ref = parseTrackId(trackId);
    if (ref?.kind === "library") return [{ source: "library", trackId: ref.id }];
    if (ref?.kind === "yt") {
      const song = streamed(trackId);
      return song === null ? [] : [{ source: "stream", song }];
    }
    const unsearched = readUnsearchedTrackId(trackId);
    return unsearched === null ? [] : [{ source: "unsearched", song: unsearched }];
  }),
});
