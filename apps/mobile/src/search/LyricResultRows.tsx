import { RADIUS } from "@wave/core";
import type { GeniusLyricsHit } from "@wave/core";
import { joinArtists } from "@wave/core";
import {
  ActivityIndicator,
  Pressable,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { artworkUri } from "@wave/client/artworkUri";
import { CELL, lyricRowHeight } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { openMixedSongActions } from "@/songs/mixedSongs";
import { VersionTitle } from "@/songs/VersionTitle";
import { useThemeColor } from "@/theme/useThemeColor";

import { openGeniusHitActions } from "./GeniusHitActions";
import type { LocalLyricsHit } from "./lyricsSearch";

/** Rows stay in place while song results are selected, as Search's other non-song results do. */
const ignore = (): void => undefined;

/** One line of a lyric result's title, in a song row's type. */
const titleLine = (text: string, style?: TextStyle) => (
  <Text numberOfLines={1} variant="body" weight={500} style={style}>
    {text}
  </Text>
);

/** A Library or saved streamed song whose lyrics hold the query, its matched words marked. */
export function LyricResultRow({
  hit,
  selecting,
  onPress,
}: {
  hit: LocalLyricsHit;
  /** Song results are being selected: this row takes no taps meanwhile. */
  selecting: boolean;
  /** The row's tap (`tapResultRow`): it plays the song. */
  onPress: () => void;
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
  let cursor = 0;
  for (const range of hit.ranges) {
    if (range.start > cursor)
      parts.push({ text: hit.line.slice(cursor, range.start), highlighted: false });
    parts.push({ text: hit.line.slice(range.start, range.end), highlighted: true });
    cursor = range.end;
  }
  if (cursor < hit.line.length) parts.push({ text: hit.line.slice(cursor), highlighted: false });
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${artist}. ${hit.line}`}
      className="flex-row items-center"
      style={{ height: lyricRowHeight(fontScale), gap: CELL * 1.5 }}
      onPress={selecting ? ignore : onPress}
      onLongPress={selecting ? ignore : () => openMixedSongActions(song)}
    >
      <Artwork uri={artwork} size={CELL * 5} radius={RADIUS.row} />
      <View className="flex-1">
        <VersionTitle title={title} line={titleLine} />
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
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={strings.playbackText.geniusLyricsResult(hit.title, hit.artist)}
      className="flex-row items-center"
      accessibilityState={{ busy: pending }}
      style={{ height: lyricRowHeight(fontScale), gap: CELL * 1.5 }}
      onPress={selecting ? ignore : onPress}
      onLongPress={selecting ? ignore : () => openGeniusHitActions(hit)}
    >
      <Artwork uri={hit.artworkUrl ?? undefined} size={CELL * 5} radius={RADIUS.row} />
      <View className="flex-1">
        <VersionTitle title={hit.title} line={titleLine} />
        <Text numberOfLines={1} variant="footnote" tone="secondary">
          {hit.artist}
        </Text>
      </View>
      {/* Its song is being looked up (the Library, then YT Music) before it plays. */}
      {pending && <ActivityIndicator size="small" color={tertiary} />}
    </Pressable>
  );
}
