import { ArtistImage, type ArtistImageSource } from "./ArtistImage";
import { grid } from "./grid";
import { UnavailableRow } from "./UnavailableRow";

type Props = {
  name: string;
  /** The quiet second line: counts, a path. */
  detail: string;
  /** What a screen reader says for [detail], when it reads badly aloud ("5×"). */
  spokenDetail?: string | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  unavailable?: boolean | undefined;
  /** In a ranking: the entry's rank, shown leading (the top one in ember). */
  rank?: { readonly number: number; readonly top: boolean } | undefined;
  /** An artist row: the artist, whose image leads the row (after the rank). */
  artist?: ArtistImageSource | undefined;
  /**
   * In selection mode, whether the row is checked: it leads with a check cell
   * and reads as a checkbox. Undefined outside selection mode.
   */
  checked?: boolean | undefined;
};

/** The artist circle in a row: a track row's thumbnail size. */
const ARTIST_THUMB = grid.rowCover;
/**
 * An artist or genre in a list: the name over a graphite detail line,
 * at one size like a track row, 56dp so long lists lay out by index. Artists
 * lead with their image.
 */
export function NameRow({
  name,
  detail,
  spokenDetail,
  onPress,
  onLongPress,
  rank,
  artist,
  checked,
  unavailable,
}: Props) {
  return (
    <UnavailableRow
      title={name}
      detail={detail}
      spokenDetail={spokenDetail}
      leading={
        artist !== undefined ? <ArtistImage artist={artist} size={ARTIST_THUMB} /> : undefined
      }
      onPress={onPress}
      onLongPress={onLongPress}
      unavailable={unavailable}
      rank={rank}
      checked={checked}
      centerText
      tabularDetail
    />
  );
}
