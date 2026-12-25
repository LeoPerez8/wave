import IconDots from "@tabler/icons-react-native/IconDots";
import { canTakeOut, formatDate, madeForYouName, type TakeOutId } from "@wave/core";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { cloneElement, useCallback, useMemo, type ReactElement } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { IconButton } from "@/components/IconButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { router } from "@/lib/timingRouter";
import { useListScroll } from "@/lib/useListScroll";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { emptyTakenOut, restoreToSmartPlaylist } from "@/madeForYou/takeOutSongs";
import { useTakenOutSongs, type TakenOutRow } from "@/madeForYou/takenOutReads";
import { pressedRect } from "@/motion/pressedRect";
import { confirmAction } from "@/overlay/alert";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { openTrackActions } from "@/playback/ActionsMenu";
import { playDiscoverSongs } from "@/playback/actions";
import { SongList } from "@/songs/SongList";
import type { SongRowPresentation } from "@/songs/songListModel";
import { librarySongEntry } from "@/songs/songListSources";

const NONE: readonly TakenOutRow[] = [];
/** Its songs play as the Library's do: they aren't the smart playlist's now. */
const CONTEXT = { kind: "songs", id: null } as const;
const key = (row: TakenOutRow) => row.key;
const entry = (row: TakenOutRow) => librarySongEntry(row.song);

/** Empty List: every song back in [id], after a question. */
const askToEmpty = async (id: TakeOutId) => {
  const { strings } = currentLocalisation();
  const text = strings.madeForYou.takenOut;
  if (
    await confirmAction({
      title: text.emptyQuestion,
      message: text.emptyMessage(madeForYouName(id, strings)),
      action: { label: text.empty },
    })
  )
    emptyTakenOut(id);
};

/**
 * A smart playlist's Removed from This Playlist (#2821), in the Graveyard's look: the songs taken
 * out of Forgotten favorites, Just arrived or Never played that the Library has, newest first,
 * each with "Removed on Dec 3", playback and the song's full menu with Restore. The ⋯ offers
 * Empty List, which asks first and brings every song back. Once its last song leaves, the screen
 * goes back. Another id (an old link) shows nothing and goes back.
 */
export default function TakenOutSongsScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  return canTakeOut(id) ? <TakenOutSongs id={id} /> : <GoBack />;
}

function GoBack() {
  useFocusEffect(
    useCallback(() => {
      if (router.canGoBack()) router.back();
    }, []),
  );
  return <View className="flex-1 bg-background" />;
}

function TakenOutSongs({ id }: { id: TakeOutId }) {
  const read = useTakenOutSongs(id);
  const rows = read ?? NONE;
  const { language, strings } = useLocalisation();
  const text = strings.madeForYou.takenOut;
  const bottom = useChromeInset();
  const { listProps } = useListScroll(0);
  const songs = useMemo(
    () => rows.map((row) => ({ source: "library", track: row.song }) as const),
    [rows],
  );
  // With the last one back the menu row hides, so the screen goes back; only while in front.
  const empty = read?.length === 0;
  useFocusEffect(
    useCallback(() => {
      if (empty && router.canGoBack()) router.back();
    }, [empty]),
  );
  const decorate = useCallback(
    (row: ReactElement, item: TakenOutRow) => {
      const line = text.removedOn(
        formatDate(language, item.at, { day: "numeric", month: "short" }),
      );
      const shown = row as ReactElement<SongRowPresentation>;
      return cloneElement(shown, {
        secondLine: line,
        accessibilityLabel: `${shown.props.accessibilityLabel}, ${line}`,
      });
    },
    [language, text],
  );
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={text.title} />
      {rows.length > 0 && (
        <View className="items-end px-4">
          <IconButton
            icon={IconDots}
            label={text.actions}
            opensMenu
            onPress={() => {
              openOverlay({
                label: text.title,
                anchor: pressedRect(),
                render: (close) => (
                  <MenuChoices
                    cards={[]}
                    entries={[
                      {
                        action: "emptyTakenOut",
                        label: text.empty,
                        onPress: () => {
                          close();
                          void askToEmpty(id);
                        },
                      },
                    ]}
                  />
                ),
              });
            }}
          />
        </View>
      )}
      <SongList
        {...listProps}
        data={rows}
        keyExtractor={key}
        song={entry}
        context={CONTEXT}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}
        onPlay={(row) => void playDiscoverSongs(songs, rows.indexOf(row), CONTEXT)}
        onMenu={(row, options) =>
          openTrackActions(row.song, {
            ...options,
            extraEntries: [
              ...(options.extraEntries ?? []),
              {
                action: "restoreTakenOut",
                label: text.restore,
                onPress: () => restoreToSmartPlaylist(id, [row.key]),
              },
            ],
          })
        }
        decorateRow={decorate}
      />
    </View>
  );
}
