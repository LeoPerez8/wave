import { useThemeColor } from "@/theme/useThemeColor";
import { ShelfSlot } from "./ShelfSlot";
import { contrastRatio, showCardDate, type FollowShow, type FollowedArtist } from "@wave/core";
import { memo, useMemo, useRef } from "react";
import { Linking, View, useWindowDimensions } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { Barcode, Perforation } from "./TicketPrint";
import { ShowStack } from "./ShowStack";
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
/** A fixed date strip beside the artist portrait. */
const ShowCard = memo(function ShowCard({
  imageUrl,
  remaining,
  show,
  artist,
  cardWidth,
  stubWidth,
}: {
  imageUrl?: string | undefined;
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
    () => ({ name: artist.name, imageUrl, thumbPath: null, artworkPath: null }),
    [artist.name, imageUrl],
  );
  const ground = useThemeColor("background");
  const dark = contrastRatio(ground, "#ffffff") > contrastRatio(ground, "#000000");
  const paper = dark ? "#1c1c1e" : "#fafafa";
  const ink = { color: dark ? "#f5f5f5" : "#19191b" };
  const muted = { color: dark ? "#b9b9bd" : "#535357" };
  const portrait = cardWidth - stubWidth - 17;
  const serial = show.startsAt.slice(0, 10).replaceAll("-", "").slice(2);
  const touchX = useRef<number | null>(null);
  const { openTickets, menu } = showActions(show, artist, copy);
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={`${artist.name}, ${date.spoken}, ${show.city}, ${show.venue}${remaining ? ", " + copy.more(remaining) : ""}`}
      accessibilityHint={copy.opensTickets}
      onPressIn={(event) => {
        touchX.current = event.nativeEvent.pageX;
      }}
      onPress={(event) => {
        const x = touchX.current;
        touchX.current = null;
        if (x !== null && Math.abs(event.nativeEvent.pageX - x) > 8) return;
        openTickets();
      }}
      onLongPress={menu}
      haptic="selection"
      depth={0.02}
    >
      <View
        pointerEvents="none"
        className="flex-row overflow-hidden"
        style={{
          width: cardWidth,
          borderRadius: 16,
          borderWidth: 1,
          backgroundColor: paper,
          borderColor: dark ? "#39393c" : "#dddddf",
        }}
      >
        <View
          className="flex-1 justify-between"
          style={{ paddingTop: 7, paddingLeft: 7, paddingRight: 8 }}
        >
          <View
            className="overflow-hidden"
            style={{ height: ((cardWidth * 250) / 460) * 0.78 - 8, borderRadius: 8 }}
          >
            <ArtistImage artist={artistImage} large square size={portrait} />
          </View>
          <View
            className="flex-row items-center justify-between"
            style={{ paddingHorizontal: 6, minHeight: ((cardWidth * 250) / 460) * 0.22, gap: 5 }}
          >
            <View className="flex-1">
              <Text numberOfLines={2} variant="body" weight={600} tone="none" style={ink}>
                {artist.name}
              </Text>
            </View>
            <Text variant="caption" weight={500} tone="none" style={muted} tabular>
              {date.day} {date.month}
            </Text>
          </View>
        </View>
        <View
          className="justify-between"
          style={{
            width: stubWidth,
            paddingHorizontal: stubWidth * 0.12,
            paddingVertical: 17,
            gap: 10,
          }}
        >
          <View style={{ gap: 3 }}>
            <Text
              tone="none"
              style={ink}
              variant={show.city.length > 12 ? "caption" : "subheadline"}
              weight={500}
              numberOfLines={2}
            >
              {show.city}
            </Text>
            <Text variant="footnote" tone="none" style={muted} numberOfLines={2}>
              {show.venue}
            </Text>
            <Text variant="caption" weight={500} tone="none" style={muted}>
              {date.weekday}
              {date.time ? " \u00b7 " + date.time : ""}
            </Text>
          </View>
          <View style={{ gap: 5 }}>
            <Barcode color={ink.color} />
            <Text
              variant="caption"
              weight={500}
              tabular
              tone="none"
              className="text-center"
              style={{ ...muted, letterSpacing: 3 }}
            >
              {serial}
            </Text>
          </View>
        </View>
        <Perforation at={cardWidth - stubWidth - 2} />
      </View>
    </Press>
  );
});

/** The nearest ticket fills the shelf between the page margins. */
export const showCardWidth = (width: number): number => width - grid.margin * 2;

export function UpcomingShows({ title }: { title: string }) {
  const { showCards: cards, follows } = useHomeFollow();
  return <ShowShelf title={title} cards={cards} follows={follows} />;
}
export function ShowShelf({
  title,
  cards,
  follows,
  imageUrl,
}: {
  title: string;
  cards: readonly FollowShow[];
  follows: readonly FollowedArtist[];
  imageUrl?: string;
}) {
  const { width, fontScale } = useWindowDimensions();
  const cardWidth = showCardWidth(width);
  const stubWidth = Math.round(((cardWidth * 150) / 460) * Math.min(1.25, Math.max(1, fontScale)));
  const followsByKey = useMemo(
    () => new Map(follows.map((follow) => [follow.key, follow])),
    [follows],
  );
  const items = useMemo(
    () =>
      cards
        .filter((show) => followsByKey.has(show.artistKey))
        .map((show, _index, rows) => {
          const artist = followsByKey.get(show.artistKey);
          return (
            <ShowCard
              imageUrl={imageUrl}
              remaining={rows.length - 1}
              key={show.id}
              show={show}
              artist={artist!}
              cardWidth={cardWidth}
              stubWidth={stubWidth}
            />
          );
        }),
    [cards, followsByKey, cardWidth, stubWidth, imageUrl],
  );
  return (
    <ShelfSlot>
      {items.length > 0 && (
        <TitledSection title={title}>
          <ShowStack width={cardWidth}>{items}</ShowStack>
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
  const openTickets = () => {
    void Linking.openURL(show.ticketUrl).catch(() => showMessage(artist.name, copy.openFailed));
  };
  const goToArtist = () => {
    void openFollowedArtist(artist).catch(() => {});
  };
  // The long-press menu's entries, in order: the React overlay and the native host's plan.
  const entries: readonly MenuChoice[] = [
    { action: "goToArtist", label: copy.goToArtist, onPress: goToArtist },
    { action: "openTickets", label: copy.openTickets, onPress: openTickets },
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
  return { openTickets, entries, menu };
}

export const showStubWidth = (fontScale: number) => STUB * Math.min(Math.max(1, fontScale), 1.5);
