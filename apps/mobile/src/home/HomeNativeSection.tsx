import { ShelfSlot } from "./ShelfSlot";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { PixelRatio, useWindowDimensions } from "react-native";
import {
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

import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useDislikedSongs } from "@/library/dislikes";
import { useLiveFavoriteIds } from "@/library/favorites";
import { readMenuSound } from "@/library/findLyricsAndGenre";
import { useArtistPhotos } from "@/library/artistPhotos";
import { useLocalisation } from "@/localisation/localisation";
import { prepareItemDetails, songMenuActions, songMenuEntriesNow } from "@/playback/itemActions";
import { mixedTarget, trackItem, ytTrackItem } from "@/playback/mixedItems";
import { useHomeTiles, type HomeSelection } from "@/selection/useHomeSelection";
import { useLyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { ytSongMenuChoices } from "@/ytmusic/YtSongActions";

import { HomeViewport } from "./NativeHomeViewport";
import { showActions, showCardWidth, showStubWidth } from "./UpcomingShows";
import {
  artworkRevision,
  showTicketRowHeight,
  showWindow,
  type HomeCardMenu,
  type HomeViewportCard,
  type HomeViewportSection,
} from "./homeViewport";
import { startMagicQueueFrom, startStreamedMagicQueueFrom } from "./magicQueueSection";
import { magicQueueGrid } from "./homeOpening";
import { useHomeFollow } from "./useHomeFollow";

type Props = { id: HomeSectionId };
const nothing = (): void => undefined;

/**
 * Home's native shelves under the perf switch (#2253): Upcoming Shows' carousel here, Magic
 * Queue's pages through `NativeMagicQueuePage`. Each sits in Home's React column at a height
 * computed here, with its heading drawn as every other section's. The DJ card stays React: one
 * card that never scrolls gains nothing from recycling (`docs/performance/2253-home-viewport.md`).
 */
export function HomeNativeSection({ id }: Props) {
  return id === "upcoming-shows" ? <NativeShowsSection /> : null;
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
  const cardWidth = Math.max(1, Math.floor(showCardWidth(width)));
  const stubWidth = showStubWidth(fontScale);
  const { start, end } = showWindow(rows.length, first);
  const windowRows = useMemo(() => rows.slice(start, end), [rows, start, end]);
  const names = useMemo(
    () => [...new Set(windowRows.map(({ artist }) => artist.name))],
    [windowRows],
  );
  // One batched lookup for the window's artists, not a render per photo.
  const photos = useArtistPhotos(names);
  const { section, menus, presses } = useMemo(() => {
    const nextMenus = new Map<string, HomeCardMenu>();
    const nextPresses = new Map<string, () => void>();
    const cards = windowRows.map(({ show, artist }, index): HomeViewportCard => {
      const remaining = rows.length - start - index - 1;
      const date = showCardDate(language, show.startsAt);
      const cardId = `show:${show.id}`;
      const {
        openTickets,
        entries,
        names: performers,
        city,
        hint,
      } = showActions(show, artist, strings.upcomingShows);
      nextPresses.set(cardId, openTickets);
      nextMenus.set(cardId, {
        title: artist.name,
        entries: entries.map(({ action, label }) => ({ action, label })),
        run: (action) => entries.find((entry) => entry.action === action)?.onPress(),
      });
      return {
        id: cardId,
        presentation: "show",
        title: performers,
        detail: "",
        artwork: artworkUri({ photo: photos.get(artist.name) ?? null }, "thumbnail") ?? null,
        ...(photos.has(artist.name)
          ? { artworkRevision: String(photos.get(artist.name)!.revision) }
          : {}),
        ticket: {
          day: date.day,
          month: date.month,
          weekday: date.weekday,
          time: date.time,
          more: remaining ? `+${remaining}` : null,
          city,
          venue: show.venue,
          cardWidth,
          stubWidth,
        },
        accessibilityLabel: `${performers}, ${date.spoken}, ${city}, ${show.venue}${remaining ? ", " + strings.upcomingShows.more(remaining) : ""}`,
        pressLabel: hint,
        menuLabel: strings.settings.moreActions,
      };
    });
    const shelf: HomeViewportSection = {
      id: "upcoming-shows",
      start,
      total: rows.length,
      presentation: "show",
      cards,
    };
    return { section: shelf, menus: nextMenus, presses: nextPresses };
  }, [windowRows, language, strings, photos, cardWidth, stubWidth, start, rows.length]);
  const onPress = useCallback((cardId: string) => presses.get(cardId)?.(), [presses]);
  return (
    <ShelfSlot>
      {rows.length > 0 && (
        <TitledSection title={homeSectionTitle("upcoming-shows", strings)}>
          <HomeViewport
            section={section}
            menus={menus}
            onPress={onPress}
            onFirst={setFirst}
            style={{ height: showTicketRowHeight(fontScale), marginHorizontal: -grid.margin }}
          />
        </TitledSection>
      )}
    </ShelfSlot>
  );
}

type Entry = {
  id: string;
  title: string;
  detail: string;
  artwork: string | null;
  revision?: string | undefined;
  accessible: string;
  item: ReturnType<typeof trackItem> | ReturnType<typeof ytTrackItem>;
  press: () => void;
  library?: PlayableSongRow;
  stream?: YtAlbumSong;
};

const NO_SOUND: ReadonlyMap<string, boolean> = new Map();

/**
 * A Magic Queue page's songs as one native grid. A tap starts a Magic Queue from the song (or
 * checks it while selecting); a hold opens the song's whole menu in the native host, planned as
 * `openTrackActions` / `openYtSongActions` would open it, and re-planned with the stars and
 * dislikes it shows.
 */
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
  // The menus plan from the followed stars and dislikes, so a plan is never stale on screen.
  const favorites = useLiveFavoriteIds();
  const disliked = useDislikedSongs();
  const lookups = useLyricsAndGenreLookupsEnabled();
  const entries = useMemo(() => {
    const list: Entry[] = [];
    const seen = new Set<string>();
    const add = (entry: Entry) => {
      if (seen.has(entry.id)) return;
      seen.add(entry.id);
      list.push(entry);
    };
    const size = PixelRatio.getPixelSizeForLayoutSize(magicQueueGrid(width, fontScale).size);
    const addLibrary = (song: PlayableSongRow) => {
      const artwork = artworkUri(song, size) ?? null;
      add({
        id: `track:${song.id}`,
        title: song.title,
        detail: song.artist,
        artwork,
        revision: artworkRevision(artwork),
        accessible: strings.discover.startMagicQueue(song.title, song.artist, song.album),
        item: trackItem(song),
        press: () => startMagicQueueFrom(song, "home"),
        library: song,
      });
    };
    const addStream = (song: YtAlbumSong) => {
      const artist = ytSongArtist(song);
      add({
        id: `yt:${song.videoId}`,
        title: song.title,
        detail: artist,
        artwork: streamedSongCover(song) ?? null,
        accessible: strings.discover.startMagicQueue(song.title, artist, song.album),
        item: ytTrackItem(song),
        press: () => startStreamedMagicQueueFrom(song, "home"),
        stream: song,
      });
    };
    if (seeds) {
      for (const seed of seeds) {
        if (seed.source === "library") addLibrary(seed.song);
        else addStream(seed.song);
      }
    } else songs?.forEach(addStream);
    return list;
  }, [seeds, songs, width, fontScale, strings]);
  const items = useMemo(() => entries.map(({ item }) => item), [entries]);
  useHomeTiles(selection, items);
  // Fix Song shows only for a song missing its lyrics or genre: read once per page, in one update.
  const [sound, setSound] = useState(NO_SOUND);
  useEffect(() => {
    if (!lookups) return;
    let live = true;
    void Promise.all(
      entries.map(({ id, library, stream }) =>
        readMenuSound(library ? [library.id] : [], stream ? [stream.videoId] : []).then(
          (missing) => [id, missing] as const,
        ),
      ),
    ).then((read) => {
      if (live) setSound(new Map(read));
    });
    return () => {
      live = false;
    };
  }, [entries, lookups]);
  const { selecting, enabled } = selection;
  const { section, menus, presses } = useMemo(() => {
    const layout = magicQueueGrid(width, fontScale, entries.length);
    const nextMenus = new Map<string, HomeCardMenu>();
    const nextPresses = new Map<string, () => void>();
    const cards = entries.map((entry): HomeViewportCard => {
      const onSelect = enabled ? () => selection.start(entry.item) : undefined;
      const missingSound = lookups && sound.get(entry.id) === true;
      nextPresses.set(entry.id, () =>
        selection.selecting ? selection.toggle(entry.item) : entry.press(),
      );
      const { library, stream } = entry;
      const opened = () => prepareItemDetails(mixedTarget([entry.item]));
      if (library) {
        const target = { kind: "track", items: [{ song: library }] } as const;
        nextMenus.set(entry.id, {
          title: library.title,
          entries: songMenuEntriesNow(target, { onSelect }, missingSound, { favorites, disliked }),
          run: (action) =>
            songMenuActions(target, { finish: nothing, onSelect }, missingSound)
              .find((one) => one.action === action)
              ?.onPress(),
          opened,
        });
      } else if (stream) {
        nextMenus.set(entry.id, {
          title: stream.title,
          entries: ytSongMenuChoices(stream, { onSelect }, missingSound).map(
            ({ action, label }) => ({ action, label }),
          ),
          run: (action) =>
            ytSongMenuChoices(stream, { onSelect }, missingSound)
              .find((one) => one.action === action)
              ?.onPress(),
          opened,
        });
      }
      return {
        id: entry.id,
        presentation: "song",
        title: entry.title,
        detail: entry.detail,
        artwork: entry.artwork,
        ...(entry.revision === undefined ? {} : { artworkRevision: entry.revision }),
        width: Math.floor(layout.size),
        selecting,
        selected: selecting && selection.isChecked(entry.item),
        accessibilityLabel: selecting
          ? [entry.title, entry.detail].filter(Boolean).join(", ")
          : entry.accessible,
        pressLabel: selecting ? strings.itemActions.labels.select : entry.accessible,
        menuLabel: strings.settings.moreActions,
      };
    });
    const page: HomeViewportSection = {
      id: "magic-queue",
      presentation: "song",
      cards,
      columns: layout.columns,
    };
    return { section: page, menus: nextMenus, presses: nextPresses };
  }, [
    entries,
    width,
    fontScale,
    selection,
    selecting,
    enabled,
    strings,
    sound,
    lookups,
    favorites,
    disliked,
  ]);
  const onPress = useCallback((cardId: string) => presses.get(cardId)?.(), [presses]);
  if (section.cards.length === 0) return null;
  return (
    <HomeViewport
      section={section}
      menus={menus}
      onPress={onPress}
      style={{ height: magicQueueGrid(width, fontScale, section.cards.length).height }}
    />
  );
});
