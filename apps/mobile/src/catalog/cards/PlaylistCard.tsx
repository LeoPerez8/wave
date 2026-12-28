import { fullRadius, RADIUS } from "@wave/core";
import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import IconPin from "@tabler/icons-react-native/IconPin";
import IconUsers from "@tabler/icons-react-native/IconUsers";
import { ICON, type Catalogue, type ImportRing } from "@wave/core";
import type { ReactNode } from "react";
import { useColorScheme, View, type PressableProps } from "react-native";

import { CoverRing } from "../CoverRing";
import { CELL, grid } from "../grid";
import { Mosaic } from "../Mosaic";
import { TileCheck } from "../CheckCell";
import { useLocalisation } from "@/localisation/localisation";
import type { RestIntent } from "@/motion/restIntent";
import { useThemeColor } from "@/theme/useThemeColor";

import { CAPTION_TOP, CardDetail, CardRow, CardTile, CardTitle, ChangedDot } from "./CardParts";
import { coverTop, ROW_SLEEVES, TILE_SLEEVES } from "./sleeves";

/** The playlist's mosaic in a row: 48dp. */
const THUMB = grid.rowCover;
const PLAY_DISC = CELL * 2.5;

/** The room a tile's sleeves take above its cover: two bars, each with its gap. */
export const SLEEVE_ROOM = coverTop({ sleeves: true });

/**
 * A playlist's mosaic with two sleeves behind it, showing as edges above: the
 * nearer one 88% of the cover's width, the farther 76%, each a tone quieter.
 * A row's sleeves are smaller than a tile's, and without [sleeves] the cover
 * shows alone. A tile's [checked] puts a check over the cover's corner, and an
 * importing playlist's [ring] shows over it.
 */
function StackedMosaic({
  paths,
  size,
  radius,
  small = false,
  playBadge = false,
  sleeves,
  checked,
  ring,
}: {
  paths: readonly string[];
  size: number;
  radius: number;
  small?: boolean;
  playBadge?: boolean;
  sleeves: boolean;
  checked?: boolean | undefined;
  ring?: ImportRing | null | undefined;
}) {
  const dark = useColorScheme() === "dark";
  const { edge, gap } = small ? ROW_SLEEVES : TILE_SLEEVES;
  const sleeve = (width: number, top: number, quiet: boolean) => {
    const tone = dark ? (quiet ? "bg-tone-8" : "bg-tone-7") : quiet ? "bg-tone-3" : "bg-tone-4";
    return (
      <View
        className={tone}
        style={{
          position: "absolute",
          top,
          left: (size - width) / 2,
          width,
          height: edge,
          borderTopLeftRadius: edge,
          borderTopRightRadius: edge,
        }}
      />
    );
  };
  return (
    <View style={{ paddingTop: coverTop({ sleeves, small }) }}>
      {sleeves && sleeve(size * 0.76, 0, true)}
      {sleeves && sleeve(size * 0.88, edge + gap, false)}
      <View>
        <Mosaic paths={paths} size={size} radius={radius} />
        {playBadge && checked === undefined && (
          <View
            pointerEvents="none"
            className="absolute items-center justify-center bg-black/75"
            style={{
              right: CELL / 2,
              bottom: CELL / 2,
              width: PLAY_DISC,
              height: PLAY_DISC,
              borderRadius: fullRadius(PLAY_DISC),
            }}
          >
            <IconPlayerPlayFilled color="#ffffff" size={ICON.caption.size} />
          </View>
        )}
        {checked !== undefined && <TileCheck checked={checked} />}
        {ring != null && <CoverRing ring={ring} cover={size} />}
      </View>
    </View>
  );
}

type Props = {
  shortcut?: boolean | "recent" | undefined;
  name: string;
  /** The name cut in the middle, its end kept (`CardTitle`'s `middle`). */
  nameMiddle?: boolean | undefined;
  /** A mix shares this tile's artwork treatment, with its own accessible identity. */
  label?: string | undefined;
  /** The song count: under the name in a tile or row. */
  detail: string;
  /** Covers from Core's `playlistMosaic` (none, one or four). */
  paths: readonly string[];
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** What the finger resting on it starts: the playlist's screen builds (#1603). */
  onIntent?: RestIntent | undefined;
  /** In selection mode, whether it is checked: a check on the cover (tile), a leading check cell (row). */
  checked?: boolean | undefined;
  /** While the playlist imports, the ring over its cover (Core's `importRing`). */
  ring?: ImportRing | null | undefined;
  /** Actions for screen readers beyond a tap and a long press (Move up, Move down). */
  accessibilityActions?: PressableProps["accessibilityActions"];
  onAccessibilityAction?: PressableProps["onAccessibilityAction"];
  /** A collaborative playlist: the people glyph before its detail ("Collaborative · 42 songs"). */
  collaborative?: boolean | undefined;
  /** Pinned to the top of the Playlists list: the pin before its detail. */
  pinned?: boolean | undefined;
  /** Another device changed it since it was last opened here: the dot. */
  changed?: boolean | undefined;
  /** Whether sleeves show above the cover: on Home and in Search, not on the Playlists page. */
  sleeves?: boolean | undefined;
};

