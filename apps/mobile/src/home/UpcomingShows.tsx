import { useSharedValue } from "react-native-reanimated";
import { useThemeColor } from "@/theme/useThemeColor";
import { ShelfSlot } from "./ShelfSlot";
import {
  ICON,
  fullRadius,
  RADIUS,
  contrastRatio,
  showCardDate,
  type FollowShow,
  type FollowedArtist,
} from "@wave/core";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Image, Linking, View, useWindowDimensions } from "react-native";

import { IconButton } from "@/components/IconButton";
import IconEyeOff from "@tabler/icons-react-native/IconEyeOff";
import { showUndoToast } from "@/overlay/undoToast";
import { persistedSetting } from "@/lib/persistedSetting";
import { OnlinePortrait } from "@/catalog/OnlinePortrait";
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

import { appLog } from "@/log/appLog";
import { useHomeRefresh } from "./HomeRefreshControl";
import { useHomeFollow } from "./useHomeFollow";

/** A fixed date strip beside the artist portrait. */
export type NewMark = "pill" | "line" | "stamp";

export const ShowCard = memo(function ShowCard({
  mark,
  imageUrl,
  next,
  fontScale,
  remaining,
  show,
  artist,
  cardWidth,
  stubWidth,
}: {
  /** Study: where the "New" mark sits on an unseen ticket. */
  mark?: NewMark | undefined;
  imageUrl?: string;
  next: () => void;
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
  const accent = useThemeColor("accent");
  const onAccent = useThemeColor("on-accent");
  const ground = useThemeColor("background");
  const dark = contrastRatio(ground, "#ffffff") > contrastRatio(ground, "#000000");
  const paper = dark ? "#1c1c1e" : "#fafafa";
  const ink = { color: dark ? "#f5f5f5" : "#19191b" };
  const muted = { color: dark ? "#b9b9bd" : "#535357" };
  const portrait = cardWidth - stubWidth - 17;
  const local = new Date(show.startsAt);
  const serial = [local.getFullYear() % 100, local.getMonth() + 1, local.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("");
  const touchX = useRef<number | null>(null);
  const { openTickets, menu, names, city, hint } = showActions(show, artist, copy);
  return (
    <Press
      accessibilityRole="link"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${names}, ${date.spoken}, ${show.festivalName ? show.festivalName + ", " : ""}${city}, ${show.venue}${remaining ? ", " + copy.more(remaining) : ""}`}
      accessibilityHint={hint}
      accessibilityActions={
        remaining ? [{ name: "next", label: strings.playbackText.next }] : undefined
      }
      onAccessibilityAction={({ nativeEvent }) => {
        if (remaining && nativeEvent.actionName === "next") next();
      }}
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
          borderRadius: RADIUS.recap,
          borderWidth: 1,
          backgroundColor: paper,
          borderColor: dark ? "#39393c" : "#dddddf",
        }}
      >
        <View className="flex-1" style={{ paddingTop: 7, paddingLeft: 7, paddingRight: 8 }}>
          <View
            className="overflow-hidden"
            style={{
              height: ((cardWidth * 250) / 460) * 0.78 - 8,
              borderRadius: RADIUS.recap - CELL,
            }}
          >
            {imageUrl ? (
              <Image source={{ uri: imageUrl }} style={{ width: portrait, height: portrait }} />
            ) : (
              <OnlinePortrait key={artist.name} name={artist.name} square size={portrait} />
            )}
            {mark === "pill" && (
              <View
                className="absolute border border-white/20 bg-black/65"
                style={{
                  right: 6,
                  top: 6,
                  borderRadius: 99,
                  paddingHorizontal: 9,
                  paddingVertical: 3,
                }}
              >
                <Text variant="caption" weight={600} tone="none" style={{ color: "#ffffff" }}>
                  {strings.whatsNew.new}
                </Text>
              </View>
            )}
          </View>
          <View
            className="items-start"
            style={{ paddingHorizontal: 5, paddingVertical: 6, gap: 1 }}
          >
            <View style={{ flexShrink: 1 }}>
              <Text
                numberOfLines={show.artistNames ? undefined : 3}
                variant="body"
                weight={600}
                tone="none"
                style={ink}
              >
                {names}
              </Text>
            </View>
            <Text variant="caption" weight={500} tone="none" style={muted} tabular>
              {mark === "line" && (
                <Text variant="caption" weight={600} tone="none" style={{ color: accent }}>
                  {strings.whatsNew.new}
                  {" · "}
                </Text>
              )}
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
            {show.festivalName && (
              <Text
                variant="caption"
                weight={600}
                tone="none"
                style={{ ...ink, marginBottom: 3, letterSpacing: -0.25 }}
              >
                {show.festivalName}
              </Text>
            )}
            <Text
              tone="none"
              style={ink}
              variant="caption"
              weight={600}
              numberOfLines={show.soldOut ? 4 : 3}
            >
              {city}
            </Text>
            <Text
              variant={fontScale > 1.15 ? "caption" : "footnote"}
              weight={fontScale > 1.15 ? 500 : 400}
              tone="none"
              style={muted}
              numberOfLines={3}
            >
              {show.venue}
            </Text>
            {date.time && (
              <Text variant="footnote" weight={500} tone="none" tabular style={ink}>
                {date.time}
              </Text>
            )}
          </View>
          {mark === "stamp" && (
            <View
              style={{
                alignSelf: "center",
                backgroundColor: accent,
                borderRadius: 5,
                paddingHorizontal: 9,
                paddingVertical: 2,
                transform: [{ rotate: "-9deg" }],
              }}
            >
              <Text
                variant="caption"
                weight={600}
                tone="none"
                style={{ color: onAccent, letterSpacing: 1.5 }}
              >
                {strings.whatsNew.new.toUpperCase()}
              </Text>
            </View>
          )}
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

// Only the Home ticket is hidden. Artist pages still read every date.
const hiddenTickets = persistedSetting<ReadonlySet<string>>({
  key: "home.hiddenTickets",
  read(raw) {
    try {
      const ids: unknown = raw && JSON.parse(raw);
      if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) return new Set(ids);
    } catch {
      // A damaged preference must not hide any tickets.
    }
    return new Set<string>();
  },
  write: (ids) => (ids.size ? JSON.stringify([...ids]) : null),
});

/** The nearest ticket fills the shelf between the page margins. */
const showCardWidth = (width: number): number => width - grid.margin * 2;

export function UpcomingShows({
  title,
  selection,
}: {
  title: string;
  selection?: { selecting: boolean };
}) {
  const heightDelta = useSharedValue(0);
  const { showCards: cards, follows, pullCalendar } = useHomeFollow();
  useHomeRefresh(
    "upcoming-shows",
    pullCalendar && !selection?.selecting ? { run: pullCalendar, busy: false } : undefined,
  );
  const { width, fontScale } = useWindowDimensions();
  const cardWidth = showCardWidth(width);
  const stubWidth = Math.round(
    ((cardWidth * 150) / 460) * Math.min(1.38, 1 + Math.max(0, fontScale - 1) * 0.5),
  );
  const followsByKey = useMemo(
    () => new Map(follows.map((follow) => [follow.key, follow])),
    [follows],
  );
  const { strings } = useLocalisation();
  const copy = strings.upcomingShows;
  const iconInk = useThemeColor("on-recap");
  const hidden = hiddenTickets.useValue();
  const [first, setFirst] = useState<string>();
  const rows = useMemo(() => {
    const visible = cards.flatMap((show) => {
      if (hidden.has(show.id)) return [];
      const artist = followsByKey.get(show.artistKey);
      return artist ? [{ show, artist }] : [];
    });
    const index = visible.findIndex(({ show }) => show.id === first);
    return index > 0 ? [...visible.slice(index), ...visible.slice(0, index)] : visible;
  }, [cards, followsByKey, first, hidden]);
  const hide = (index: number) => {
    const id = rows[index]!.show.id;
    setFirst(rows[(index + 1) % rows.length]?.show.id);
    hiddenTickets.set(new Set(hiddenTickets.get()).add(id));
    void showUndoToast(copy.hidden, () => {
      const restored = new Set(hiddenTickets.get());
      restored.delete(id);
      setFirst(id);
      hiddenTickets.set(restored);
    });
  };
  useEffect(() => {
    appLog("info", "WaveShows", `Home cards=${cards.length} tickets=${rows.length}`);
  }, [cards.length, rows.length]);
  const ids = useMemo(() => rows.map((row) => row.show.id), [rows]);
  return (
    <ShelfSlot heightDelta={heightDelta}>
      {rows.length > 0 && (
        <TitledSection title={title}>
          <ShowStack
            heightDelta={heightDelta}
            key={JSON.stringify(ids)}
            width={cardWidth}
            size={rows.length}
          >
            {(index, next, front) => {
              const { artist, show } = rows[index]!;
              return (
                <>
                  <ShowCard
                    next={next}
                    fontScale={fontScale}
                    remaining={rows.length - 1}
                    show={show}
                    artist={artist}
                    cardWidth={cardWidth}
                    stubWidth={stubWidth}
                  />
                  {front && (
                    <IconButton
                      accessibilityLabel={copy.hide}
                      icon={IconEyeOff}
                      ink={iconInk}
                      iconSize={ICON.small.size}
                      strokeWidth={ICON.small.stroke}
                      size={36}
                      hitSlop={6}
                      style={{ borderRadius: fullRadius(36) }}
                      className="absolute left-3 top-3 border border-white/20 bg-black/65"
                      onPress={() => hide(index)}
                    />
                  )}
                </>
              );
            }}
          </ShowStack>
        </TitledSection>
      )}
    </ShelfSlot>
  );
}

function showActions(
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
  // Keep the artist destination and the event link in the same order.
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
  return { openTickets, menu, names, city, hint };
}
