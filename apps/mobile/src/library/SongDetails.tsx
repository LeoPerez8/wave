import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import {
  ICON,
  songDetailLines,
  songFileLines,
  type SongDetailOpens,
  type SongDetailValue,
  type SongEditAction,
  type SongFile,
} from "@wave/core";
import type { DetailedSong } from "@wave/client/songDetails";
import * as Haptics from "expo-haptics";
import { Pressable, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { countInteraction } from "@/lib/interactionCounts";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { MenuRow } from "@/overlay/MenuRow";
import { followUp, openOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import { openReleaseDate, shownReleaseDate } from "./ReleaseDateSheet";
import type { ReleaseDateSong } from "./releaseSong";
import { openGenre } from "./routes";
import { takeSongDetails, type KnownSongDetails } from "./songDetailsAhead";

/** How far a touched value dims: as far as a menu's row does. */
const PRESSED_OPACITY = 0.65;

/** One value of a line, on its right: a tap opens what it [opens], with a chevron to say so. */
function Value({ value, onPress }: { value: SongDetailValue; onPress: (() => void) | null }) {
  const chevron = useThemeColor("tertiary");
  const words = (
    <Text variant="body" className="shrink text-right">
      {value.text}
      {value.note !== null && (
        <Text variant="body" tone="secondary">
          {` ${value.note}`}
        </Text>
      )}
    </Text>
  );
  if (onPress === null)
    return (
      <View accessible accessibilityLabel={value.spoken}>
        {words}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value.spoken}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
    >
      <View className="min-h-12 flex-row items-center justify-end" style={{ gap: CELL / 2 }}>
        {words}
        <View className="shrink-0" style={{ marginRight: -CELL / 2 }}>
          <IconChevronRight
            size={ICON.settings.size}
            color={chevron}
            strokeWidth={ICON.menu.stroke}
          />
        </View>
      </View>
    </Pressable>
  );
}

/** The song's file: its format, bitrate and size, then its folder (Core's `songFileLines`). */
function FileDetails({ file }: { file: SongFile }) {
  const { language, strings } = useLocalisation();
  const { facts, folder } = songFileLines(file, language);
  return (
    <View accessible style={{ paddingVertical: CELL * 1.5, gap: CELL / 2 }}>
      <Text variant="footnote" tone="secondary">
        {strings.itemActions.file}
      </Text>
      <Text variant="subheadline">{facts}</Text>
      <Text variant="footnote" tone="secondary">
        {folder}
      </Text>
    </View>
  );
}

/** The song a Song Details card is about. */
export interface SongDetailsOf {
  /** As its details are read (`songDetailsAhead`). */
  readonly detailed: DetailedSong;
  /** As its release date is shown and typed. */
  readonly release: ReleaseDateSong;
  /** Its file's path as the menu had it, for a read that failed; null without a file. */
  readonly path: string | null;
  /** The edits that apply to it (Core's `itemActions`, `ytSongActions`). */
  readonly edits: readonly SongEditAction[];
  /** What Fix Song does. */
  readonly fix: () => void;
}

/** The card, drawn once with what [known] says: it never grows while it's open. */
const openCard = (
  { release, path, edits, fix }: SongDetailsOf,
  { read, genres }: KnownSongDetails,
  anchor: ReturnType<typeof pressedRect>,
): void => {
  const { language, strings } = currentLocalisation();
  const { labels } = strings.itemActions;
  const lines = songDetailLines(
    {
      genres,
      plays: read?.plays ?? 0,
      lastPlayedAt: read?.lastPlayedAt ?? null,
      releaseDate: shownReleaseDate(release),
    },
    Date.now(),
    language,
  );
  const file = read === null ? path !== null && { path } : read.file;
  const fixes = edits.includes("fixSong");
  const run = (opens: SongDetailOpens): void => {
    if (opens.kind === "releaseDate") openReleaseDate(release);
    else leaveNowPlayingFor(() => openGenre(opens.genreId));
  };
  openOverlay({
    label: labels.editSong,
    anchor,
    render: (close) => (
      <>
        <CatalogLine header className="mb-2">
          {labels.editSong}
        </CatalogLine>
        {lines.map(({ label, values }, index) => (
          <View key={label}>
            <View
              className="flex-row"
              style={{ gap: CELL * 1.5, minHeight: grid.row, paddingVertical: CELL / 2 }}
            >
              {/* Read with each value. */}
              <View
                className="min-h-12 justify-center self-start"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Text variant="body" tone="secondary">
                  {label}
                </Text>
              </View>
              <View className="flex-1 justify-center">
                {values.map((value) => (
                  <Value
                    key={value.text}
                    value={value}
                    onPress={
                      value.opens === null
                        ? null
                        : () => {
                            countInteraction("menuAction");
                            void Haptics.selectionAsync();
                            close();
                            run(value.opens!);
                          }
                    }
                  />
                ))}
              </View>
            </View>
            {(index < lines.length - 1 || file || fixes) && <Hairline />}
          </View>
        ))}
        {file && <FileDetails file={file} />}
        {file && fixes && <Hairline />}
        {fixes && (
          <MenuRow
            action="fixSong"
            label={labels.fixSong}
            divider={false}
            onPress={() => {
              close();
              fix();
            }}
          />
        )}
      </>
    ),
  });
};

/**
 * A song's Song Details card (docs/spec.md, Now Playing, story 37c): what Wave knows of it, a line
 * each (Core's `songDetailLines`), then its file's details and Fix Song where they apply. A genre
 * opens its page and the release date its editor, each closing the card first. The menu that offers
 * it has started the reads (`prepareSongDetails`); a tap before they answer waits for them alone.
 */
export const openSongDetails = (song: SongDetailsOf): void => {
  const known = takeSongDetails(song.detailed);
  const anchor = pressedRect();
  if (known instanceof Promise)
    void followUp(() => known.then((answer) => openCard(song, answer, anchor)));
  else openCard(song, known, anchor);
};
