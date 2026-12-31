import { View } from "react-native";

import { fullRadius } from "@wave/core";
import { BODY_SIZE, SUBHEADLINE_SIZE } from "@/components/textVariants";
import { useArtistSource } from "../artistFlight";
import { ArtistImage, type ArtistImageSource } from "../ArtistImage";
import { TileCheck, useCheck } from "../CheckCell";
import { usePassedBy } from "../passedBy";
import { CELL, grid } from "../grid";
import { useLocalisation } from "@/localisation/localisation";

import { CardRow, CardTile, CardTitle } from "./CardParts";

/** The artist's circle in a row: 48dp. */
const THUMB = grid.rowCover;

const AWAY = { opacity: 0 } as const;
const HUGS = { alignSelf: "center", maxWidth: "100%" } as const;

type Props = {
  shortcut?: boolean | undefined;
  /** The artist's name: the title under the circle, or beside it in a row. */
  name: string;
  /** The artist's image: a downloaded photo, else album artwork, else the initial. */
  artist: ArtistImageSource;
  /** The Library artist whose page a tap opens: the portrait and name grow into it. */
  opens?: number | undefined;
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
  opens,
  size,
  onPress,
  onLongPress,
  checked,
}: Props & { size: number; checked?: boolean | undefined }) {
  const { strings } = useLocalisation();
  const passed = usePassedBy(name);
  const check = useCheck(checked, name);
  const { portrait, label, portraitAway, labelAway, fly } = useArtistSource(
    artist,
    checked === undefined ? opens : undefined,
    {
      radius: fullRadius(size),
      size: BODY_SIZE,
    },
  );
  return (
    <CardTile
      shortcut={shortcut ? { title: name } : undefined}
      width={size}
      label={strings.library.artistLabel(name)}
      onPress={() => {
        fly();
        onPress();
      }}
      onLongPress={onLongPress}
      checked={checked}
    >
      <View>
        <View ref={portrait} collapsable={false} style={portraitAway ? AWAY : undefined}>
          <ArtistImage
            artist={passed ? { ...artist, placeholder: true } : artist}
            size={size}
            large
          />
        </View>
        {check && <TileCheck check={check} />}
      </View>
      {!shortcut && (
        <View style={{ paddingTop: CELL * 1.5 }}>
          <View ref={label} collapsable={false} style={[HUGS, labelAway ? AWAY : undefined]}>
            <CardTitle centred>{name}</CardTitle>
          </View>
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
  opens,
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
  const passed = usePassedBy(name);
  const { portrait, label, portraitAway, labelAway, fly } = useArtistSource(
    artist,
    checked === undefined ? opens : undefined,
    {
      radius: fullRadius(THUMB),
      size: SUBHEADLINE_SIZE,
    },
  );
  return (
    <CardRow
      lead={
        <View ref={portrait} collapsable={false} style={portraitAway ? AWAY : undefined}>
          <ArtistImage artist={passed ? { ...artist, placeholder: true } : artist} size={THUMB} />
        </View>
      }
      titleRef={label}
      titleAway={labelAway}
      title={name}
      detail={detail}
      spokenDetail={spokenDetail ?? detail ?? strings.library.artistRow}
      onPress={() => {
        fly();
        onPress();
      }}
      onLongPress={onLongPress}
      checked={checked}
    />
  );
}
