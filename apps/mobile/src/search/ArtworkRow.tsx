import { RADIUS } from "@wave/core";

import { Artwork } from "@/catalog/Artwork";
import { grid } from "@/catalog/grid";
import { UnavailableRow } from "@/catalog/UnavailableRow";

type Props = {
  albumArtist?: string;
  title: string;
  detail: string;
  artworkUri: string | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  unavailable?: boolean | undefined;
  /** In a ranking: the entry's rank, shown leading (the top one in ember). */
  rank?: { readonly number: number; readonly top: boolean } | undefined;
  /**
   * In selection mode, whether the row is checked: it leads with a check cell
   * and reads as a checkbox. Undefined outside selection mode.
   */
  checked?: boolean | undefined;
};

const THUMB = grid.rowCover;
/** An album in search results or a ranking: a track row's thumbnail and two lines, without track cells. */
export function ArtworkRow({
  title,
  albumArtist,
  detail,
  artworkUri,
  onPress,
  onLongPress,
  rank,
  unavailable,
  checked,
}: Props) {
  return (
    <UnavailableRow
      title={title}
      detail={detail}
      leading={
        <Artwork
          identity={albumArtist ? { title, artist: albumArtist, isAlbum: true } : undefined}
          uri={artworkUri}
          size={THUMB}
          radius={RADIUS.row}
        />
      }
      onPress={onPress}
      onLongPress={onLongPress}
      unavailable={unavailable}
      rank={rank}
      checked={checked}
    />
  );
}
