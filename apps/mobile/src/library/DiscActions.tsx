import { RADIUS, type QueueContext } from "@wave/core";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { useLocalisation, currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { openOverlay } from "@/overlay/overlay";
import { playPage, queueDiscoverSongs } from "@/playback/actions";
import type { ListedSong } from "@/songs/mixedSongs";

/** The album a disc's menu belongs to: its title and cover, and the context its Play plays in. */
export interface DiscAlbum {
  readonly title: string;
  readonly artworkUri: string | undefined;
  readonly context: QueueContext;
}

/**
 * Opens the menu of disc [disc] of [album] (#2393), from its head's ⋯ button or a long press on
 * it: the album's menu sheet with Play, Shuffle, Play Next, Add to Queue and Add to Playlist,
 * each on the disc's [songs] (Core's `albumPageItems`), the Library's files and the rest
 * streamed, whatever the album's source. Play and Shuffle play them with the album as the play
 * context, as the album's page does.
 */
export const openDiscActions = (
  album: DiscAlbum,
  disc: number,
  songs: readonly ListedSong[],
): void => {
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
  album: DiscAlbum;
  disc: number;
  songs: readonly ListedSong[];
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const { context } = album;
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
                songs.map((song) =>
                  song.source === "library"
                    ? { source: "library" as const, trackId: song.track.id }
                    : song,
                ),
              ),
          });
        },
      },
    ],
    {
      play: {
        run: (shuffle) => {
          close();
          void playPage(songs, undefined, context, { shuffle });
        },
        shuffleLabel: strings.itemActions.playLabels.shuffle,
        queue: (card) => {
          close();
          void queueDiscoverSongs(songs, card);
        },
      },
    },
  );
  return (
    <>
      <CardHeading>
        <Artwork uri={album.artworkUri} size={CELL * 5} radius={RADIUS.row} />
        <CardHeadingLines title={strings.library.disc(disc)} subtitle={album.title} />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
