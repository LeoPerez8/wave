import { RADIUS } from "@wave/core";
import IconPin from "@tabler/icons-react-native/IconPin";
import IconUsers from "@tabler/icons-react-native/IconUsers";
import { ICON, type Catalogue, type ImportRing } from "@wave/core";
import type { ReactNode } from "react";
import { useColorScheme, View, type PressableProps } from "react-native";

import { FadingCoverRing } from "../CoverRing";
import { CELL, grid } from "../grid";
import { Mosaic } from "../Mosaic";
import { TileCheck, useCheck } from "../CheckCell";
import { usePlaylistSource, type OpensPlaylist } from "../playlistFlight";
import { useLocalisation } from "@/localisation/localisation";
import { MotionMark, usePresences, type Presence } from "@/motion/MotionPresence";
import { FadesUnderNext } from "@/motion/Crossfade";
import type { RestIntent } from "@/motion/restIntent";
import { leavesFrom, type FlightPlaceRef } from "@/motion/flightPlace";
import { useThemeColor } from "@/theme/useThemeColor";
import { BODY_SIZE, SUBHEADLINE_SIZE } from "@/components/textVariants";

import { CAPTION_TOP, CardDetail, CardRow, CardTile, CardTitle, ChangedDot } from "./CardParts";
import { coverTop, ROW_SLEEVES, TILE_SLEEVES } from "./sleeves";

/** The playlist's mosaic in a row: 48dp. */
const THUMB = grid.rowCover;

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
  owner,
  paths,
  size,
  radius,
  small = false,
  sleeves,
  checked,
  ring,
  cover,
  away,
}: {
  /** Where a flight finds the cover, and whether its copy is on its way. */
  cover: FlightPlaceRef | undefined;
  away: boolean;
  /** The playlist's name: a recycled card's next one shows its own at once. */
  owner: string;
  paths: readonly string[];
  size: number;
  radius: number;
  small?: boolean;
  sleeves: boolean;
  checked?: boolean | undefined;
  ring?: ImportRing | null | undefined;
}) {
  const dark = useColorScheme() === "dark";
  const check = useCheck(checked, owner);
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
      <View ref={cover} collapsable={cover === undefined} style={{ opacity: away ? 0 : 1 }}>
        <Mosaic owner={owner} paths={paths} size={size} radius={radius} />
        {check && <TileCheck check={check} />}
        {ring !== undefined && <FadingCoverRing owner={owner} ring={ring} cover={size} />}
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
  /** What [detail] says (a count, a download, an import): another fades in, and its steps don't. */
  detailState?: string | undefined;
  /** Covers from Core's `playlistMosaic` (none, one or four). */
  paths: readonly string[];
  onPress: () => void;
  /** The Library playlist a tap opens: its covers, name and count become the page's. */
  opens?: OpensPlaylist | undefined;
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

type Mark = Presence | undefined;

/**
 * What a playlist is, before its detail line: a pinned one's pin, in the accent, and a
 * collaborative one's people glyph, in the line's colour. Undefined for neither.
 */
const detailGlyphs = (pin: Mark, people: Mark): ReactNode =>
  pin || people ? <DetailGlyphs pin={pin} people={people} /> : undefined;

function DetailGlyphs({ pin, people }: { pin: Mark; people: Mark }) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const glyph = { size: DETAIL_GLYPH, strokeWidth: ICON.menu.stroke };
  return (
    <>
      {pin && (
        <MotionMark key="pin" at={pin} space={DETAIL_GLYPH} gap={CELL / 2}>
          <IconPin {...glyph} color={accent} />
        </MotionMark>
      )}
      {people && (
        <MotionMark key="people" at={people} space={DETAIL_GLYPH} gap={CELL / 2}>
          <IconUsers {...glyph} color={secondary} />
        </MotionMark>
      )}
    </>
  );
}

/** The dot of a playlist another device changed, opening and closing its place in a row's [gap]. */
const changedMark = (dot: Mark, gap: number): ReactNode =>
  dot && (
    <MotionMark at={dot} space={CELL} gap={gap}>
      <ChangedDot />
    </MotionMark>
  );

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
  unavailable,
  name,
  nameMiddle = false,
  label,
  detail,
  detailState,
  paths,
  size,
  onPress,
  opens,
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
  unavailable?: boolean;
}) {
  const { strings } = useLocalisation();
  const said = label ?? strings.library.playlistLabel(name, detail);
  const marks = markLabels({ pinned, changed }, strings);
  const at = usePresences(name, { pinned, collaborative, changed });
  const page = usePlaylistSource(checked === undefined ? opens : undefined, {
    name,
    nameSize: BODY_SIZE,
    count: detailState === "count" ? detail : undefined,
    paths,
    size,
    radius: RADIUS.tile,
  });
  return (
    <CardTile
      shortcut={shortcut === "recent" ? { title: name, detail } : shortcut ? name : undefined}
      unavailable={unavailable}
      verbatim
      width={size}
      label={marks === undefined ? said : `${said}, ${marks}`}
      onPress={() => {
        page.fly();
        onPress();
      }}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
    >
      <StackedMosaic
        owner={name}
        paths={paths}
        size={size}
        radius={RADIUS.tile}
        sleeves={!shortcut && sleeves}
        checked={checked}
        ring={ring}
        cover={opens && page.cover}
        away={page.coverAway}
      />
      {!shortcut && (
        <FadesUnderNext style={{ paddingTop: CAPTION_TOP, paddingRight: nameInset }}>
          <View className="flex-row items-center" style={{ gap: CELL }}>
            <View className="flex-1">
              {leavesFrom(
                opens && page.title,
                page.nameAway,
                <CardTitle verbatim middle={nameMiddle}>
                  {name}
                </CardTitle>,
              )}
            </View>
            {changedMark(at.changed, CELL)}
          </View>
          <CardDetail
            lead={detailGlyphs(at.pinned, at.collaborative)}
            owner={name}
            swapKey={detailState}
            words={opens && page.figure}
            away={page.countAway}
          >
            {detail}
          </CardDetail>
        </FadesUnderNext>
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
  detailState,
  plainDetail = false,
  size = THUMB,
  trail,
  paths,
  onPress,
  opens,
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
  const at = usePresences(name, { pinned, collaborative, changed });
  const page = usePlaylistSource(checked === undefined ? opens : undefined, {
    name,
    nameSize: SUBHEADLINE_SIZE,
    count: detailState === "count" ? detail : undefined,
    paths,
    size,
    radius: RADIUS.badge,
  });
  return (
    <CardRow
      verbatim
      lead={
        <StackedMosaic
          owner={name}
          paths={paths}
          size={size}
          radius={RADIUS.badge}
          small
          sleeves={sleeves}
          ring={ring}
          cover={opens && page.cover}
          away={page.coverAway}
        />
      }
      title={name}
      titleRef={opens && page.title}
      titleAway={page.nameAway}
      detail={detail}
      detailRef={opens && page.figure}
      detailAway={page.countAway}
      detailState={detailState}
      spokenDetail={plainDetail ? detail : strings.library.playlistRow(detail)}
      detailLead={detailGlyphs(at.pinned, at.collaborative)}
      trail={changedMark(at.changed, CELL * 1.5) ?? trail}
      extraLabel={markLabels({ pinned, changed }, strings)}
      onPress={() => {
        page.fly();
        onPress();
      }}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
    />
  );
}
