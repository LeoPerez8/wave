import { madeForYouInPlaylists, madeForYouName, type PlaylistLayout } from "@wave/core";
import { View } from "react-native";

import { PlaylistCard, PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { CELL, grid } from "@/catalog/grid";
import { songCount } from "@/library/TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { menuLongPress } from "@/motion/menuLongPress";

import { smartMosaic, smartPlaylistsShown, useMadeForYou } from "./madeForYou";
import { openSmartPlaylist } from "./routes";
import { openSmartPlaylistActions } from "./SmartPlaylistCards";

/**
 * The smart playlists switched on in Playlists, before the owner's own whatever the sort, in
 * Home's order and the list's layout, each count after a ✦ ("✦ 25 songs"). A tap opens the
 * page, a long press its menu. They aren't arranged, selected or offered in Add to Playlist.
 */
export function SmartInPlaylists({ layout, tile }: { layout: PlaylistLayout; tile: number }) {
  const { strings } = useLocalisation();
  const shown = smartPlaylistsShown.useValue();
  const playlists = madeForYouInPlaylists(useMadeForYou() ?? [], shown);
  if (playlists.length === 0) return null;
  const detail = (count: number) => `${strings.madeForYou.mark} ${songCount(count, strings)}`;
  if (layout === "list")
    return (
      <View>
        {playlists.map((playlist) => (
          <PlaylistCardRow
            key={playlist.id}
            name={madeForYouName(playlist.id, strings)}
            detail={detail(playlist.songs.length)}
            plainDetail
            paths={smartMosaic(playlist.songs)}
            sleeves={false}
            onPress={() => openSmartPlaylist(playlist.id)}
            onLongPress={menuLongPress(() => openSmartPlaylistActions(playlist))}
          />
        ))}
      </View>
    );
  return (
    <View
      className="flex-row flex-wrap"
      style={{ columnGap: grid.gutter, rowGap: CELL * 2, paddingBottom: CELL * 2 }}
    >
      {playlists.map((playlist) => (
        <PlaylistCard
          key={playlist.id}
          name={madeForYouName(playlist.id, strings)}
          detail={detail(playlist.songs.length)}
          paths={smartMosaic(playlist.songs)}
          size={tile}
          nameMiddle
          sleeves={false}
          onPress={() => openSmartPlaylist(playlist.id)}
          onLongPress={menuLongPress(() => openSmartPlaylistActions(playlist))}
        />
      ))}
    </View>
  );
}
