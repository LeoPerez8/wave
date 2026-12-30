import { ShelfSlot } from "./ShelfSlot";
import { fullRadius, showCardDate, type FollowShow, type FollowedArtist } from "@wave/core";
import { memo, useMemo } from "react";
import { Linking, View, useWindowDimensions } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CoverRow } from "@/catalog/CoverRow";
import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { Text } from "@/components/Text";
import { openFollowedArtist } from "@/library/openFollowedArtist";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { pressedRect } from "@/motion/pressedRect";
import { showMessage } from "@/overlay/alert";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";

import { useHomeFollow } from "./useHomeFollow";

/** A stub's width at the standard font size; it grows with the text. */
const STUB = CELL * 10;
/** The notches cut where the stub tears off. */
const NOTCH = CELL * 2;
const PERFORATION_WIDTH = 2;

/**
 * The tear line between stub and body: a notch cut from each edge and a
 * single dashed line, all in the ground's tone, so the card reads as a ticket.
 */
function Perforation({ at }: { at: number }) {
  const notch = {
    width: NOTCH,
    height: NOTCH,
    borderRadius: fullRadius(NOTCH),
    left: at - NOTCH / 2,
  };
  return (
    <>
      <View
        pointerEvents="none"
        className="absolute bg-background"
        style={{ ...notch, top: -NOTCH / 2 }}
      />
      <View
        pointerEvents="none"
        className="absolute bg-background"
        style={{ ...notch, bottom: -NOTCH / 2 }}
      />
      <View
        pointerEvents="none"
        className="absolute border-background"
        style={{
          left: at - PERFORATION_WIDTH / 2,
          top: NOTCH,
          bottom: NOTCH,
          width: PERFORATION_WIDTH,
          borderLeftWidth: PERFORATION_WIDTH,
          borderStyle: "dashed",
        }}
      />
    </>
  );
}

/**
 * A show as a ticket: a flat field in the fill tone, the date on a stub torn
 * off at a perforation (the day large and light, the month as a catalog line
 * under it, never over it, then weekday and time), then the artist's circle,
 * name, city and venue. No
 * other card is a field, leads with a date or lies on its side, so a show
 * never reads as an album, a mix or a playlist. A tap opens the ticket page;
 * a long press offers Go to Artist and Open Tickets.
 */
const ShowCard = memo(function ShowCard({
  remaining,
  show,
  artist,
  cardWidth,
  stubWidth,
}: {
  remaining: number;
  show: FollowShow;
  artist: FollowedArtist;
  cardWidth: number;
  stubWidth: number;
}) {
  const { language, strings } = useLocalisation();
  const copy = strings.upcomingShows;
  const date = useMemo(() => showCardDate(language, show.startsAt), [language, show.startsAt]);
  const artistImage = useMemo(
    () => ({ name: artist.name, thumbPath: null, artworkPath: null }),
    [artist.name],
  );
  const { openTickets, menu, names, city, hint } = showActions(show, artist, copy);
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={`${names}, ${date.spoken}, ${city}, ${show.venue}${remaining ? ", " + copy.more(remaining) : ""}`}
      accessibilityHint={hint}
      onPress={openTickets}
      onLongPress={menu}
      haptic="selection"
      depth={0.02}
    >
      <View className="flex-1 flex-row overflow-hidden bg-fill" style={{ width: cardWidth }}>
        <View
          className="items-center"
          style={{
            width: stubWidth,
            paddingVertical: CELL * 2,
            paddingHorizontal: CELL,
            gap: CELL / 2,
          }}
        >
          <Text variant="largeTitle" tabular adjustsFontSizeToFit numberOfLines={1}>
            {date.day}
          </Text>
          <CatalogLine>{date.month}</CatalogLine>
          <Text variant="footnote" tone="secondary" className="text-center">
            {date.weekday}
          </Text>
          {date.time !== null && (
            <Text variant="footnote" weight={500} tabular className="text-center">
              {date.time}
            </Text>
          )}
          {remaining > 0 && <Text variant="footnote" weight={500} tabular>{`+${remaining}`}</Text>}
        </View>
        <View className="flex-1" style={{ padding: CELL * 2, gap: CELL }}>
          <ArtistImage artist={artistImage} size={CELL * 5} />
          <View>
            <Text numberOfLines={2} variant="body" weight={500}>
              {names}
            </Text>
            <Text numberOfLines={2} variant="footnote">
              {city}
            </Text>
            <Text numberOfLines={2} variant="footnote" tone="secondary">
              {show.venue}
            </Text>
          </View>
        </View>
        <Perforation at={stubWidth} />
      </View>
    </Press>
  );
});

/** The nearest ticket fills the shelf between the page margins. */
export const showCardWidth = (width: number): number => width - grid.margin * 2;

/**
 * Home's Upcoming Shows: absent until a shows-level artist has a show coming
 * in the country. Its recycled row mounts only the cards in sight and a little
 * ahead (#1487, #1556), and each ticket draws its tear line in a single view (#2175).
 */
export function UpcomingShows({ title }: { title: string }) {
  const { showCards: cards, follows } = useHomeFollow();
  const { width, fontScale } = useWindowDimensions();
  const cardWidth = showCardWidth(width);
  const stubWidth = showStubWidth(fontScale);
  const followsByKey = useMemo(
    () => new Map(follows.map((follow) => [follow.key, follow])),
    [follows],
  );
  const items = useMemo(
    () =>
      cards
        .filter((show) => followsByKey.has(show.artistKey))
        .map((show, index, rows) => {
          const artist = followsByKey.get(show.artistKey);
          return (
            <ShowCard
              remaining={rows.length - index - 1}
              key={show.id}
              show={show}
              artist={artist!}
              cardWidth={cardWidth}
              stubWidth={stubWidth}
            />
          );
        }),
    [cards, followsByKey, cardWidth, stubWidth],
  );
  return (
    <ShelfSlot>
      {items.length > 0 && (
        <TitledSection title={title}>
          <CoverRow recycled tile={cardWidth}>
            {items}
          </CoverRow>
        </TitledSection>
      )}
    </ShelfSlot>
  );
}

export function showActions(
  show: FollowShow,
  artist: FollowedArtist,
  copy: ReturnType<typeof useLocalisation>["strings"]["upcomingShows"],
) {
  const names = show.artistNames ?? artist.name;
  const city = show.soldOut ? copy.soldOut + " · " + show.city : show.city;
  const hint = show.announcement ? copy.opensAnnouncement : copy.opensTickets;
  const openTickets = () => {
    void Linking.openURL(show.ticketUrl).catch(() =>
      showMessage(names, show.announcement ? copy.announcementFailed : copy.openFailed),
    );
  };
  const goToArtist = () => {
    void openFollowedArtist(artist).catch(() => {});
  };
  // The long-press menu's entries, in order: the React overlay and the native host's plan.
  const entries: readonly MenuChoice[] = [
    { action: "goToArtist", label: copy.goToArtist, onPress: goToArtist },
    {
      action: "openTickets",
      label: show.announcement ? copy.openAnnouncement : copy.openTickets,
      onPress: openTickets,
    },
  ];
  const menu = () => {
    openOverlay({
      label: artist.name,
      anchor: pressedRect(),
      render: (close) => (
        <MenuChoices
          cards={[]}
          entries={entries.map((entry) => ({
            ...entry,
            onPress: () => {
              close();
              entry.onPress();
            },
          }))}
        />
      ),
    });
  };
  return { openTickets, entries, menu, names, city, hint };
}

export const showStubWidth = (fontScale: number) => STUB * Math.min(Math.max(1, fontScale), 1.5);
