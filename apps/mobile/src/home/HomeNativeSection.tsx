import { memo, useMemo, useState, useEffect } from "react";
import { PixelRatio, processColor, useWindowDimensions } from "react-native";
import {
  discoverRowTitle,
  homeSectionTitle,
  showCardDate,
  streamedSongCover,
  ytSongArtist,
  type HomeSectionId,
  type YtAlbumSong,
  type MagicQueueSeed,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import type { PlayableSongRow } from "@wave/client";

import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";
import { useArtistPhoto } from "@/library/artistPhotos";
import { showActions, showCardWidth, showStubWidth } from "./UpcomingShows";
import { openTrackActions } from "@/playback/ActionsMenu";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { trackItem, ytTrackItem } from "@/playback/mixedItems";
import { useHomeTiles, type HomeSelection } from "@/selection/useHomeSelection";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useHomeFollow } from "./useHomeFollow";
import { useDjHomeNativePresentation } from "./DjCard";

import { HomeViewport } from "./NativeHomeViewport";
import {
  homeViewportSnapshot,
  runHomeViewportAction,
  showWindow,
  type HomeViewportCard,
  type HomeViewportSection,
} from "./homeViewport";
import { startMagicQueueFrom, startStreamedMagicQueueFrom } from "./magicQueueSection";
import { magicQueueGrid, SECTION_GAP } from "./homeOpening";
import { grid } from "@/catalog/grid";

type Props = { id: HomeSectionId };
type ActionMap = Record<string, Record<string, () => void>>;

/** Home's migrated shelves. The previous React shelves are not mounted for these IDs. */
export function HomeNativeSection({ id }: Props) {
  if (id === "dj") return <NativeDjSection />;
  if (id === "upcoming-shows") return <NativeShowsSection />;
  return null;
}

