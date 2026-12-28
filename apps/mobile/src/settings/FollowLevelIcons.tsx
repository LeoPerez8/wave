import IconDots from "@tabler/icons-react-native/IconDots";
import { type FollowedArtist, type FollowLevel, ICON } from "@wave/core";
import type { ComponentProps, ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import type { FollowTarget } from "@wave/client/db/follows";
import { setArtistFollow, unfollowWithUndo } from "@/library/follows";
import {
  askShowNotifications,
  showsNotificationsEnabled,
  useShowsAvailability,
} from "@/library/showNotifications";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";

import { useFollowCountryName } from "./followCountry";

/** What the level icons depend on: a signed-in Wave account (shows go through it) and the Country row. */
const useIconOptions = () => {
  const { strings } = useLocalisation();
  const country = useFollowCountryName();
  const showsAvailable = useShowsAvailability() === "available";
  return { showsAvailable, country, strings };
};

/**
 * Follows at [level], asking for notifications before the first shows-level
 * follow. With show notifications off, a toast says so and opens Android's
 * notification settings, as the level card's line and button do.
 */
const pickLevel = (artist: FollowTarget, level: FollowLevel): void => {
  void (async () => {
    if (level === "shows") await askShowNotifications();
    await setArtistFollow(artist, level);
    if (level === "shows" && !showsNotificationsEnabled()) {
      const { strings } = currentLocalisation();
      void showToast(strings.shows.notificationsOff, {
        label: strings.shows.notificationSettings,
        run: () => WaveNative.openShowNotificationSettings?.(),
      });
    }
  })().catch((error) => showError(currentLocalisation().strings.library.couldntFollow, error));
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
  const options = useIconOptions();
  const openActions = () =>
    openOverlay({
      label: artist.name,
      render: (close) => (
        <MenuChoices
          cards={[]}
          entries={[
            {
              action: "follow",
              label: options.strings.shows.newReleases,
              onPress: () => {
                close();
                pickLevel(artist, "releases");
              },
            },
            ...(options.showsAvailable
              ? [
                  {
                    action: "followShows" as const,
                    label: options.strings.shows.newReleasesAndShowsIn(
                      options.country || options.strings.shows.phoneRegion,
                    ),
                    onPress: () => {
                      close();
                      pickLevel(artist, "shows");
                    },
                  },
                ]
              : []),
            ...(follow === null
              ? []
              : [
                  {
                    action: "unfollow" as const,
                    label: options.strings.library.unfollow,
                    destructive: true,
                    onPress: () => {
                      close();
                      void unfollowWithUndo(follow, options.strings.shows.unfollowed(follow.name));
                    },
                  },
                ]),
          ]}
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
            {line !== undefined && (
              <Text variant="footnote" tone="secondary">
                {line}
              </Text>
            )}
          </View>
        </View>
      </TextButton>
      {actions && (
        <IconButton
          icon={IconDots}
          iconSize={ICON.button.size}
          tone="secondary"
          accessibilityLabel={options.strings.library.more}
          onPress={openActions}
        />
      )}
      {trailing}
    </View>
  );
}
