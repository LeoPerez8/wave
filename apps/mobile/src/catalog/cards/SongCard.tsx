import { fullRadius, ICON, RADIUS } from "@wave/core";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { Platform, View } from "react-native";

import { rowIcon } from "@/components/rowIcon";
import { Text } from "@/components/Text";
import { FadesUnderNext } from "@/motion/Crossfade";
import { useThemeColor } from "@/theme/useThemeColor";

import type { CoverIdentity } from "../songArtwork";
import { Artwork } from "../Artwork";
import { TileCheck, useCheck } from "../CheckCell";
import { CELL } from "../grid";
import { useLocalisation } from "@/localisation/localisation";

import { CAPTION_TOP, CardDetail, CardTile, CardTitle } from "./CardParts";

const RowPlayerPlay = rowIcon(IconPlayerPlay);

/**
 * A song tile's cover with a play disc (song rows have none) on its bottom-right corner: the disc is
 * the ground at 82% opacity, with an outline play icon at half its size.
 * `disc` is its width; `inset` how far its right and bottom edges sit in from
 * the cover's (negative: they overhang it). `radius` is the cover's corner: a row's or a tile's.
 */
function SongCover({
  uri,
  identity,
  size,
  disc,
  inset,
  radius,
}: {
  identity: CoverIdentity;
  uri?: string | undefined;
  size: number;
  disc: number;
  inset: number;
  radius: number;
}) {
  const foreground = useThemeColor("foreground");
  return (
    <View style={{ width: size, height: size }}>
      <Artwork identity={identity} uri={uri} size={size} radius={radius} />
      <View
        className="items-center justify-center"
        style={{ position: "absolute", width: disc, height: disc, right: inset, bottom: inset }}
      >
        <View
          className="bg-background"
          style={{
            position: "absolute",
            width: disc,
            height: disc,
            borderRadius: fullRadius(disc),
            opacity: 0.82,
          }}
        />
        <RowPlayerPlay size={disc / 2} color={foreground} strokeWidth={ICON.button.stroke} />
      </View>
    </View>
  );
}

/** A song on a shelf: a 104dp cover (about two thirds of an album's), its disc 8dp in from the corner. */
const TILE = { size: CELL * 13, disc: CELL * 3.5, inset: CELL } as const;

type Props = {
  shortcut?: boolean | undefined;
  /** Home grid: compact limits the title to one line, as in Magic Queue. */
  overlay?: boolean | "compact";
  /** A short drag in a pager must not start playback. */
  cancelOnDrag?: boolean | undefined;
  title: string;
  /** The line under the title, the artist credit unless the caller says otherwise. */
  artist: string;
  identity?: CoverIdentity | undefined;
  artworkUri?: string | undefined;
  /** The tile's width, a grid's column; the 104dp shelf tile by default. The disc and inset scale with it. */
  size?: number | undefined;
  /** Space between the cover and the caption: `CAPTION_TOP` unless given (the Library's compact shelf). */
  captionTop?: number | undefined;
  /** Read out instead of "<title>, song by <artist>" (a tile whose tap does something more particular). */
  label?: string | undefined;
  /** Its song can't play now (a streamed one with YT Music off): dimmed, read as disabled. */
  unavailable?: boolean | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** In selection mode, the tile checks this song instead of playing it. */
  checked?: boolean | undefined;
};

/** A song on a shelf or in a grid: its play-disc cover, the title and artist under it. */
export function SongCard({
  shortcut,
  title,
  artist,
  artworkUri,
  identity,
  size = TILE.size,
  captionTop = CAPTION_TOP,
  overlay = false,
  cancelOnDrag,
  label,
  unavailable,
  onPress,
  onLongPress,
  checked,
}: Props) {
  const { strings } = useLocalisation();
  const check = useCheck(checked, `${title} ${artist}`);
  const scale = size / TILE.size;
  return (
    <CardTile
      cancelOnDrag={cancelOnDrag}
      shortcut={shortcut ? { title, detail: artist } : undefined}
      width={size}
      unavailable={unavailable}
      label={label ?? strings.library.songLabel(title, artist)}
      onPress={onPress}
      onLongPress={onLongPress}
      checked={checked}
    >
      {overlay ? (
        <GridCover
          titleLines={overlay === "compact" ? 1 : 2}
          size={size}
          title={title}
          artist={artist}
          artworkUri={artworkUri}
          identity={identity}
        />
      ) : (
        <SongCover
          identity={identity ?? { title, artist }}
          uri={artworkUri}
          size={size}
          disc={TILE.disc * scale}
          inset={TILE.inset * scale}
          radius={RADIUS.tile}
        />
      )}
      {check && <TileCheck check={check} />}
      {!overlay && !shortcut && (
        <FadesUnderNext style={{ paddingTop: captionTop }}>
          <CardTitle verbatim>{title}</CardTitle>
          <CardDetail>{artist}</CardDetail>
        </FadesUnderNext>
      )}
    </CardTile>
  );
}

const shade =
  "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.72) 40%, rgba(0,0,0,0.94) 100%)";
const scrim =
  Platform.OS === "web" ? { backgroundImage: shade } : { experimental_backgroundImage: shade };

/** A full-width scrim follows the caption when text size or title length grows. */
function GridCover({
  titleLines,
  size,
  title,
  artist,
  artworkUri,
  identity,
}: Pick<Props, "title" | "artist" | "artworkUri" | "identity"> & {
  size: number;
  titleLines: 1 | 2;
}) {
  return (
    <View style={{ width: size, height: size, borderRadius: RADIUS.tile, overflow: "hidden" }}>
      <Artwork
        identity={identity ?? { title, artist }}
        uri={artworkUri}
        size={size}
        radius={RADIUS.tile}
      />
      <View
        style={{
          ...scrim,
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: 6,
          paddingBottom: 6,
          paddingTop: CELL * 3,
        }}
      >
        <FadesUnderNext>
          <Text
            variant="caption"
            tone="none"
            weight={600}
            numberOfLines={titleLines}
            ellipsizeMode="tail"
            verbatim
            style={{ color: "#fff" }}
          >
            {title}
          </Text>
          <Text
            variant="caption"
            tone="none"
            numberOfLines={1}
            ellipsizeMode="tail"
            weight={500}
            style={{ color: "#ddd" }}
          >
            {artist}
          </Text>
        </FadesUnderNext>
      </View>
    </View>
  );
}
