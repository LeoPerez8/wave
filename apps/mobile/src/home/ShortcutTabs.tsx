import { fullRadius } from "@wave/core";
import { useState, type ReactElement, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";
import { shortcutPages } from "./ShortcutPages";

type List = "artists" | "playlists";

/** A single scroll axis. Swipes cross at the boundary, tab presses recall a page in each list. */
export function ShortcutTabs({
  artists,
  playlists,
  selected,
  onSelect,
  selecting,
  children,
}: {
  artists: readonly ReactElement[];
  playlists: readonly ReactElement[];
  selected: List;
  onSelect: (list: List) => void;
  selecting: boolean;
  children: (content: ReactNode, dots?: ReactNode) => ReactNode;
}) {
  const {
    strings: { home },
  } = useLocalisation();
  const width = useWindowDimensions().width - grid.margin * 2;
  const mixes = shortcutPages(artists, width, "mix");
  const personal = shortcutPages(playlists, width, "playlist");
  const [saved, save] = useState({ artists: 0, playlists: 0 });
  const active = selected === "artists" ? mixes : personal;
  const page = Math.min(saved[selected], active.length - 1);
  const offset = selecting || selected === "artists" ? 0 : mixes.length;
  const index = offset + page;
  const position = useSharedValue(index);
  const labels = { artists: home.artistMixes, playlists: home.yourPlaylists };
  const show = (next: number) => {
    const list = selecting ? selected : next < mixes.length ? "artists" : "playlists";
    const local = !selecting && list === "playlists" ? next - mixes.length : next;
    save((previous) => ({ ...previous, [list]: local }));
    if (list !== selected) onSelect(list);
  };
  const [bounds, measure] = useState({
    artists: { x: 0, width: 0 },
    playlists: { x: 0, width: 0 },
  });
  const boundary = mixes.length - 1;
  const underline = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.max(0, position.get() - boundary));
    const start = bounds.artists;
    const end = bounds.playlists;
    return {
      width: start.width + (end.width - start.width) * progress,
      transform: [{ translateX: start.x + (end.x - start.x) * progress }],
    };
  });
  const tab = (list: List) => (
    <Press
      accessibilityRole="tab"
      haptic="selection"
      accessibilityLabel={labels[list]}
      accessibilityState={{ selected: list === selected }}
      onPress={() => onSelect(list)}
      onLayout={({
        nativeEvent: {
          layout: { x, width },
        },
      }) => measure((prev) => ({ ...prev, [list]: { x, width } }))}
      style={{
        minHeight: CELL * 6,
        paddingVertical: CELL * 1.5,
        flexShrink: 1,
        justifyContent: "center",
      }}
    >
      <Text
        variant="subheadline"
        weight={500}
        tone={list === selected ? "foreground" : "secondary"}
      >
        {labels[list]}
      </Text>
    </Press>
  );
  return (
    <>
      {!selecting && (
        <View
          accessibilityRole="tablist"
          accessibilityLabel={home.mixesAndPlaylists}
          style={{ flexDirection: "row", gap: CELL * 3, marginVertical: -CELL }}
        >
          {tab("artists")}
          {tab("playlists")}
          <Animated.View
            pointerEvents="none"
            className="absolute bg-accent"
            style={[{ bottom: CELL, height: 3, borderRadius: fullRadius(3), left: 0 }, underline]}
          />
        </View>
      )}
      {children(
        <MagicQueueCarousel
          pages={selecting ? active : [...mixes, ...personal]}
          index={index}
          onIndex={show}
          width={width}
          position={position}
        />,
        active.length > 1 && (
          <CarouselPageDots
            count={active.length}
            index={page}
            label={labels[selected]}
            onIndex={(next) => show(offset + next)}
          />
        ),
      )}
    </>
  );
}
