import type { ArtistTab, ArtistTabEntry } from "@wave/core";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";
import type { ArtistRow } from "@wave/client";

import { useFollowAction } from "./FollowButton";

/** The tab bar's height: a 48dp touch target per tab, its underline inside it. */
const TAB_HEIGHT = CELL * 6;

/** The hero photo's height as a share of the screen's width: the tabs stay on the first screen. */
const HERO_SHARE = 0.84;

/** The scrim's share of the hero, from its foot: the name sits on it. */
const SCRIM_SHARE = 0.55;

/** The underline under the tab on: 3dp, the accent's only mark on the bar. */
const UNDERLINE = 3;

/** The Follow pill's drawn height; its touch target reaches 48dp through slop. */
const PILL_HEIGHT = CELL * 4;
const PILL_SLOP = (48 - PILL_HEIGHT) / 2;

/**
 * The artist page's head photo, square and edge to edge under Back, cropped to its middle, with
 * the artist's name over its foot on a scrim, in the index role at 300 (DESIGN.md › The Light
 * Title Rule). The name is the compact title's mark, so it moves beside Back once the photo has
 * scrolled away. With no photo the square monogram stands in.
 */
export function ArtistHero({ artist }: { artist: ArtistRow }) {
  const { width } = useWindowDimensions();
  const scrim = useThemeColor("scrim");
  const height = Math.round(width * HERO_SHARE);
  return (
    <View style={{ marginHorizontal: -grid.margin, height, overflow: "hidden" }}>
      <View style={{ position: "absolute", top: -(width - height) / 2, left: 0 }}>
        <ArtistImage artist={artist} size={width} large square />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: height * SCRIM_SHARE,
          backgroundImage: [
            {
              type: "linear-gradient",
              direction: "to bottom",
              colorStops: [
                { color: `${scrim}00`, positions: ["0%"] },
                { color: `${scrim}B3`, positions: ["100%"] },
              ],
            },
          ],
        }}
      />
      <View
        style={{ position: "absolute", left: grid.margin, right: grid.margin, bottom: CELL * 2 }}
      >
        <CompactTitleMark>
          <Text
            variant="index"
            weight={300}
            tone="onRecap"
            accessibilityRole="header"
            numberOfLines={2}
          >
            {artist.name}
          </Text>
        </CompactTitleMark>
      </View>
    </View>
  );
}

/**
 * Follow at the end of the artist's count line, as a labelled pill: "Follow", or "Following"
 * once followed. It opens the follow levels card (`useFollowAction`).
 */
export function FollowPill({ artist }: { artist: ArtistRow }) {
  const follow = useFollowAction(artist);
  return (
    <TextButton
      variant="pill"
      tone="primary"
      label={follow.label}
      accessibilityLabel={follow.accessibilityLabel}
      onPress={follow.onPress}
      hitSlop={{ top: PILL_SLOP, bottom: PILL_SLOP }}
      style={{ minHeight: PILL_HEIGHT, paddingHorizontal: CELL * 2 }}
    />
  );
}

/**
 * The tabs under the head: text tabs in subheadline 500, the one on in ink with the accent's
 * underline, the others in the secondary tone, a hairline closing the bar. They scroll sideways
 * when they don't fit (a large font, a long translation); TalkBack reads each as a tab with its
 * selected state. Which tabs show and their labels are Core's (`artistTabItems`).
 */
export function ArtistTabBar({
  tabs,
  current,
  onChange,
}: {
  tabs: readonly ArtistTabEntry[];
  current: ArtistTab;
  onChange: (tab: ArtistTab) => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View className="border-b border-separator" style={{ marginHorizontal: -grid.margin }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={strings.library.artistTabs}
        contentContainerStyle={{ paddingHorizontal: grid.margin - CELL }}
      >
        {tabs.map(({ tab, label }) => {
          const on = tab === current;
          const name = strings.library[label];
          return (
            <TextButton
              key={tab}
              label={name}
              accessibilityLabel={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(tab)}
              style={{ height: TAB_HEIGHT, paddingHorizontal: CELL }}
            >
              <Text variant="subheadline" weight={500} tone={on ? "foreground" : "secondary"}>
                {name}
              </Text>
              {on && (
                <View
                  className="bg-accent"
                  style={{
                    position: "absolute",
                    left: CELL,
                    right: CELL,
                    bottom: 0,
                    height: UNDERLINE,
                    borderTopLeftRadius: UNDERLINE,
                    borderTopRightRadius: UNDERLINE,
                  }}
                />
              )}
            </TextButton>
          );
        })}
      </ScrollView>
    </View>
  );
}
