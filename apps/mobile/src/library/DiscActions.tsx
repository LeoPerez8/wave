import { RADIUS, type QueueContext } from "@wave/core";
import type { AlbumRow, SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { useLocalisation, currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { openOverlay } from "@/overlay/overlay";
import { addToQueue, playNext, playSongs } from "@/playback/actions";

/**
 * Opens the menu of disc [disc] of [album] (#2393), from its head's ⋯ button or a long press on
 * it: the album's menu sheet with Play, Shuffle, Play Next, Add to Queue and Add to Playlist,
 * each on the disc's Library [songs] only (Core's `albumDiscSongs`). Play and Shuffle queue
 * them with the album as the play context, as the album's page does.
 */
export const openDiscActions = (album: AlbumRow, disc: number, songs: readonly SongRow[]): void => {
  if (songs.length === 0) return;
  openOverlay({
    label: currentLocalisation().strings.library.discOfAlbum(disc, album.title),
    anchor: pressedRect(),
    sheet: true,
    keepsContent: true,
    render: (close) => <DiscActionsMenu album={album} disc={disc} songs={songs} close={close} />,
  });
};

function DiscActionsMenu({
  album,
  disc,
  songs,
  close,
}: {
  album: AlbumRow;
  disc: number;
  songs: readonly SongRow[];
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const context: QueueContext = { kind: "album", id: String(album.id) };
  const sheet = menuSheet(
    "album",
    [
      {
        action: "addToPlaylist",
        label: strings.itemActions.labels.addToPlaylist,
        onPress: () => {
          close();
          openAddToPlaylist({
            title: strings.library.discOfAlbum(disc, album.title),
            songs: () =>
              Promise.resolve(
                songs.map((song) => ({ source: "library" as const, trackId: song.id })),
              ),
          });
        },
      },
    ],
    {
      play: {
        run: (shuffle) => {
          close();
          void playSongs(songs, undefined, context, { shuffle });
        },
        shuffleLabel: strings.itemActions.playLabels.shuffle,
        queue: (card) => {
          close();
          void (card === "playNext" ? playNext : addToQueue)(songs);
        },
      },
    },
  );
  return (
    <>
      <CardHeading>
        <Artwork uri={artworkUri(album)} size={CELL * 5} radius={RADIUS.row} />
        <CardHeadingLines title={strings.library.disc(disc)} subtitle={album.title} />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
