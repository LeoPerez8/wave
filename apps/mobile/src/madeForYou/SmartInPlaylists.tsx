import {
  ICON,
  madeForYouName,
  smartPlaylistsInPlaylists,
  type MadeForYouId,
  type PlaylistLayout,
} from "@wave/core";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { Fragment, type ReactNode } from "react";
import { View } from "react-native";

import { PlaylistCard, PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { Hairline } from "@/catalog/Hairline";
import { CELL, grid } from "@/catalog/grid";
import { songCount } from "@/library/TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { menuLongPress } from "@/motion/menuLongPress";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useThemeColor } from "@/theme/useThemeColor";

import { cardMosaic, useMadeForYou } from "./madeForYou";
import { openSmartPlaylist } from "./routes";
import { openSmartPlaylistActions } from "./SmartPlaylistCards";
import { smartPlaylistsShown } from "./smartPlaylistsShown";

/**
 * The smart playlists shown in Playlists' Smart tab, in Home's order and the
 * list's [layout] (Core's
 * `smartPlaylistsInPlaylists`), each count after a ✦ ("✦ 25 songs"). A tap
 * opens the page (the empty one when it has no songs today), a long press its
 * menu. They aren't arranged, selected, found or offered in Add to Playlist:
 * they aren't the owner's playlists, so while the list [selecting] they do nothing.
 */
export function SmartInPlaylists({
  layout,
  tile,
  selecting,
  empty,
}: {
  layout: PlaylistLayout;
  tile: number;
  selecting: boolean;
  empty?: ReactNode;
}) {
  const { strings } = useLocalisation();
  const secondary = useThemeColor("secondary");
  const shown = smartPlaylistsShown.useValue();
  const ytMusic = useYtMusicEnabled();
  const madeForYou = useMadeForYou();
  const playlists = smartPlaylistsInPlaylists(madeForYou ?? [], shown, ytMusic);
  if (madeForYou === undefined) return null;
  if (playlists.length === 0) return empty ?? null;
  const detail = (count: number) => `${strings.madeForYou.mark} ${songCount(count, strings)}`;
  const open = (id: MadeForYouId) => () => {
    if (!selecting) openSmartPlaylist(id);
  };
  const menu = (id: MadeForYouId) =>
    selecting ? undefined : menuLongPress(() => openSmartPlaylistActions(id));
  if (layout === "list")
    return (
      <View>
        {playlists.map((playlist) => (
          <Fragment key={playlist.id}>
            <PlaylistCardRow
              size={grid.compactCover}
              trail={
                selecting ? undefined : (
                  <IconChevronRight
                    size={ICON.caption.size}
                    color={secondary}
                    strokeWidth={ICON.caption.stroke}
                  />
                )
              }
              name={madeForYouName(playlist.id, strings)}
              detail={detail(playlist.songs.length)}
              plainDetail
              paths={cardMosaic(playlist)}
              sleeves={false}
              onPress={open(playlist.id)}
              onLongPress={menu(playlist.id)}
            />
            <Hairline />
          </Fragment>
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
          // A tile's "Throwbacks · 1 year ago" keeps its step, what tells it from its neighbours.
          nameMiddle
          detail={detail(playlist.songs.length)}
          paths={cardMosaic(playlist)}
          size={tile}
          sleeves={false}
          onPress={open(playlist.id)}
          onLongPress={menu(playlist.id)}
        />
      ))}
    </View>
  );
}
