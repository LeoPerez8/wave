import { ICON, networkSignalHoldsUp, RADIUS } from "@wave/core";
import IconPlayerTrackNextFilled from "@tabler/icons-react-native/IconPlayerTrackNextFilled";
import { memo, useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { Artwork } from "@/catalog/Artwork";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { HELD_UP_SATURATION, miniCover, miniLines } from "@/playback/miniPlayerSong";
import { MINI_ART, MINI_BUTTON, MINI_PLAY } from "@/playback/miniPlayerShape";
import { networkSignalState } from "@/playback/networkSignal";
import { playbackState } from "@/playback/Player";
import { subscribeQueueAndTracks } from "@/playback/playingThumbnail";
import { PlayPauseGlyph } from "@/playback/PlayPauseGlyph";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  useLineCut,
  useMiniCoverCorner,
  useMiniParts,
  useMiniPartStyle,
  useSongDrawn,
} from "./playerMorph";
import type { SharedPart, Rect } from "./playerMorphGeometry";

/** One of the pill's parts, laid out where the pill has it; the motion moves it from there. */
function Copy({ part, at, children }: { part: SharedPart; at: Rect; children: ReactNode }) {
  const style = useMiniPartStyle(part);
  return (
    <Animated.View
      collapsable={false}
      style={[
        {
          position: "absolute",
          left: at.x,
          top: at.y,
          width: at.width,
          height: at.height,
          justifyContent: "center",
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** One of its two lines, whose end gives way to Play while it passes it. */
function Line({ part, at, children }: { part: "title" | "artist"; at: Rect; children: ReactNode }) {
  const { clip, text } = useLineCut(part);
  return (
    <Copy part={part} at={at}>
      <Animated.View style={[{ overflow: "hidden" }, clip]}>
        <Animated.View style={text}>{children}</Animated.View>
      </Animated.View>
    </Copy>
  );
}

/**
 * What the mini player shows, drawn again inside Now Playing's container (#3267): the mini
 * player's own can't leave its pill. The motion lays each on the player's own part and fades it
 * out once that one is there. The mini player hides its contents while these show.
 */
export const MiniCopies = memo(function MiniCopies() {
  const { strings } = useLocalisation();
  const accent = useThemeColor("accent");
  const online = useYtMusicEnabled();
  // Followed while closed too, unlike the player (`closedFollow.ts`): these are what an open
  // shows from its first frame, before a commit, so they are as current as the mini player's.
  const item = useSyncExternalStore(playbackState.subscribe, () => playbackState.get().item);
  const cover = useSyncExternalStore(subscribeQueueAndTracks, () => miniCover(item, online));
  const playing = useSyncExternalStore(
    playbackState.subscribe,
    () => playbackState.get().playWhenReady,
  );
  // One string, so an unchanged pair of lines renders nothing.
  const subtitle = useSyncExternalStore(
    playbackState.subscribe,
    () => miniLines(playbackState.get(), strings).subtitle,
  );
  const heldUp = useSyncExternalStore(networkSignalState.subscribe, () =>
    networkSignalHoldsUp(networkSignalState.get().signal),
  );
  useSongDrawn("copies", item?.id);
  const corner = useMiniCoverCorner();
  const { art, credits, transport } = useMiniParts();
  if (!item || !art || !credits || !transport) return null;
  const line = credits.height / 2;
  const button = { y: transport.y, width: MINI_BUTTON, height: transport.height };
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={StyleSheet.absoluteFill}
    >
      <Copy part="cover" at={art}>
        <Animated.View
          style={[
            { width: MINI_ART, height: MINI_ART, overflow: "hidden" },
            heldUp && { filter: [{ saturate: HELD_UP_SATURATION }] },
            corner,
          ]}
        >
          <Artwork uri={cover} size={MINI_ART} radius={RADIUS.none} />
        </Animated.View>
      </Copy>
      <Line part="title" at={{ ...credits, height: line }}>
        <Text verbatim numberOfLines={1} variant="body" weight={500}>
          {item.title ?? strings.playbackText.unknownTitle}
        </Text>
      </Line>
      <Line part="artist" at={{ ...credits, y: credits.y + line, height: line }}>
        <Text numberOfLines={1} variant="body" tone="secondary">
          {subtitle}
        </Text>
      </Line>
      <Copy part="play" at={{ ...button, x: transport.x }}>
        <View className="items-center">
          <PlayPauseGlyph playing={playing} size={MINI_PLAY} color={accent} />
        </View>
      </Copy>
      <Copy part="next" at={{ ...button, x: transport.x + MINI_BUTTON }}>
        <View className="items-center">
          <IconPlayerTrackNextFilled size={ICON.button.size} color={accent} />
        </View>
      </Copy>
    </View>
  );
});