/** A detail glyph's size beside the detail line's Footnote. */
const DETAIL_GLYPH = 13;

/**
 * What a playlist is, before its detail line: a pinned one's pin, in the accent, and a
 * collaborative one's people glyph, in the line's colour.
 */
function DetailGlyphs({ pinned, collaborative }: { pinned: boolean; collaborative: boolean }) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const glyph = { size: DETAIL_GLYPH, strokeWidth: ICON.menu.stroke };
  return (
    <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
      {pinned && <IconPin {...glyph} color={accent} />}
      {collaborative && <IconUsers {...glyph} color={secondary} />}
    </View>
  );
}

/** What screen readers say after a playlist's name and count, for its marks; undefined for none. */
const markLabels = (
  { pinned, changed }: { readonly pinned: boolean; readonly changed: boolean },
  strings: Catalogue,
): string | undefined => {
  const said = [
    ...(pinned ? [strings.playlists.pinned] : []),
    ...(changed ? [strings.collaborativePage.changed] : []),
  ];
  return said.length === 0 ? undefined : said.join(", ");
};

/**
 * A playlist on a shelf or in a grid: its mosaic at [size] with sleeves above
 * (unless [sleeves] is false), the name and song count under. [nameInset] keeps the caption clear of what
 * sits over its end (a drag handle).
 */
export function PlaylistCard({
  shortcut,
  playBadge = false,
  unavailable,
  name,
  nameMiddle = false,
  label,
  detail,
  paths,
  size,
  onPress,
  onLongPress,
  onIntent,
  checked,
  ring,
  accessibilityActions,
  onAccessibilityAction,
  sleeves = true,
  nameInset,
  collaborative = false,
  pinned = false,
  changed = false,
}: Props & {
  size: number;
  nameInset?: number | undefined;
  playBadge?: boolean;
  unavailable?: boolean;
}) {
  const { strings } = useLocalisation();
  const said = label ?? strings.library.playlistLabel(name, detail);
  const marks = markLabels({ pinned, changed }, strings);
  return (
    <CardTile
      shortcut={shortcut === "recent" ? { title: name, detail } : shortcut ? name : undefined}
      unavailable={unavailable}
      verbatim
      width={size}
      label={marks === undefined ? said : `${said}, ${marks}`}
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
    >
      <StackedMosaic
        paths={paths}
        size={size}
        radius={RADIUS.tile}
        sleeves={!shortcut && sleeves}
        playBadge={playBadge}
        checked={checked}
        ring={ring}
      />
      {!shortcut && (
        <View style={{ paddingTop: CAPTION_TOP, paddingRight: nameInset }}>
          <View className="flex-row items-center" style={{ gap: CELL }}>
            <View className="flex-1">
              <CardTitle verbatim middle={nameMiddle}>
                {name}
              </CardTitle>
            </View>
            {changed && <ChangedDot />}
          </View>
          <CardDetail
            lead={
              pinned || collaborative ? (
                <DetailGlyphs pinned={pinned} collaborative={collaborative} />
              ) : undefined
            }
          >
            {detail}
          </CardDetail>
        </View>
      )}
    </CardTile>
  );
}

/**
 * A playlist in a list: a mosaic (48dp by default) with 3dp corners and smaller sleeves
 * (unless [sleeves] is false), then the song count.
 */
export function PlaylistCardRow({
  name,
  detail,
  plainDetail = false,
  size = THUMB,
  trail,
  paths,
  onPress,
  onLongPress,
  onIntent,
  checked,
  ring,
  accessibilityActions,
  onAccessibilityAction,
  collaborative = false,
  pinned = false,
  changed = false,
  sleeves = true,
}: Props & { plainDetail?: boolean; size?: number; trail?: ReactNode }) {
  const { strings } = useLocalisation();
  return (
    <CardRow
      verbatim
      lead={
        <StackedMosaic
          paths={paths}
          size={size}
          radius={RADIUS.badge}
          small
          sleeves={sleeves}
          ring={ring}
        />
      }
      title={name}
      detail={detail}
      spokenDetail={plainDetail ? detail : strings.library.playlistRow(detail)}
      detailLead={
        pinned || collaborative ? (
          <DetailGlyphs pinned={pinned} collaborative={collaborative} />
        ) : undefined
      }
      trail={changed ? <ChangedDot /> : trail}
      extraLabel={markLabels({ pinned, changed }, strings)}
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
    />
  );
}
