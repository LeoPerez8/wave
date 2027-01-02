import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import {
  disabledTone,
  displayNames,
  formatDuration,
  ICON,
  lyricSnippetStart,
  RADIUS,
} from "@wave/core";
import type { GeniusLyricsHit } from "@wave/core";
import { joinArtists } from "@wave/core";
import { ActivityIndicator, useWindowDimensions, View, type TextStyle } from "react-native";

import { rowIcon } from "@/components/rowIcon";
import { Artwork } from "@/catalog/Artwork";
import { artworkUri } from "@wave/client/artworkUri";
import { CELL, grid, lyricRowHeight, twoLineRowHeight } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { MotionPresence } from "@/motion/MotionPresence";
import { Press } from "@/motion/Press";
import { FOOTNOTE_SIZE } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { openMixedSongActions } from "@/songs/mixedSongs";
import { VersionTitle } from "@/songs/VersionTitle";
import { useThemeColor } from "@/theme/useThemeColor";

import { openGeniusHitActions } from "./GeniusHitActions";
import { playableLineTime } from "./rows";
import type { LocalLyricsHit } from "./lyricsSearch";

const RowPlayerPlayFilled = rowIcon(IconPlayerPlayFilled);

/** Rows stay in place while song results are selected, as Search's other non-song results do. */
const ignore = (): void => undefined;

/** One line of a lyric result's title, in a song row's type. */
const titleLine = (text: string, style?: TextStyle) => (
  <Text verbatim numberOfLines={1} variant="subheadline" weight={500} style={style}>
    {text}
  </Text>
);

/** An Inter character's average width in em, for Footnote text. */
const CHARACTER_WIDTH = 0.52;
/** An Inter tabular figure's width in em, a little over, the colon counted as one. */
const FIGURE_WIDTH = 0.64;

/**
 * The width the time's button takes off the row for [time] at [fontScale]: its leading padding,
 * the play glyph and its gap, and the figures, which grow with the font scale (its trailing
 * padding hangs into the page's margin). Never under the 48dp target less that margin.
 */
const timeWidth = (time: string, fontScale: number): number =>
  Math.max(
    CELL * 5,
    CELL + ICON.caption.size + CELL * 0.5 + time.length * FOOTNOTE_SIZE * fontScale * FIGURE_WIDTH,
  );

/** Android's small activity indicator. */
const SPINNER = 20;

/** The artwork and its gap, before a row's text. */
const LEAD_ROOM = grid.rowCover + CELL * 1.5;

/** The width beside the artwork in a window [width] wide, inside the page's margins. */
const textRoom = (width: number): number => width - CELL * 6 - LEAD_ROOM;

/**
 * How many characters of the found line fit beside the artwork (and the [time], when there is
 * one) in a window [width] wide: the page's margins, the artwork and its gap, and the time's
 * button come off, and one character is spared for the ellipsis's own width.
 */
const snippetBudget = (width: number, fontScale: number, time: string | null): number => {
  const text = textRoom(width) - (time === null ? 0 : timeWidth(time, fontScale));
  return Math.floor(text / (FOOTNOTE_SIZE * fontScale * CHARACTER_WIDTH)) - 1;
};