function NativeShelf({
  section,
  actions,
  onFirst,
}: {
  onFirst?: ((index: number) => void) | undefined;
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
  const theme = palette.join("");
  const longPressDelayMs = useLongPressDelayMs();
  const [published, setPublished] = useState({ section, theme, longPressDelayMs, revision: 1 });
  const currentRevision =
    published.section === section &&
    published.theme === theme &&
    published.longPressDelayMs === longPressDelayMs
      ? published.revision
      : published.revision + 1;
  if (published.revision !== currentRevision)
    setPublished({ section, theme, longPressDelayMs, revision: currentRevision });

  if (section === null) return null;

  const snapshot = homeViewportSnapshot(
    currentRevision,
    [section],
    {
      background: palette[0]!,
      fill: palette[1]!,
      foreground: palette[2]!,
      secondary: palette[3]!,
      accent: palette[4]!,
    },
    longPressDelayMs,
  );
  if (snapshot === null) return null;
  return (
    <HomeViewport
      onFirst={onFirst}
      style={{
        marginHorizontal: section.presentation === "show" ? -grid.margin : 0,
        marginTop: section.presentation === "song" ? 0 : SECTION_GAP,
      }}
      snapshot={snapshot}
      onAction={({ cardId, action }) => runHomeViewportAction(actions, cardId, action)}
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
  const rows = useMemo(() => {
    const byKey = new Map(follows.map((follow) => [follow.key, follow]));
    return showCards.flatMap((show) => {
      const artist = byKey.get(show.artistKey);
      return artist ? [{ show, artist }] : [];
    });
  }, [showCards, follows]);
  const [first, setFirst] = useState(0);
  const [photos, setPhotos] = useState<ReadonlyMap<string, string>>(new Map());
  const cardWidth = Math.max(1, Math.floor(showCardWidth(width, fontScale)));
  const { start, end } = showWindow(rows.length, first, Math.ceil(width / cardWidth));
  const actions: ActionMap = {};
  const names = new Set<string>();
  const cards = rows.slice(start, end).map(({ show, artist }) => {
    names.add(artist.name);
    const date = showCardDate(language, show.startsAt);
    const cardId = `show:${show.id}`;
    const { openTickets, menu } = showActions(show, artist, strings.upcomingShows);
    actions[cardId] = { press: openTickets, longPress: menu };
    return {
      id: cardId,
      presentation: "show" as const,
      title: artist.name,
      detail: "",
      artwork: photos.get(artist.name) ?? null,
      ticket: {
        day: date.day,
        month: date.month,
        weekday: date.weekday,
        time: date.time,
        city: show.city,
        venue: show.venue,
        cardWidth,
        stubWidth: showStubWidth(fontScale),
      },
      accessibilityLabel: `${artist.name}, ${date.spoken}, ${show.city}, ${show.venue}`,
      actions: [
        { id: "press", label: strings.upcomingShows.opensTickets },
        { id: "longPress", label: strings.settings.moreActions },
      ],
    };
  });
  const section =
    cards.length === 0
      ? null
      : {
          id: "upcoming-shows",
          start,
          total: rows.length,
          title: homeSectionTitle("upcoming-shows", strings),
          presentation: "show" as const,
          cards,
        };
  return (
    <>
      {[...names].map((name) => (
        <TicketPhoto key={name} name={name} update={setPhotos} />
      ))}
      <NativeShelf section={section} actions={actions} onFirst={setFirst} />
    </>
  );
}

function TicketPhoto({
  name,
  update,
}: {
  name: string;
  update: React.Dispatch<React.SetStateAction<ReadonlyMap<string, string>>>;
}) {
  const photo = useArtistPhoto(name);
  const uri = artworkUri({ photo }, "thumbnail");
  useEffect(() => {
    if (!uri) return;
    update((previous) => new Map(previous).set(name, uri));
    return () =>
      update((previous) => {
        const next = new Map(previous);
        next.delete(name);
        return next;
      });
  }, [name, uri, update]);
  return null;
}

export const NativeMagicQueuePage = memo(function NativeMagicQueuePage({
  selection,
  seeds,
  songs,
  width,
}: {
  selection: HomeSelection;
  seeds: readonly MagicQueueSeed<PlayableSongRow>[] | undefined;
  songs: readonly YtAlbumSong[] | undefined;
  width: number;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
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
      artwork:
        artworkUri(
          song,
          PixelRatio.getPixelSizeForLayoutSize(magicQueueGrid(width, fontScale).size),
        ) ?? null,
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
    const item = ytTrackItem(song);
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
        openYtSongActions(song, {
          onSelect: selection.enabled ? () => selection.start(item) : undefined,
        }),
    };
  };
  if (seeds) {
    for (const seed of seeds) {
      if (seed.source === "library") addLibrary(seed.song);
      else addStream(seed.song);
    }
  } else songs?.forEach(addStream);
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
  const layout = magicQueueGrid(width, fontScale, uniqueEntries.length);
  const cards: HomeViewportCard[] = uniqueEntries.map((entry) => ({
    id: entry.id,
    presentation: "song",
    title: entry.title,
    detail: entry.detail,
    artwork: entry.artwork,
    width: Math.floor(layout.size),
    selecting: selection.selecting,
    accessibilityLabel: selection.selecting
      ? [entry.title, entry.detail].filter(Boolean).join(", ")
      : entry.accessible,
    selected: entry.selected,
    actions: [
      {
        id: "press",
        label: selection.selecting ? strings.itemActions.labels.select : entry.accessible,
      },
      ...(selection.selecting ? [] : [{ id: "longPress", label: strings.settings.moreActions }]),
    ],
  }));
  const section =
    cards.length === 0
      ? null
      : {
          id: "magic-queue",
          title: discoverRowTitle("magic-queue", strings),
          presentation: "song" as const,
          cards,
          columns: layout.columns,
          height: layout.height,
        };
  return <NativeShelf section={section} actions={actions} />;
});
