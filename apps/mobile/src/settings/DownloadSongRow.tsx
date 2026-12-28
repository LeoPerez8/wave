import { useReducedMotion } from "@/motion/motionDuration";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useLocalisation } from "@/localisation/localisation";
import { ytSongArtist } from "@wave/core";
import { Image } from "expo-image";
import type { ReactNode } from "react";
import { View, type AccessibilityActionEvent, type AccessibilityActionInfo } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import type { NativeYtSong } from "@/native/waveYtMusic";

const COVER = grid.rowCover;

/**
 * A row's cover: the song's artwork on the fill colour, or the fill colour alone. Not `Artwork`,
 * whose placeholder is an SVG glyph: drawing an SVG shape in each row of this list makes
 * Reanimated re-apply its whole registry on the main thread per layout event (#446).
 */
function DownloadCover({ uri }: { uri: string | undefined }) {
  return (
    <View className="bg-fill" style={{ width: COVER, height: COVER }}>
      {uri !== undefined && (
        <Image
          source={{ uri }}
          // List rows are recycled; the key stops the previous song's artwork flashing.
          recyclingKey={uri}
          style={{ width: COVER, height: COVER }}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

/**
 * A song in Settings › Downloads, queued or failed: its artwork, title and artists, the line
 * that says where it stands, what went wrong when there's [detail], then its buttons
 * ([children], plain `TextButton`s), over a hairline. Only a phase change replaces the status text.
 */
export function DownloadSongRow({
  song,
  covers,
  line,
  detail = null,
  accessibilityActions,
  onAccessibilityAction,
  actionsBelow = false,
  children,
}: {
  song: NativeYtSong;
  /** Whether to show its cover: with YT Music off Wave asks YouTube for nothing. */
  covers: boolean;
  line: string;
  detail?: string | null;
  /** What screen readers can do with the song besides its buttons: Move up / Move down. */
  accessibilityActions?: readonly AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  actionsBelow?: boolean;
  children?: ReactNode;
}) {
  const artist = ytSongArtist(song);
  const {
    strings: { downloadStatus },
  } = useLocalisation();
  const reduced = useReducedMotion();
  // All percentages share one phase. The row subscribes only to the displayed line.
  const phase =
    line === downloadStatus.validating ||
    line === downloadStatus.saving ||
    line === downloadStatus.queued
      ? line
      : "transfer";
  return (
    <View>
      <View className="flex-row items-center py-2" style={{ minHeight: grid.row, gap: CELL * 1.5 }}>
        <DownloadCover uri={covers ? (song.artworkUrl ?? undefined) : undefined} />
        <View
          className="flex-1"
          accessible
          accessibilityLabel={[song.title, artist, line, detail].filter(Boolean).join(", ")}
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={onAccessibilityAction}
        >
          <Text variant="subheadline" weight={500}>
            {song.title}
          </Text>
          <Text numberOfLines={1} variant="footnote" tone="secondary">
            {artist}
          </Text>
          <LayoutAnimationConfig key={song.videoId} skipEntering skipExiting>
            <Animated.View
              key={phase}
              entering={reduced ? undefined : enterContent}
              exiting={reduced ? undefined : leaveContent}
            >
              <Text variant="footnote" tone="secondary">
                {line}
              </Text>
            </Animated.View>
          </LayoutAnimationConfig>
          {detail !== null && (
            <Text numberOfLines={3} variant="footnote" tone="secondary">
              {detail}
            </Text>
          )}
        </View>
        {!actionsBelow && children}
      </View>
      {actionsBelow && children}
      <Hairline />
    </View>
  );
}
