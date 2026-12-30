import { useSharedValue } from "react-native-reanimated";
import { useThemeColor } from "@/theme/useThemeColor";
import { ShelfSlot } from "./ShelfSlot";
import {
  ICON,
  fullRadius,
  RADIUS,
  contrastRatio,
  showCardDate,
  ticketPile,
  type FollowShow,
  type FollowedArtist,
} from "@wave/core";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, View, useWindowDimensions } from "react-native";

import { IconButton } from "@/components/IconButton";
import IconEyeOff from "@tabler/icons-react-native/IconEyeOff";
import { showUndoToast } from "@/overlay/undoToast";
import { persistedSetting } from "@/lib/persistedSetting";
import { useScreenSight } from "@/lib/screenSight";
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
import { markTicketSeen, seenTickets } from "./seenTickets";
import { useHomeFollow } from "./useHomeFollow";

/** A fixed date strip beside the artist portrait. */
const ShowCard = memo(function ShowCard({
  next,
  fresh,
  fontScale,
  remaining,
  show,
  artist,
  cardWidth,
  stubWidth,
}: {
  next: () => void;
  /** Not dealt with yet: the stub carries the New stamp. */
  fresh: boolean;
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
      accessibilityLabel={`${fresh ? copy.new + ", " : ""}${names}, ${date.spoken}, ${show.festivalName ? show.festivalName + ", " : ""}${city}, ${show.venue}${remaining ? ", " + copy.more(remaining) : ""}`}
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
            <OnlinePortrait key={artist.name} name={artist.name} square size={portrait} />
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
          {fresh && (
            <View
              style={{
                alignSelf: "center",
                backgroundColor: dark ? "#ffffff" : "#000000",
                borderRadius: RADIUS.row,
                paddingHorizontal: CELL,
                paddingVertical: 2,
                transform: [{ rotate: "-9deg" }],
              }}
            >
              <Text
                variant="caption"
                weight={600}
                tone="none"
                numberOfLines={1}
                style={{ color: dark ? "#000000" : "#ffffff", letterSpacing: 1.5 }}
              >
                {copy.new.toUpperCase()}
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

/** Past a tab switch or a push, so putting the pile back costs the navigation nothing. */
const LEAVE_MS = 600;

/** The pile as this visit shows it. */
interface Pile {
  readonly cards: readonly FollowShow[];
  /** The seen shows its order is made from. */
  readonly seen: ReadonlySet<string>;
  /** Counts the times Home was left with the pile moved: each starts it from the top again. */
  readonly visit: number;
  /** The ticket put on top by hiding another, or by its Undo. */
  readonly first?: string | undefined;
}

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
  const seen = seenTickets.useValue();
  // The order holds through a visit, so a ticket just dealt with stays where the swipe left it.
  const [pile, setPile] = useState<Pile>(() => ({ cards, seen, visit: 0 }));
  if (pile.cards !== cards) {
    const known = new Set(pile.cards.map((show) => show.id));
    setPile(
      cards.every((show) => known.has(show.id))
        ? { ...pile, cards }
        : { cards, seen, visit: pile.visit },
    );
  }
  const sight = useScreenSight();
  const turned = useRef(false);
  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const restart = () => {
      leaving = undefined;
      const seen = seenTickets.get();
      const moved = turned.current;
      turned.current = false;
      setPile((pile) =>
        moved || pile.first !== undefined || pile.seen !== seen
          ? { cards: pile.cards, seen, visit: pile.visit + 1 }
          : pile,
      );
    };
    const stop = sight.subscribe(() => {
      const pending = leaving !== undefined;
      clearTimeout(leaving);
      leaving = undefined;
      // Rebuilt once the next screen is up. Android holds timers in the background, so a return
      // may find it still waiting.
      if (!sight.visible()) leaving = setTimeout(restart, LEAVE_MS);
      else if (pending) restart();
    });
    return () => {
      stop();
      clearTimeout(leaving);
    };
  }, [sight]);
  const rows = useMemo(() => {
    const visible = ticketPile(cards, pile.seen).flatMap((show) => {
      if (hidden.has(show.id)) return [];
      const artist = followsByKey.get(show.artistKey);
      return artist ? [{ show, artist }] : [];
    });
    const index = visible.findIndex(({ show }) => show.id === pile.first);
    return index > 0 ? [...visible.slice(index), ...visible.slice(0, index)] : visible;
  }, [cards, followsByKey, pile.first, pile.seen, hidden]);
  const hide = (index: number) => {
    const id = rows[index]!.show.id;
    const first = rows[(index + 1) % rows.length]?.show.id;
    setPile((pile) => ({ ...pile, first }));
    markTicketSeen(id);
    hiddenTickets.set(new Set(hiddenTickets.get()).add(id));
    void showUndoToast(copy.hidden, () => {
      const restored = new Set(hiddenTickets.get());
      restored.delete(id);
      setPile((pile) => ({ ...pile, first: id }));
      hiddenTickets.set(restored);
    });
  };
  useEffect(() => {
    appLog("info", "WaveShows", `Home cards=${cards.length} tickets=${rows.length}`);
  }, [cards.length, rows.length]);
  const ids = useMemo(() => rows.map((row) => row.show.id), [rows]);
  const sentBack = useCallback(
    (index: number) => {
      turned.current = true;
      const id = ids[index];
      if (id !== undefined) markTicketSeen(id);
    },
    [ids],
  );
  return (
    <ShelfSlot heightDelta={heightDelta}>
      {rows.length > 0 && (
        <TitledSection title={title}>
          <ShowStack
            heightDelta={heightDelta}
            key={JSON.stringify([pile.visit, ids])}
            width={cardWidth}
            size={rows.length}
            onSentBack={sentBack}
          >
            {(index, next, front) => {
              const { artist, show } = rows[index]!;
              return (
                <>
                  <ShowCard
                    next={next}
                    fresh={!seen.has(show.id)}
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
    markTicketSeen(show.id);
    void Linking.openURL(show.ticketUrl).catch(() =>
      showMessage(names, show.announcement ? copy.announcementFailed : copy.openFailed),
    );
  };
  const goToArtist = () => {
    markTicketSeen(show.id);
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
