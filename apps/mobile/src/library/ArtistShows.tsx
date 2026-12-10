import { useMemo } from "react";
import { Linking, View } from "react-native";

import { Text } from "@/components/Text";
import { TitleHead } from "@/catalog/TitleHead";
import { CELL } from "@/catalog/grid";
import { formatDate, type FollowShow } from "@wave/core";
import { useFollow } from "./follows";
import { useShowCards } from "@/home/upcomingShowCards";
import { useFollowedArtistsEnabled } from "@/settings/followedArtists";
import { currentFollowCountry, useFollowCountryName } from "@/settings/followCountry";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
/** A shows-level artist's upcoming shows in the owner's country, soonest first; none otherwise. */
export function useArtistShows(name: string): readonly FollowShow[] {
  const follow = useFollow(name);
  const enabled = useFollowedArtistsEnabled();
  const country = currentFollowCountry();
  const followed = useMemo(() => (follow === null ? [] : [follow]), [follow]);
  const level = enabled && follow?.level === "shows";
  const shows = useShowCards(followed, country, level);
  return useMemo(
    () => (level ? shows.filter((show) => show.country === country) : NO_SHOWS),
    [level, shows, country],
  );
}

const NO_SHOWS: readonly FollowShow[] = [];

/** Shows in <Country>, a title over its shows (#1957): a shows-level artist's upcoming shows, soonest first; absent with none. */
export function ArtistShows({ name }: { name: string }) {
  return <ArtistShowsList shows={useArtistShows(name)} />;
}

/** Shows in <Country> over [shows] (`useArtistShows`'); absent with none. */
export function ArtistShowsList({ shows: visible }: { shows: readonly FollowShow[] }) {
  const countryName = useFollowCountryName();
  const { language, strings } = useLocalisation();
  if (visible.length === 0) return null;
  return (
    <View>
      <TitleHead label={strings.shows.shelf(countryName)} wraps />
      <View style={{ gap: CELL * 2 }}>
        {visible.map((show) => (
          <View key={show.id}>
            <Text variant="body">{formatDate(language, new Date(show.startsAt))}</Text>
            <Text variant="footnote" tone="secondary">
              {show.city}, {show.venue}
            </Text>
            <TextButton
              label={strings.shows.tickets}
              accessibilityLabel={`${strings.shows.tickets}, ${show.city}, ${show.venue}`}
              onPress={() => {
                void Linking.openURL(show.ticketUrl).catch(() => {});
              }}
            />
          </View>
        ))}
      </View>
    </View>
  );
}
