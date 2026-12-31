import { MOTION_MS, RADIUS, spokenWithAdder } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import type { ComponentProps, ComponentRef, ReactNode, Ref } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  LayoutAnimationConfig,
  withTiming,
  type EntryAnimationsValues,
} from "react-native-reanimated";
import { enterContent } from "@/motion/MotionSlot";
import { FlightEnd } from "@/motion/FlightLayer";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { MemberCircle } from "@/catalog/MemberCircle";
import { Text } from "@/components/Text";
import { BODY_SIZE } from "@/components/textVariants";
import { Press } from "@/motion/Press";
import type { PlaybackState } from "@/playback/Player";
import { useThemeColor } from "@/theme/useThemeColor";

import { headerLines, NextSongEnd } from "./nextSong";
import { TurnedPart } from "./playerMorph";
import { usePlayingAdder } from "./playingAdder";

type LinePlace = Pick<ComponentProps<typeof FlightEnd>, "radius" | "size" | "colour" | "style">;
/** Hugs its words, which is what a copy of them lines up with. */
const LINE = { alignSelf: "flex-start", maxWidth: "100%" } as const;

function rise(frame: EntryAnimationsValues) {
  "worklet";
  const fade = enterContent(frame);
  if (fade.initialValues.opacity === undefined) return fade;
  return {
    initialValues: { opacity: 0, transform: [{ translateY: CELL * 3 }] },
    animations: {
      ...fade.animations,
      transform: [{ translateY: withTiming(0, timingConfig(layoutDuration(MOTION_MS.skipIn))) }],
    },
  };
}

/**
 * What's playing, small: the artwork, title and artist in one row. Tops the
 * Queue and Lyrics views; tapping it returns to the player. The Queue's ([showsAdder]) also
 * shows who added the song before [trailing], in the column of Up Next's adder cells.
 */
export function TrackHeader({
  item,
  onShowPlayer,
  trailing,
  showsAdder = false,
  animateChange,
  artworkRef,
  flight,
  turns = false,
}: {
  item: NonNullable<PlaybackState["item"]>;
  onShowPlayer: () => void;
  trailing?: ReactNode;
  showsAdder?: boolean;
  animateChange?: boolean;
  /** The visible artwork's frame when Lyrics shares selected lines. */
  artworkRef?: Ref<ComponentRef<typeof View>>;
  /** The flight its cover and lines arrive in, from the player. */
  flight?: string;
  /** They arrive as the pages turn, as the Queue's do. */
  turns?: boolean;
}) {
  const { strings, language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const adder = usePlayingAdder(showsAdder);
  const secondary = useThemeColor("secondary");
  // The ends stay through a change of song, which rises inside each of them.
  const part = (name: "cover" | "title" | "artist", place: LinePlace, content: ReactNode) => {
    const changing = (
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={item.id} entering={animateChange ? rise : undefined}>
          {content}
        </Animated.View>
      </LayoutAnimationConfig>
    );
    if (turns)
      return (
        <TurnedPart part={name} style={place.style}>
          <NextSongEnd part={name}>{changing}</NextSongEnd>
        </TurnedPart>
      );
    return flight === undefined ? (
      <View style={place.style}>{changing}</View>
    ) : (
      <FlightEnd flight={flight} part={name} stays {...place}>
        {changing}
      </FlightEnd>
    );
  };
  return (
    <View
      className="flex-row items-center"
      style={{ height: twoLineRowHeight(fontScale) + CELL * 2, gap: CELL }}
    >
      <Press
        accessibilityRole="button"
        accessibilityLabel={spokenWithAdder(strings.playbackText.showPlayer, adder?.name, language)}
        onPress={onShowPlayer}
        haptic="selection"
        depth={0.015}
        className="min-w-0 flex-1 flex-row items-center"
        style={{ gap: CELL * 1.5 }}
      >
        {part(
          "cover",
          { radius: RADIUS.row },
          <View ref={artworkRef} collapsable={artworkRef === undefined}>
            <Artwork uri={item.artworkUri ?? undefined} size={grid.row} radius={RADIUS.row} />
          </View>,
        )}
        <View ref={turns ? headerLines : undefined} className="flex-1">
          {part(
            "title",
            { size: BODY_SIZE, style: LINE },
            <Text verbatim numberOfLines={1} variant="body" weight={500}>
              {item.title ?? strings.playbackText.unknownTitle}
            </Text>,
          )}
          {part(
            "artist",
            { size: BODY_SIZE, colour: secondary, style: LINE },
            <Text numberOfLines={1} variant="body" tone="secondary">
              {item.artist ?? strings.playbackText.unknownArtist}
            </Text>,
          )}
        </View>
      </Press>
      {adder !== undefined && (
        // Up Next's rows have no gap before their X, so the circle takes back the row's gap to sit
        // in the column of theirs.
        <View style={{ marginRight: -CELL }}>
          <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
        </View>
      )}
      {trailing}
    </View>
  );
}
