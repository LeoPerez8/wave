import { rowIcon } from "@/components/rowIcon";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import IconX from "@tabler/icons-react-native/IconX";
import { ICON, joinArtists, MOTION_MS, RADIUS, type OpenedResult } from "@wave/core";
import type { RecentSearch } from "@wave/client/db/recentSearches";
import { artworkUri } from "@wave/client/artworkUri";
import { useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
} from "react-native-reanimated";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { leaveContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import { ArtistImage } from "@/catalog/ArtistImage";
import { Artwork } from "@/catalog/Artwork";
import { CardRow } from "@/catalog/cards/CardParts";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { useScreenSight } from "@/lib/screenSight";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { openRecentResult } from "./openRecent";
import { openRecentMenu } from "./recentMenu";
import { clearRecentSearches, removeRecentSearch, useRecentSearches } from "./recentSearches";

const RowSearch = rowIcon(IconSearch);
const RowX = rowIcon(IconX);

/** The name a row leads with, which its × says too. */
const nameOf = (entry: RecentSearch): string => {
  if (entry.kind === "text") return entry.query;
  const { result } = entry;
  if (result.kind === "artist") return result.name;
  return result.kind === "song" && result.source === "stream" ? result.song.title : result.title;
};

/** An opened result's row, drawn whole from what the list kept: no cover is looked up for it. */
function OpenedRow({
  name,
  result,
  onPress,
  onLongPress,
}: {
  name: string;
  result: OpenedResult;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { strings } = useLocalisation();
  if (result.kind === "artist")
    return (
      <CardRow
        lead={<ArtistImage artist={result} size={grid.rowCover} />}
        title={name}
        spokenDetail={strings.library.artistRow}
        onPress={onPress}
        onLongPress={onLongPress}
      />
    );
  const cover =
    result.kind === "song" && result.source === "stream"
      ? (result.song.artworkUrl ?? undefined)
      : artworkUri(result);
  const detail =
    result.kind === "album"
      ? strings.library.albumRow(result.artist)
      : strings.library.songRow(
          result.source === "stream" ? joinArtists(result.song.artists) : result.artist,
        );
  return (
    <CardRow
      lead={<Artwork uri={cover} size={grid.rowCover} radius={RADIUS.row} />}
      title={name}
      detail={detail}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  );
}

/** A text's row: Search's glyph where the others have their cover, at their height. */
function TextRow({ query, onPress }: { query: string; onPress: () => void }) {
  const secondary = useThemeColor("secondary");
  return (
    <CardRow
      lead={
        <View className="items-center" style={{ width: grid.rowCover }}>
          <RowSearch size={ICON.small.size} color={secondary} strokeWidth={ICON.small.stroke} />
        </View>
      }
      title={query}
      onPress={onPress}
    />
  );
}

/** A row and its ×, a button of its own beside it, so TalkBack reaches both. */
function RecentRow({
  name,
  entry,
  children,
}: {
  name: string;
  entry: RecentSearch;
  children: ReactNode;
}) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center">
      <View className="flex-1">{children}</View>
      <IconButton
        icon={RowX}
        tone="secondary"
        label={strings.playbackText.removeValueFromRecentSearches(name)}
        onPress={() => removeRecentSearch(entry)}
      />
    </View>
  );
}

/**
 * What Search shows with nothing typed: the texts searched and the artists, albums and songs
 * opened, newest first. A text is searched again with [onPick]; an opened result opens or plays
 * (`openRecentResult`), and its long press opens its menu (`openRecentMenu`). × takes one row off, Clear all of them.
 */
export function RecentSearchList({ onPick }: { onPick: (query: string) => void }) {
  const { strings } = useLocalisation();
  const recent = useRecentSearches();
  const bottom = useChromeInset();
  const sight = useScreenSight();
  const visible = useSyncExternalStore(sight.subscribe, sight.visible);
  const reduced = useReducedMotion();
  const motion = visible && !reduced;
  if (recent === null) return null;
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      <Animated.View
        key={recent.length === 0 ? "empty" : "history"}
        style={StyleSheet.absoluteFill}
        entering={
          motion
            ? FadeIn.duration(motionDuration(MOTION_MS.searchCrossfade)).reduceMotion(
                ReduceMotion.Never,
              )
            : undefined
        }
        exiting={
          motion
            ? FadeOut.duration(motionDuration(MOTION_MS.searchCrossfade)).reduceMotion(
                ReduceMotion.Never,
              )
            : undefined
        }
      >
        {recent.length === 0 ? (
          <EmptyState
            icon={IconSearch}
            title={strings.playbackText.searchYourLibrary}
            message={strings.playbackText.findSongsAlbumsArtistsGenresAndPlaylists}
          />
        ) : (
          <HeldScrollView
            className="flex-1"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}
          >
            {/* The label sits 8dp over its first row; Clear shares its bottom edge and keeps a 48dp target through slop. */}
            <View
              className="mb-2 flex-row items-end justify-between"
              style={{ paddingTop: CELL * 1.5 }}
            >
              <CatalogLine header>{strings.playbackText.recentSearches}</CatalogLine>
              <TextButton
                label={strings.playbackText.clear}
                tone="secondary"
                onPress={() => void clearRecentSearches()}
                style={{ minHeight: 0 }}
                hitSlop={{ top: CELL * 3, bottom: CELL / 4 }}
              />
            </View>
            <LayoutAnimationConfig skipExiting>
              <View collapsable={false}>
                {recent.map((entry) => {
                  const name = nameOf(entry);
                  return (
                    <Animated.View
                      layout={motion ? rowTransition : undefined}
                      exiting={motion ? leaveContent : undefined}
                      key={entry.kind === "text" ? `text:${entry.query}` : `opened:${entry.id}`}
                    >
                      <RecentRow name={name} entry={entry}>
                        {entry.kind === "text" ? (
                          <TextRow query={name} onPress={() => onPick(name)} />
                        ) : (
                          <OpenedRow
                            name={name}
                            result={entry.result}
                            onPress={() => void openRecentResult(entry)}
                            onLongPress={() => openRecentMenu(entry)}
                          />
                        )}
                      </RecentRow>
                    </Animated.View>
                  );
                })}
              </View>
            </LayoutAnimationConfig>
          </HeldScrollView>
        )}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}
