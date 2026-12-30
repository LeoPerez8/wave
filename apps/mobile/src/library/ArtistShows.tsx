import { MotionSlot } from "@/motion/MotionSlot";
import { useMemo } from "react";
import { Linking, View } from "react-native";

import { Text } from "@/components/Text";
import { TitleHead } from "@/catalog/TitleHead";
import { CELL } from "@/catalog/grid";
import { formatDate, showInStates, type FollowShow } from "@wave/core";
import { useFollow } from "./follows";
import { useShowCards } from "@/home/upcomingShowCards";
import { useFollowedArtistsEnabled } from "@/settings/followedArtists";
import { useFollowCountry, useFollowCountryName } from "@/settings/followCountry";
import { showStates } from "@/settings/showStates";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
/** A shows-level artist's upcoming shows in the owner's country and states, soonest first; none otherwise. */
export function useArtistShows(name: string): readonly FollowShow[] {
  const follow = useFollow(name);
  const enabled = useFollowedArtistsEnabled();
  const country = useFollowCountry();
  const states = showStates.useValue();
  const followed = useMemo(() => (follow === null ? [] : [follow]), [follow]);
  const level = enabled && follow?.level === "shows";
  const shows = useShowCards(followed, country, level);
  return useMemo(
    () =>
      level
        ? shows.filter((show) => show.country === country && showInStates(show, states))
        : NO_SHOWS,
    [level, shows, country, states],
  );
}

const NO_SHOWS: readonly FollowShow[] = [];

/**
 * Shows in <Country>, or in your states with some chosen, a title over [shows] (#1957, `useArtistShows`'): a shows-level artist's
 * upcoming shows, soonest first; absent with none.
 */
export function ArtistShowsList({ shows: visible }: { shows: readonly FollowShow[] }) {
  const countryName = useFollowCountryName();
  const country = useFollowCountry();
  const states = showStates.useValue();
  const inStates = country === "BR" && states.length > 0;
  const { language, strings } = useLocalisation();
  const action = (show: FollowShow) =>
    show.announcement ? strings.upcomingShows.openAnnouncement : strings.shows.tickets;
  return (
    <MotionSlot>
      {visible.length === 0 ? null : (
        <View>
          <TitleHead
            label={inStates ? strings.shows.statesShelf : strings.shows.shelf(countryName)}
            wraps
          />
          <View style={{ gap: CELL * 2 }}>
            {visible.map((show) => (
              <View key={show.id}>
                <Text variant="body">{formatDate(language, new Date(show.startsAt))}</Text>
                <Text variant="footnote" tone="secondary">
                  {show.soldOut && strings.upcomingShows.soldOut + " · "}
                  {show.city}, {show.venue}
                </Text>
                <TextButton
                  label={action(show)}
                  accessibilityLabel={`${action(show)}, ${show.city}, ${show.venue}`}
                  onPress={() => {
                    void Linking.openURL(show.ticketUrl).catch(() => {});
                  }}
                />
              </View>
            ))}
          </View>
        </View>
      )}
    </MotionSlot>
  );
}