/** A Library or saved streamed song whose lyrics hold the query, its matched words marked. */
export function LyricResultRow({
  hit,
  lead = false,
  selecting,
  onPress,
  onPlayFrom,
}: {
  hit: LocalLyricsHit;
  /** The large song card directly above already gives the artwork and credit. */
  lead?: boolean;
  /** Song results are being selected: this row takes no taps meanwhile. */
  selecting: boolean;
  /** The row's tap (`tapResultRow`): it plays the song. */
  onPress: () => void;
  /** The time's tap: it plays the song from just before the found line (`playFromLyricLine`). */
  onPlayFrom: (timeMs: number) => void;
}) {
  // What its long press opens the menu of; the tap plays the same song (`lyricSong`).
  const song =
    hit.source === "library"
      ? { source: "library" as const, track: hit.song }
      : { source: "stream" as const, song: hit.song };
  const title = hit.song.title;
  const artist = hit.source === "library" ? hit.song.artist : joinArtists(hit.song.artists);
  const artwork =
    hit.source === "library" ? artworkUri(hit.song) : (hit.song.artworkUrl ?? undefined);
  // The found line's time; none for a Library song without a file here (its tap downloads it).
  const timeMs = playableLineTime(hit);
  const parts: { text: string; highlighted: boolean }[] = [];
  // A long lead-in would push the match past the line's end: the line then starts as late as it
  // must for the match to fit, after "… ". TalkBack still reads the complete line.
  const { language } = useLocalisation();
  const { width, fontScale } = useWindowDimensions();
  let cursor = lyricSnippetStart(
    hit.line,
    hit.ranges,
    snippetBudget(
      lead ? width + LEAD_ROOM : width,
      fontScale,
      timeMs === null ? null : formatDuration(timeMs),
    ),
  );
  if (cursor > 0) parts.push({ text: "… ", highlighted: false });
  for (const range of hit.ranges) {
    if (range.start > cursor)
      parts.push({ text: hit.line.slice(cursor, range.start), highlighted: false });
    parts.push({ text: hit.line.slice(range.start, range.end), highlighted: true });
    cursor = range.end;
  }
  if (cursor < hit.line.length) parts.push({ text: hit.line.slice(cursor), highlighted: false });
  const height = lead
    ? Math.max(CELL * 6, FOOTNOTE_SIZE * fontScale * 1.5)
    : lyricRowHeight(fontScale);
  return (
    // The time is a button of its own beside the row, so TalkBack reaches both.
    <View className="flex-row items-center" style={{ height }}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${displayNames(artist, language)}. ${hit.line}`}
        className="flex-1 flex-row items-center"
        style={{ height, gap: CELL * 1.5 }}
        onPress={selecting ? ignore : onPress}
        onLongPress={selecting ? ignore : () => openMixedSongActions(song)}
      >
        {!lead && <Artwork uri={artwork} size={grid.rowCover} radius={RADIUS.row} />}
        <View className="flex-1">
          {!lead && (
            <>
              <VersionTitle
                title={title}
                fontScale={fontScale}
                room={
                  textRoom(width) -
                  (timeMs === null ? 0 : timeWidth(formatDuration(timeMs), fontScale))
                }
                line={titleLine}
              />
              <Text numberOfLines={1} variant="footnote" tone="secondary">
                {artist}
              </Text>
            </>
          )}
          <Text numberOfLines={1} variant="footnote" tone="secondary">
            {parts.map((part, index) => (
              <Text
                key={index}
                verbatim
                variant="footnote"
                tone={part.highlighted ? "accent" : "secondary"}
              >
                {part.text}
              </Text>
            ))}
          </Text>
        </View>
      </Press>
      {timeMs !== null && (
        <LyricTime timeMs={timeMs} height={height} selecting={selecting} onPress={onPlayFrom} />
      )}
    </View>
  );
}

/**
 * When the found line is sung, at the row's end: an accent button with a small play glyph, no
 * container, 48dp to touch. While songs are being selected it does nothing and takes the
 * disabled tone: graphite words, a lighter glyph, so it reads apart from the accent in light.
 */
function LyricTime({
  timeMs,
  height,
  selecting,
  onPress,
}: {
  timeMs: number;
  /** The row's height, which the button fills so its target is the row's. */
  height: number;
  selecting: boolean;
  onPress: (timeMs: number) => void;
}) {
  const { strings } = useLocalisation();
  const disabledGlyph = useThemeColor(disabledTone("glyph"));
  const time = formatDuration(timeMs);
  // The button draws its own content, so the label is read only as its accessibility label.
  const label = strings.playbackText.playFromLyricTime(time);
  return (
    <TextButton
      label={label}
      accessibilityLabel={label}
      disabled={selecting}
      onPress={() => onPress(timeMs)}
      style={{
        height,
        paddingLeft: CELL,
        paddingRight: CELL,
        marginRight: -CELL,
      }}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL * 0.5 }}>
          <RowPlayerPlayFilled size={ICON.caption.size} color={selecting ? disabledGlyph : color} />
          <Text variant="footnote" weight={500} tabular tone="none" style={{ color }}>
            {time}
          </Text>
        </View>
      )}
    </TextButton>
  );
}

/**
 * A song Genius found by its lyrics; a tap plays it, a long press opens its menu. Genius gives no
 * matched line, so it is as tall as any other song row.
 */
export function GeniusLyricResultRow({
  hit,
  selecting,
  pending,
  onPress,
}: {
  hit: GeniusLyricsHit;
  /** Song results are being selected: this row takes no taps meanwhile. */
  selecting: boolean;
  /** Its song is being looked up after a tap. */
  pending: boolean;
  /** The row's tap (`tapResultRow`): it looks the song up, then plays it. */
  onPress: () => void;
}) {
  const { strings } = useLocalisation();
  const tertiary = useThemeColor("tertiary");
  const { width, fontScale } = useWindowDimensions();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={strings.playbackText.geniusLyricsResult(hit.title, hit.artist)}
      className="flex-row items-center"
      accessibilityState={{ busy: pending }}
      style={{ height: twoLineRowHeight(fontScale), gap: CELL * 1.5 }}
      onPress={selecting ? ignore : onPress}
      onLongPress={selecting ? ignore : () => openGeniusHitActions(hit)}
    >
      <Artwork uri={hit.artworkUrl ?? undefined} size={grid.rowCover} radius={RADIUS.row} />
      <View className="flex-1">
        <VersionTitle
          title={hit.title}
          fontScale={fontScale}
          room={textRoom(width) - (pending ? CELL * 4 : 0)}
          line={titleLine}
        />
        <Text numberOfLines={1} variant="footnote" tone="secondary">
          {hit.artist}
        </Text>
      </View>
      {/* Its song is being looked up (the Library, then YT Music) before it plays. */}
      <MotionPresence shown={pending} owner={hit.id} space={SPINNER} gap={CELL * 1.5}>
        <ActivityIndicator size="small" color={tertiary} />
      </MotionPresence>
    </Press>
  );
}
