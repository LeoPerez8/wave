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
  fontScale,
  remaining,
  show,
  artist,
  cardWidth,
  stubWidth,
}: {
  imageUrl?: string | undefined;
  fontScale: number;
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
  const stackedCaption = portrait / fontScale < 195;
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
          className="flex-1 justify-center"
          style={{ paddingTop: 7, paddingLeft: 7, paddingRight: 8 }}
        >
          <View
            className="overflow-hidden"
            style={{ height: ((cardWidth * 250) / 460) * 0.78 - 8, borderRadius: 8 }}
          >
            <ArtistImage artist={artistImage} large square size={portrait} />
          </View>
          <View
            className={stackedCaption ? "items-start" : "flex-row items-center justify-between"}
            style={{ paddingHorizontal: 5, paddingVertical: 9, gap: stackedCaption ? 3 : 6 }}
          >
            <View style={{ flexShrink: 1 }}>
              <Text
                numberOfLines={stackedCaption ? 3 : 2}
                variant="body"
                weight={600}
                tone="none"
                style={ink}
              >
                {artist.name}
              </Text>
            </View>
            <Text variant="caption" weight={500} tone="none" style={muted} tabular>
              {date.weekday} {date.day} {date.month}
            </Text>
          </View>
        </View>
        <View
          className="justify-between"
          style={{
            width: stubWidth,
            paddingHorizontal: fontScale > 1.6 ? CELL : stubWidth * 0.12,
            paddingVertical: 14,
            gap: 10,
          }}
        >
          <View style={{ gap: 5 }}>
            <Text
              tone="none"
              style={ink}
              variant="caption"
              weight={600}
              numberOfLines={stackedCaption ? 3 : 2}
            >
              {show.city}
            </Text>
            <Text
              variant={fontScale > 1.15 ? "caption" : "footnote"}
              weight={fontScale > 1.15 ? 500 : 400}
              tone="none"
              style={muted}
              numberOfLines={stackedCaption ? 3 : 2}
            >
              {show.venue}
            </Text>
            {date.time && (
              <Text variant="footnote" weight={500} tone="none" tabular style={ink}>
                {date.time}
              </Text>
            )}
          </View>
          <View style={{ gap: 5 }}>
            <Barcode color={ink.color} />
            <Text
              variant="caption"
              weight={500}
              tabular
              tone="none"
              className="text-center"
              style={{ ...muted, letterSpacing: fontScale > 1.2 ? 1 : 3 }}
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
  const stubWidth = Math.round(
    ((cardWidth * 150) / 460) * Math.min(1.38, 1 + Math.max(0, fontScale - 1) * 0.5),
  );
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
              fontScale={fontScale}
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
    [cards, followsByKey, cardWidth, stubWidth, imageUrl, fontScale],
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
