import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import { formatDuration, ICON, RADIUS } from "@wave/core";
import type { GeniusLyricsHit } from "@wave/core";
import { joinArtists } from "@wave/core";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { artworkUri } from "@wave/client/artworkUri";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { openMixedSongActions } from "@/songs/mixedSongs";
import { useThemeColor } from "@/theme/useThemeColor";

import { openGeniusHitActions } from "./GeniusHitActions";
import type { LocalLyricsHit } from "./lyricsSearch";

/** Rows stay in place while song results are selected, as Search's other non-song results do. */
const ignore = (): void => undefined;

/** A lyric result row's height: a song row with its matched line under it. */
export const LYRIC_ROW_HEIGHT = grid.row + CELL * 2;

/** A Library or saved streamed song whose lyrics hold the query, its matched words marked. */
export function LyricResultRow({
  hit,
  selecting,
  onPress,
  onPlayFrom,
}: {
  hit: LocalLyricsHit;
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
  const parts: { text: string; highlighted: boolean }[] = [];
  // Leave room for the match even when a long lead-in would push it past the ellipsis.
  // TalkBack still reads the complete line.
  const first = hit.ranges[0]?.start ?? 0;
  let cursor = first > 12 ? hit.line.lastIndexOf(" ", first - 1) + 1 : 0;
  if (cursor > 0) parts.push({ text: "… ", highlighted: false });
  for (const range of hit.ranges) {
    if (range.start > cursor)
      parts.push({ text: hit.line.slice(cursor, range.start), highlighted: false });
    parts.push({ text: hit.line.slice(range.start, range.end), highlighted: true });
    cursor = range.end;
  }
  if (cursor < hit.line.length) parts.push({ text: hit.line.slice(cursor), highlighted: false });
  return (
    // The time is a button of its own beside the row, so TalkBack reaches both.
    <View className="flex-row items-center" style={{ height: LYRIC_ROW_HEIGHT }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${artist}. ${hit.line}`}
        className="flex-1 flex-row items-center"
        style={{ height: LYRIC_ROW_HEIGHT, gap: CELL * 1.5 }}
        onPress={selecting ? ignore : onPress}
        onLongPress={selecting ? ignore : () => openMixedSongActions(song)}
      >
        <Artwork uri={artwork} size={CELL * 5} radius={RADIUS.row} />
        <View className="flex-1">
          <Text numberOfLines={1} variant="body" weight={500}>
            {title}
          </Text>
          <Text numberOfLines={1} variant="footnote" tone="secondary">
            {artist}
          </Text>
          <Text numberOfLines={1} variant="footnote" tone="secondary">
            {parts.map((part, index) => (
              <Text key={index} variant="footnote" tone={part.highlighted ? "accent" : "secondary"}>
                {part.text}
              </Text>
            ))}
          </Text>
        </View>
      </Pressable>
      {hit.timeMs !== null && (
        <LyricTime timeMs={hit.timeMs} selecting={selecting} onPress={onPlayFrom} />
      )}
    </View>
  );
}

/**
 * When the found line is sung, at the row's end: an accent button with a small play glyph, no
 * container, 48dp to touch. While songs are being selected it does nothing and reads graphite.
 */
function LyricTime({
  timeMs,
  selecting,
  onPress,
}: {
  timeMs: number;
  selecting: boolean;
  onPress: (timeMs: number) => void;
}) {
  const { strings } = useLocalisation();
  const time = formatDuration(timeMs);
  return (
    <TextButton
      label={strings.playbackText.playFromLyricTime(time)}
      accessibilityLabel={strings.playbackText.playFromLyricTime(time)}
      disabled={selecting}
      onPress={() => onPress(timeMs)}
      style={{
        height: LYRIC_ROW_HEIGHT,
        paddingLeft: CELL,
        paddingRight: CELL,
        marginRight: -CELL,
      }}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL * 0.5 }}>
          <IconPlayerPlayFilled size={ICON.caption.size} color={color} />
          <Text variant="footnote" weight={500} tabular tone="none" style={{ color }}>
            {time}
          </Text>
        </View>
      )}
    </TextButton>
  );
}

/** A song Genius found by its lyrics; a tap plays it, a long press opens its menu. */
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={strings.playbackText.geniusLyricsResult(hit.title, hit.artist)}
      className="flex-row items-center"
      accessibilityState={{ busy: pending }}
      style={{ height: LYRIC_ROW_HEIGHT, gap: CELL * 1.5 }}
      onPress={selecting ? ignore : onPress}
      onLongPress={selecting ? ignore : () => openGeniusHitActions(hit)}
    >
      <Artwork uri={hit.artworkUrl ?? undefined} size={CELL * 5} radius={RADIUS.row} />
      <View className="flex-1">
        <Text numberOfLines={1} variant="body" weight={500}>
          {hit.title}
        </Text>
        <Text numberOfLines={1} variant="footnote" tone="secondary">
          {hit.artist}
        </Text>
      </View>
      {/* Its song is being looked up (the Library, then YT Music) before it plays. */}
      {pending && <ActivityIndicator size="small" color={tertiary} />}
    </Pressable>
  );
}
