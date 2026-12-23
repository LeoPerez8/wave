import { en, type Catalogue } from "./catalogueEn.ts";
import { importedPlaylistName } from "./m3u.ts";
import { magicSessionAccounts, type MagicSession } from "./magicQueue.ts";
import type { PlaylistSong } from "./playlistEntries.ts";
import { queuedPlaylistSongs } from "./queuePlaylist.ts";
import type { YtSong } from "./ytMusic.ts";

/**
 * The playlist a Jam is saved as (Save as Playlist on the playing song's card,
 * spec #2118): named "Jam · <names>" in [catalogue]'s language, its accounts
 * in selection order (the owner, whose playlist it is, left out), holding
 * [trackIds] (the queue's songs, played then Up Next) in order
 * (`queuedPlaylistSongs`).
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
  songs: queuedPlaylistSongs(trackIds, streamed),
});
