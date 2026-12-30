import { RADIUS } from "@wave/core";
import { View } from "react-native";

import { Artwork } from "../Artwork";
import { TileCheck } from "../CheckCell";
import { grid } from "../grid";
import { useLocalisation } from "@/localisation/localisation";
import type { RestIntent } from "@/motion/restIntent";

import { CAPTION_TOP, CardDetail, CardRow, CardTile, CardTitle } from "./CardParts";

/** The album's cover in a row: 48dp, 4dp corners. */
const THUMB = grid.rowCover;

type Props = {
  shortcut?: boolean | undefined;
  title: string;
  /** The album's artist, the line under the title. */
  artist: string;
  /** What takes the artist's place while the album downloads: "Downloading · N of M". */
  line?: string | null | undefined;
  /** File URI of the cached artwork; absent when there is none. */
  artworkUri?: string | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** What the finger resting on it starts: the album's screen builds (#1603). */
  onIntent?: RestIntent | undefined;
  /** In selection mode, whether it is checked: a check on the cover (tile), a leading check cell (row). */
  checked?: boolean | undefined;
  sharedTransitionTag?: string | undefined;
};

/** An album on a shelf or in a grid: a square cover at [size], 6dp corners, the title and artist under it. */
export function AlbumCard({
  shortcut,
  title,
  artist,
  line,
  artworkUri,
  size,
  captionTop = CAPTION_TOP,
  onPress,
  onLongPress,
  onIntent,
  checked,
  sharedTransitionTag,
}: Props & {
  size: number;
  /** Space between the cover and the caption: `CAPTION_TOP` unless given (the Library's compact shelf). */
  captionTop?: number | undefined;
}) {
  const { strings } = useLocalisation();
  return (
    <CardTile
      shortcut={shortcut ? { title, detail: line ?? artist } : undefined}
      width={size}
      label={[strings.library.albumLabel(title, artist), line].filter(Boolean).join(", ")}
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
    >
      <View>
        <Artwork
          identity={{ title, artist, isAlbum: true }}
          uri={artworkUri}
          size={size}
          radius={RADIUS.tile}
          sharedTransitionTag={sharedTransitionTag}
        />
        {checked !== undefined && <TileCheck checked={checked} />}
      </View>
      {!shortcut && (
        <View style={{ paddingTop: captionTop }}>
          <CardTitle>{title}</CardTitle>
          <CardDetail>{line ?? artist}</CardDetail>
        </View>
      )}
    </CardTile>
  );
}

/**
 * An album in a list: its cover at 48dp with 4dp corners, then the artist credit,
 * or [line] alone while the album downloads.
 */
export function AlbumCardRow({
  title,
  artist,
  line,
  artworkUri,
  onPress,
  onLongPress,
  onIntent,
  checked,
}: Props) {
  const { strings } = useLocalisation();
  return (
    <CardRow
      lead={
        <Artwork
          identity={{ title, artist, isAlbum: true }}
          uri={artworkUri}
          size={THUMB}
          radius={RADIUS.row}
        />
      }
      title={title}
      detail={line ?? artist}
      spokenDetail={line ?? strings.library.albumRow(artist)}
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
    />
  );
}
