import IconDots from "@tabler/icons-react-native/IconDots";
import {
  type FollowedArtist,
  type FollowLevel,
  followLevelEntries,
  followLevelLabel,
  ICON,
} from "@wave/core";
import { useState, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import type { FollowTarget } from "@wave/client/db/follows";
import { setArtistFollow, unfollowWithUndo } from "@/library/follows";
import { useShowsAvailability } from "@/library/showsAvailability";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionSwap } from "@/motion/MotionSwap";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";

import { useFollowCountryName } from "./followCountry";

/** The line under a name, at font scale 1. */
const LINE = 18;

/** Shows depend on a signed-in Wave account and the Country row. */
const useFollowOptions = () => {
  const { strings } = useLocalisation();
  const country = useFollowCountryName();
  const showsAvailable = useShowsAvailability() === "available";
  return { showsAvailable, country, strings };
};

const pickLevel = (artist: FollowTarget, level: FollowLevel): void => {
  void setArtistFollow(artist, level).catch((error) =>
    showError(currentLocalisation().strings.library.couldntFollow, error),
  );
};

/**
 * One artist on Settings › Followed Artists: photo and name open the artist,
 * then a menu offers the available follow levels and, for a
 * followed artist, Unfollow. [line] and [trailing] let other sections (such
 * as suggestions) add a reason under the name and a control at the end.
 */
export function FollowArtistRow({
  artist,
  image,
  follow,
  onOpen,
  line,
  trailing,
  actions = true,
}: {
  artist: FollowTarget;
  image: ComponentProps<typeof ArtistImage>["artist"];
  /** The artist's follow, or null when the owner doesn't follow them. */
  follow: FollowedArtist | null;
  onOpen: () => void;
  line?: string;
  trailing?: ReactNode;
  actions?: boolean;
}) {
  const options = useFollowOptions();
  const { strings, country } = options;
  const level = follow === null ? null : followLevelLabel(follow.level, strings, country);
  const subtitle = line ?? level;
  // What the line said, for its way out once the artist is unfollowed.
  const [said, setSaid] = useState(subtitle);
  if (subtitle !== null && subtitle !== said) setSaid(subtitle);
  const { fontScale } = useWindowDimensions();
  const openActions = () =>
    openOverlay({
      label: artist.name,
      render: (close) => (
        <MenuChoices
          cards={[]}
          entries={followLevelEntries(follow?.level ?? null, options).map(
            ({ action, checked }) => ({
              action:
                action === "releases" ? "follow" : action === "shows" ? "followShows" : "unfollow",
              label: followLevelLabel(action, strings, country),
              selected: action === "unfollow" ? undefined : checked,
              onPress: () => {
                close();
                if (action !== "unfollow") pickLevel(artist, action);
                else if (follow)
                  void unfollowWithUndo(follow, strings.shows.unfollowed(follow.name));
              },
            }),
          )}
        />
      ),
    });
  return (
    <View
      className="flex-row items-center border-separator"
      style={{
        minHeight: grid.row,
        paddingVertical: CELL / 2,
        borderBottomWidth: StyleSheet.hairlineWidth,
      }}
    >
      <TextButton label={artist.name} tone="primary" className="flex-1" onPress={onOpen}>
        <View className="flex-row items-center" style={{ gap: CELL * 1.5 }}>
          <ArtistImage artist={image} size={CELL * 5} />
          <View className="flex-1">
            <Text numberOfLines={1} variant="subheadline" weight={500}>
              {artist.name}
            </Text>
            <MotionPresence shown={subtitle !== null} owner={artist.name} tall={LINE * fontScale}>
              <MotionSwap swapKey={subtitle ?? said ?? undefined} owner={artist.name} wraps>
                <Text variant="footnote" tone="secondary">
                  {subtitle ?? said}
                </Text>
              </MotionSwap>
            </MotionPresence>
          </View>
        </View>
      </TextButton>
      {actions && (
        <IconButton
          icon={IconDots}
          iconSize={ICON.button.size}
          tone="secondary"
          accessibilityLabel={strings.library.followState(artist.name, level)}
          opensMenu
          onPress={openActions}
        />
      )}
      {trailing}
    </View>
  );
}
