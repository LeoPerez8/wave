import { View } from "react-native";

import { ArtistImage, type ArtistImageSource } from "../ArtistImage";
import { TileCheck, useCheck } from "../CheckCell";
import { CELL, grid } from "../grid";
import { useLocalisation } from "@/localisation/localisation";

import { CardRow, CardTile, CardTitle } from "./CardParts";

/** The artist's circle in a row: 48dp. */
const THUMB = grid.rowCover;

type Props = {
  shortcut?: boolean | undefined;
  /** The artist's name: the title under the circle, or beside it in a row. */
  name: string;
  /** The artist's image: a downloaded photo, else album artwork, else the initial. */
  artist: ArtistImageSource;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
};

/**
 * An artist on a shelf or in a grid: a circle as wide as [size], the name centred under it.
 * In selection mode ([checked] given) a check sits on the circle.
 */
export function ArtistCard({
  shortcut,
  name,
  artist,
  size,
  onPress,
  onLongPress,
  checked,
}: Props & { size: number; checked?: boolean | undefined }) {
  const { strings } = useLocalisation();
  const check = useCheck(checked, name);
  return (
    <CardTile
      shortcut={shortcut ? { title: name } : undefined}
      width={size}
      label={strings.library.artistLabel(name)}
      onPress={onPress}
      onLongPress={onLongPress}
      checked={checked}
    >
      <View>
        <ArtistImage artist={artist} size={size} large />
        {check && <TileCheck check={check} />}
      </View>
      {!shortcut && (
        <View style={{ paddingTop: CELL * 1.5 }}>
          <CardTitle centred>{name}</CardTitle>
        </View>
      )}
    </CardTile>
  );
}

/**
 * An artist in a list: a 48dp circle, the name and optional detail. In selection mode ([checked] given) it leads with a check cell.
 */
export function ArtistCardRow({
  name,
  artist,
  detail,
  spokenDetail,
  onPress,
  onLongPress,
  checked,
}: Props & {
  detail?: string | undefined;
  spokenDetail?: string | undefined;
  checked?: boolean | undefined;
}) {
  const { strings } = useLocalisation();
  return (
    <CardRow
      lead={<ArtistImage artist={artist} size={THUMB} />}
      title={name}
      detail={detail}
      spokenDetail={spokenDetail ?? detail ?? strings.library.artistRow}
      onPress={onPress}
      onLongPress={onLongPress}
      checked={checked}
    />
  );
}
