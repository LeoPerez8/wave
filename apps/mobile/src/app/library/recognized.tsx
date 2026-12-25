import {
  formatTime,
  recognizedSongArtwork,
  recognizedSongDays,
  type PlaylistFindText,
  type AppLanguage,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { useEffect, useMemo, useRef } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import type { TitleLongPress } from "@/components/TitleLongPress";
import { ScreenHeader } from "@/components/ScreenHeader";
import { FindFrame, FindHead, useFindInLegendList } from "@/library/FindInPlaylist";
import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { router } from "@/lib/timingRouter";
import {
  recognizedRowKey,
  useRecognizedSelection,
  type RecognizedRow,
} from "@/library/recognizedSelection";
import { openRecognizedSongMenu } from "@/library/recognizedSongMenu";
import {
  clearRecognizedSongs,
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
import type { SongListEntry } from "@/songs/songListSources";

const slotType = (row: RecognizedRow): string => row.kind;
/** Day headings size themselves. */
const slotSize = (): undefined => undefined;
/** Nothing here plays from the list: a tap opens the Recognize card on its match. */
const RECOGNIZED_CONTEXT = { kind: "search", id: null } as const;

const NO_SONGS: readonly RecognizedSongEntry[] = [];

/** What finds a match: what Shazam named. */
const findText = ({ match }: RecognizedSongEntry): PlaylistFindText => ({
  title: match.song.title,
  artist: match.song.artist,
});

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
                  if (confirmed) void clearRecognizedSongs();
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
 * notification does; a long press offers Select and Remove, and the title's options Clear history.
 */
export default function RecognizedSongsScreen() {
  const { language, strings } = useLocalisation();
  const songs = useRecognizedSongs();
  useScreenContent(songs !== null);
  const bottom = useChromeInset();
  const list = useRef<LegendListRef>(null);
  const find = useFindInLegendList(list, songs ?? NO_SONGS, findText, true);
  const { listProps, scroll, scrollRef } = useListScroll(find.initialOffset);
  const rows = useMemo(
    () =>
      recognizedSongDays(find.shown, undefined, language).flatMap<RecognizedRow>((day) => [
        { kind: "day", key: `day:${day.key}`, title: day.title },
        ...day.songs.map((song): RecognizedRow => ({ kind: "song", key: `song:${song.id}`, song })),
      ]),
    [find.shown, language],
  );
  const { selection, dragSelect } = useRecognizedSelection(rows, list, { scrollRef, scroll });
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
      <FindFrame find={find} of="recognized">
        <SongList
          {...listProps}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialScrollOffset={find.initialScrollOffset}
          ListHeaderComponent={<FindHead find={find} header={null} of="recognized" />}
          ref={list}
          className="flex-1"
          data={rows}
          keyExtractor={recognizedRowKey}
          song={(row) => (row.kind === "song" ? songEntry(row.song, language) : null)}
          context={RECOGNIZED_CONTEXT}
          selection={selection}
          dragSelect={dragSelect}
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
          onMenu={(row, options) => {
            if (row.kind === "song") openRecognizedSongMenu(row.song, options);
          }}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottom,
            minHeight: find.minHeight,
          }}
        />
      </FindFrame>
    </View>
  );
}
