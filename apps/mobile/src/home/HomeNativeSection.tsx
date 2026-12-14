import { useContext, useRef, useState } from "react";
import { Linking, processColor, useWindowDimensions } from "react-native";
import {
  discoverRowTitle,
  homeSectionTitle,
  showCardDate,
  streamedSongCover,
  ytSongArtist,
  type FollowShow,
  type FollowedArtist,
  type HomeSectionId,
  type YtAlbumSong,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import type { PlayableSongRow } from "@wave/client";

import { useLocalisation, currentLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";
import { openFollowedArtist } from "@/library/openFollowedArtist";
import { openOverlay } from "@/overlay/overlay";
import { showMessage } from "@/overlay/alert";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { openTrackActions } from "@/playback/ActionsMenu";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { trackItem, ytTrackItem } from "@/playback/mixedItems";
import { useHomeTiles, type HomeSelection } from "@/selection/useHomeSelection";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useHomeFollow } from "./useHomeFollow";
import { useDjHomeNativePresentation } from "./DjCard";
import { MagicQueueContext } from "./homeDiscoverRowsContext";
import { HomeViewport } from "./NativeHomeViewport";
import {
  homeViewportSnapshot,
  runHomeViewportAction,
  type HomeViewportCard,
  type HomeViewportSection,
} from "./homeViewport";
import { startMagicQueueFrom, startStreamedMagicQueueFrom } from "./magicQueueSection";
import { magicQueueGrid, SECTION_GAP } from "./homeOpening";
import { CELL, grid } from "@/catalog/grid";

type Props = { id: HomeSectionId; selection: HomeSelection };
type ActionMap = Record<string, Record<string, () => void>>;

/** Home's migrated shelves. The previous React shelves are not mounted for these IDs. */
export function HomeNativeSection({ id, selection }: Props) {
  if (id === "dj") return <NativeDjSection />;
  if (id === "upcoming-shows") return <NativeShowsSection />;
  if (id === "magic-queue") return <NativeMagicQueueSection selection={selection} />;
  return null;
}

function NativeShelf({
  section,
  actions,
}: {
  section: HomeViewportSection | null;
  actions: ActionMap;
}) {
  const colors = useThemeColor([
    "background",
    "fill",
    "foreground",
    "secondary",
    "accent",
  ] as const);
  const palette = colors.map((color) => {
    const value = processColor(color);
    return (
      "#" + (typeof value === "number" ? (value >>> 0).toString(16).padStart(8, "0") : "ff000000")
    );
  });
  const [published, setPublished] = useState({ section, revision: 1 });
  const currentRevision =
    published.section === section ? published.revision : published.revision + 1;
  if (published.section !== section) setPublished({ section, revision: currentRevision });
  const lastAction = useRef(0);
  if (section === null) return null;

  const snapshot = homeViewportSnapshot(currentRevision, [section], {
    background: palette[0]!,
    fill: palette[1]!,
    foreground: palette[2]!,
    secondary: palette[3]!,
    accent: palette[4]!,
  });
  if (snapshot === null) return null;
  return (
    <HomeViewport
      style={{ marginTop: SECTION_GAP }}
      snapshot={snapshot}
      onAction={({ requestId, revision: actionRevision, cardId, action }) => {
        if (requestId <= lastAction.current) return;
        lastAction.current = requestId;
        if (actionRevision === currentRevision) runHomeViewportAction(actions, cardId, action);
      }}
    />
  );
}

function NativeDjSection() {
  const ytMusic = useYtMusicEnabled();
  return ytMusic ? <NativeDjCard /> : null;
}

function NativeDjCard() {
  const card = useDjHomeNativePresentation();
  const nativeCard: HomeViewportCard = {
    id: "dj-card",
    presentation: "dj",
    title: card.title,
    detail: card.detail,
    artwork: card.artwork,
    hint: card.hint,
    accessibilityLabel: [card.title, card.detail, card.hint].filter(Boolean).join(", "),
    actions: [
      { id: "press", label: card.title },
      ...(card.hasSelection
        ? [
            {
              id: card.failed ? "retry" : "play",
              label: card.loading
                ? card.loadingLabel
                : card.failed
                  ? card.retryLabel
                  : card.playLabel,
              busy: card.loading,
            },
          ]
        : []),
    ],
  };
  return (
    <NativeShelf
      section={{ id: "dj", title: "", presentation: "dj", cards: [nativeCard] }}
      actions={{
        [nativeCard.id]: {
          press: card.onOpen,
          ...(card.hasSelection ? { [card.failed ? "retry" : "play"]: card.onPlay } : {}),
        },
      }}
    />
  );
}

function NativeShowsSection() {
  const { strings, language } = useLocalisation();
  const { width, fontScale } = useWindowDimensions();
  const { showCards, follows } = useHomeFollow();
  const followsByKey = new Map(follows.map((follow) => [follow.key, follow]));
  const actions: ActionMap = {};
  const cards = showCards.flatMap((show) => {
    const artist = followsByKey.get(show.artistKey);
    if (artist === undefined) return [];
    const date = showCardDate(language, show.startsAt);
    const cardId = `show:${show.id}`;
    const detail = [date.day, date.month, date.weekday, date.time, show.city, show.venue]
      .filter(Boolean)
      .join(" · ");
    actions[cardId] = {
      press: () => {
        void Linking.openURL(show.ticketUrl).catch(() =>
          showMessage(artist.name, strings.upcomingShows.openFailed),
        );
      },
      longPress: () =>
        openShowActions(
          show,
          artist,
          strings.upcomingShows.goToArtist,
          strings.upcomingShows.openTickets,
        ),
    };
    return [
      {
        id: cardId,
        presentation: "show" as const,
        title: artist.name,
        detail,
        artwork: null,
        ticket: {
          day: date.day,
          month: date.month,
          weekday: date.weekday,
          time: date.time,
          city: show.city,
          venue: show.venue,
          cardWidth: showCardWidth(width, fontScale),
          stubWidth: showStubWidth(fontScale),
        },
        accessibilityLabel: `${artist.name}, ${date.spoken}, ${show.city}, ${show.venue}`,
        actions: [
          { id: "press", label: strings.upcomingShows.opensTickets },
          { id: "longPress", label: strings.upcomingShows.openTickets },
        ],
      },
    ];
  });
  const section =
    cards.length === 0
      ? null
      : {
          id: "upcoming-shows",
          title: homeSectionTitle("upcoming-shows", strings),
          presentation: "show" as const,
          cards,
        };
  return <NativeShelf section={section} actions={actions} />;
}

function NativeMagicQueueSection({ selection }: { selection: HomeSelection }) {
  const { strings } = useLocalisation();
  const { width, fontScale } = useWindowDimensions();
  const ytMusic = useYtMusicEnabled();
  const queue = useContext(MagicQueueContext);
  const shown = queue?.shown;
  const actions: ActionMap = {};
  const entries: {
    id: string;
    title: string;
    detail: string;
    artwork: string | null;
    accessible: string;
    selected: boolean;
    item: ReturnType<typeof trackItem> | ReturnType<typeof ytTrackItem>;
  }[] = [];
  const addLibrary = (song: PlayableSongRow) => {
    const id = `track:${song.id}`;
    const item = trackItem(song);
    entries.push({
      id,
      title: song.title,
      detail: song.artist,
      artwork: artworkUri(song, "thumbnail") ?? null,
      accessible: strings.discover.startMagicQueue(song.title, song.artist, song.album),
      selected: selection.selecting && selection.isChecked(item),
      item,
    });
    actions[id] = {
      press: () => (selection.selecting ? selection.toggle(item) : startMagicQueueFrom(song)),
      longPress: () =>
        openTrackActions(song, {
          onSelect: selection.enabled ? () => selection.start(item) : undefined,
        }),
    };
  };
  const addStream = (song: YtAlbumSong) => {
    const id = `yt:${song.videoId}`;
    const item = ytTrackItem(song as never);
    const artist = ytSongArtist(song);
    entries.push({
      id,
      title: song.title,
      detail: artist,
      artwork: streamedSongCover(song) ?? null,
      accessible: strings.discover.startMagicQueue(song.title, artist, song.album),
      selected: selection.selecting && selection.isChecked(item),
      item,
    });
    actions[id] = {
      press: () =>
        selection.selecting ? selection.toggle(item) : startStreamedMagicQueueFrom(song),
      longPress: () =>
        openYtSongActions(song as never, {
          onSelect: selection.enabled ? () => selection.start(item) : undefined,
        }),
    };
  };
  if (shown?.kind === "pages") {
    for (const page of shown.pages)
      for (const seed of page)
        if (seed.source === "library") addLibrary(seed.song as PlayableSongRow);
        else addStream(seed.song as YtAlbumSong);
  } else if (shown?.kind === "mixes") {
    shown.songs.forEach(addStream);
  }
  const seen = new Set<string>();
  const uniqueEntries = entries.filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
  useHomeTiles(
    selection,
    uniqueEntries.map(({ item }) => item),
  );
  const layout = magicQueueGrid(width - grid.margin * 2, fontScale, uniqueEntries.length);
  const cards: HomeViewportCard[] = uniqueEntries.map((entry) => ({
    id: entry.id,
    presentation: "song",
    title: entry.title,
    detail: entry.detail,
    artwork: entry.artwork,
    width: layout.size,
    accessibilityLabel: entry.accessible,
    selected: entry.selected,
    actions: [
      { id: "press", label: entry.accessible },
      { id: "longPress", label: strings.itemActions.labels.select },
    ],
  }));
  const section =
    !ytMusic || cards.length === 0
      ? null
      : {
          id: "magic-queue",
          title: discoverRowTitle("magic-queue", strings),
          presentation: "song" as const,
          cards,
          columns: layout.columns,
          ...(!selection.selecting
            ? { action: { id: "refresh", label: strings.discover.otherSongs } }
            : {}),
        };
  if (!selection.selecting && queue !== null && queue !== undefined)
    actions["magic-queue"] = { refresh: () => queue.refresh(0) };
  return <NativeShelf section={section} actions={actions} />;
}

const openShowActions = (
  show: FollowShow,
  artist: FollowedArtist,
  artistLabel: string,
  ticketsLabel: string,
) => {
  const strings = currentLocalisation().strings;
  const entries: MenuChoice[] = [
    {
      action: "goToArtist",
      label: artistLabel,
      onPress: () => {
        void openFollowedArtist(artist).catch(() => {});
      },
    },
    {
      action: "openTickets",
      label: ticketsLabel,
      onPress: () => {
        void Linking.openURL(show.ticketUrl).catch(() =>
          showMessage(artist.name, strings.upcomingShows.openFailed),
        );
      },
    },
  ];
  openOverlay({
    label: artist.name,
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

const showCardWidth = (width: number, fontScale: number): number =>
  Math.min(CELL * 34 * Math.max(1, fontScale), width - grid.margin * 2 - CELL * 3);
const showStubWidth = (fontScale: number): number =>
  CELL * 10 * Math.min(Math.max(1, fontScale), 1.5);
