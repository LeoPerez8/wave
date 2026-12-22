import {
  formatTime,
  recognizedSongArtwork,
  recognizedSongDays,
  type AppLanguage,
} from "@wave/core";
import { useEffect, useMemo } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import type { TitleLongPress } from "@/components/TitleLongPress";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { router } from "@/lib/timingRouter";
import {
  clearRecognizedSongs,
  removeRecognizedSong,
  useRecognizedSongs,
  type RecognizedSongEntry,
} from "@/library/recognizedSongs";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { confirmAction } from "@/overlay/alert";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { openRecognize } from "@/recognize/RecognizeCard";
import { SECTION_GAP } from "@/settings/SettingsPage";
import { SongList } from "@/songs/SongList";
import { recognizedSongs as roundSongs, useStored } from "@/library/round5";
import { useListSelection } from "@/selection/useListSelection";
import type { SongListEntry } from "@/songs/songListSources";

type Row =
  | { readonly kind: "day"; readonly key: string; readonly title: string }
  | { readonly kind: "song"; readonly key: string; readonly song: RecognizedSongEntry };

const rowKey = (row: Row): string => row.key;
const slotType = (row: Row): string => row.kind;
/** Day headings size themselves. */
const slotSize = (): undefined => undefined;
/** Nothing here plays from the list: a tap opens the Recognize card on its match. */
const RECOGNIZED_CONTEXT = { kind: "search", id: null } as const;

/** A match as a song row shows it: what Shazam named, its cover and the time it arrived. */
const songEntry = (song: RecognizedSongEntry, language: AppLanguage): SongListEntry => ({
  source: {
    kind: "history",
    id: `recognized:${song.id}`,
    title: song.match.song.title,
    artist: song.match.song.artist,
    durationMs: null,
    artwork: recognizedSongArtwork(song.match, song.files),
  },
  state: { remoteArtwork: true, trailingLabel: formatTime(language, song.at) },
});

/** A row's long-press menu: Remove, which takes that match off the list. */
const openRemove = (song: RecognizedSongEntry): void => {
  const text = currentLocalisation().strings.recognizedSongs;
  openOverlay({
    label: song.match.song.title,
    anchor: pressedRect(),
    render: (close) => (
      <MenuChoices
        cards={[]}
        entries={[
          {
            action: "removeRecognized",
            label: text.remove,
            destructive: true,
            onPress: () => {
              close();
              removeRecognizedSong(song.id);
            },
          },
        ]}
      />
    ),
  });
};

/** The screen's options: Clear history, which asks first. */
const recognizedOptions: TitleLongPress = {
  get label() {
    return currentLocalisation().strings.recognizedSongs.clearHistory;
  },
  open: () => {
    const text = currentLocalisation().strings.recognizedSongs;
    openOverlay({
      label: text.title,
      anchor: pressedRect(),
      render: (close) => (
        <MenuChoices
          cards={[]}
          entries={[
            {
              action: "clearRecognized",
              label: text.clearHistory,
              destructive: true,
              onPress: () => {
                close();
                void confirmAction({
                  title: text.clearQuestion,
                  message: text.clearMessage,
                  action: { label: text.clearHistory, destructive: true },
                }).then((confirmed) => {
                  if (confirmed) clearRecognizedSongs();
                });
              },
            },
          ]}
        />
      ),
    });
  },
};

/**
 * Library › Recognized songs (docs/spec.md, "Recognize"): Recognize's matches on this phone,
 * newest first under their day. A tap opens the Recognize card on the match, as its
 * notification does; a long press offers Remove, and the title's options Clear history.
 */
export default function RecognizedSongsScreen() {
  const { language, strings } = useLocalisation();
  const songs = useRecognizedSongs();
  useScreenContent(songs !== null);
  const bottom = useChromeInset();
  const { listProps } = useListScroll(0);
  const rows = useMemo(
    () =>
      recognizedSongDays(songs ?? [], undefined, language).flatMap<Row>((day) => [
        { kind: "day", key: `day:${day.key}`, title: day.title },
        ...day.songs.map((song): Row => ({ kind: "song", key: `song:${song.id}`, song })),
      ]),
    [songs, language],
  );
  const known = useStored(roundSongs);
  const checkable = useMemo(() => rows.filter((row) => row.kind === "song"), [rows]);
  const selection = useListSelection<Row>({
    items: checkable,
    keyOf: rowKey,
    target: (selected) => ({
      kind: "track",
      items: selected.flatMap((row) => {
        const song = row.kind === "song" ? known.get(row.song.match.song.title) : undefined;
        return song === undefined ? [] : [{ song }];
      }),
    }),
  });
  const { start, toggle, selecting } = selection;
  useEffect(() => {
    if (known.size === 0 || selecting || checkable.length < 5) return;
    start(checkable[0]!);
    toggle(checkable[1]!);
    toggle(checkable[3]!);
  }, [known, selecting, checkable, start, toggle]);
  // With the last one gone the Library's entry hides, so the screen goes back to it.
  const empty = songs?.length === 0;
  useEffect(() => {
    if (empty && router.canGoBack()) router.back();
  }, [empty]);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader
        title={strings.recognizedSongs.title}
        titleLongPress={empty ? undefined : recognizedOptions}
      />
      <SongList
        {...listProps}
        className="flex-1"
        data={rows}
        keyExtractor={rowKey}
        song={(row) => (row.kind === "song" ? songEntry(row.song, language) : null)}
        context={RECOGNIZED_CONTEXT}
        selection={{ ...selection, checkable: (row) => row.kind === "song" }}
        renderSlot={({ item, index }) =>
          // A day's label sits 8dp over its songs, 40dp under the day before.
          item.kind === "day" ? (
            <View style={{ paddingTop: index === 0 ? CELL : SECTION_GAP, paddingBottom: CELL }}>
              <CatalogLine header>{item.title}</CatalogLine>
            </View>
          ) : null
        }
        slotType={slotType}
        slotSize={slotSize}
        onPlay={(row) => {
          if (row.kind === "song") openRecognize({ kind: "match", match: row.song.match });
        }}
        onMenu={(row) => {
          if (row.kind === "song") openRemove(row.song);
        }}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}
      />
    </View>
  );
}
