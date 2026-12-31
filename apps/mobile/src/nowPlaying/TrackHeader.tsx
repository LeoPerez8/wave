import { RADIUS, spokenWithAdder } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import type { ComponentProps, ComponentRef, ReactNode, Ref } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { FlightEnd } from "@/motion/FlightLayer";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { MemberCircle } from "@/catalog/MemberCircle";
import { Text } from "@/components/Text";
import { BODY_SIZE } from "@/components/textVariants";
import { Press } from "@/motion/Press";
import type { PlaybackState } from "@/playback/Player";
import { useThemeColor } from "@/theme/useThemeColor";

import { TurnedPart } from "./playerMorph";
import { usePlayingAdder } from "./playingAdder";
import { useCoveredSong } from "./useCoveredSong";

type LinePlace = Pick<ComponentProps<typeof FlightEnd>, "radius" | "size" | "colour" | "style">;
/** Under the cover in sight, while it loads. */
const UNSEEN = [StyleSheet.absoluteFill, { opacity: 0 }];
/** Hugs its words, which is what a copy of them lines up with. */
const LINE = { alignSelf: "flex-start", maxWidth: "100%" } as const;

/**
 * What's playing, small: the artwork, title and artist in one row. Tops the
 * Queue and Lyrics views; tapping it returns to the player. The Queue's ([showsAdder]) also
 * shows who added the song before [trailing], in the column of Up Next's adder cells.
 */
export function TrackHeader({
  item: playing,
  onShowPlayer,
  visible,
  trailing,
  showsAdder = false,
  artworkRef,
  flight,
  turns = false,
}: {
  item: NonNullable<PlaybackState["item"]>;
  onShowPlayer: () => void;
  /** In sight: another song then waits for its cover (`useCoveredSong`). */
  visible: boolean;
  trailing?: ReactNode;
  showsAdder?: boolean;
  /** The visible artwork's frame when Lyrics shares selected lines. */
  artworkRef?: Ref<ComponentRef<typeof View>>;
  /** The flight its cover and lines arrive in, from the player. */
  flight?: string;
  /** They arrive as the pages turn, as the Queue's do. */
  turns?: boolean;
}) {
  const { strings, language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const { song, covers, ready } = useCoveredSong(playing, usePlayingAdder(showsAdder), visible);
  const { item, adder } = song;
  const secondary = useThemeColor("secondary");
  // The ends stay through a change of song, which each makes inside itself.
  const part = (name: "cover" | "title" | "artist", place: LinePlace, content: ReactNode) => {
    if (turns)
      return (
        <TurnedPart part={name} style={place.style}>
          {content}
        </TurnedPart>
      );
    return flight === undefined ? (
      <View style={place.style}>{content}</View>
    ) : (
      <FlightEnd flight={flight} part={name} stays {...place}>
        {content}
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
        <View ref={artworkRef} collapsable={artworkRef === undefined}>
          {part(
            "cover",
            { radius: RADIUS.row },
            <View>
              {covers.map(({ key, uri }, at) => (
                // Its view stays when it comes in sight, so the picture isn't attached again.
                <View key={key} collapsable={false} style={at > 0 && UNSEEN}>
                  <Artwork
                    uri={uri}
                    size={grid.row}
                    radius={RADIUS.row}
                    unseen={at > 0}
                    onReady={(loaded) => {
                      if (at > 0 && loaded !== undefined) ready(key);
                    }}
                  />
                </View>
              ))}
            </View>,
          )}
        </View>
        <View className="flex-1">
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
