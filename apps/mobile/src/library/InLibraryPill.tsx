import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON, inLibraryFilter, type MixedSong } from "@wave/core";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useSightedStore } from "@/lib/screenSight";
import { useFavoriteWithoutFileVideos } from "@/library/favorites";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { createInLibraryVisits, type InLibraryVisit } from "@/library/inLibraryVisits";

/** Each artist's visit: their page and its Songs screen share the filter. */
const openVisits = new Map<string, InLibraryVisit>();
const visits = createInLibraryVisits(openVisits);

/** What an artist screen shows with In Library (`useInLibrary`). */
export type InLibrary<R> = {
  /** The rows to show, play and count: narrowed while the filter is on. */
  readonly rows: readonly R[];
  /** Whether [rows] are narrowed: the filter is offered and on. */
  readonly narrowed: boolean;
  /** The pill, or null where it isn't offered. */
  readonly pill: ReactNode;
};

/**
 * In Library over the artist [key]'s [rows] (`artistSongOrder`'s order), for
 * their page and its Songs screen: off as a visit starts, kept while either
 * stays open. While [settled] is false (the songs still loading) the pill
 * doesn't show; once settled, a filter that isn't offered turns off, so a pill
 * that comes back shows off. A screen out of sight doesn't follow the filter
 * (`useSightedStore`) and catches up when it shows.
 */
export const useInLibrary = <R extends MixedSong>(
  key: string,
  rows: readonly R[],
  settled: boolean,
): InLibrary<R> => {
  useEffect(() => visits.hold(key), [key]);
  const onNow = useCallback(() => visits.on(key), [key]);
  const on = useSightedStore(visits.subscribe, onNow);
  const toggle = useCallback(() => visits.toggle(key), [key]);
  const favoriteVideos = useFavoriteWithoutFileVideos();
  const filtered = useMemo(
    () => inLibraryFilter(rows, favoriteVideos, on),
    [rows, favoriteVideos, on],
  );
  const { offered } = filtered;
  useEffect(() => {
    if (settled) visits.offer(key, offered);
  }, [key, settled, offered]);
  const narrowed = offered && on;
  const pill = useMemo(
    () => (offered && settled ? <InLibraryPill on={narrowed} onToggle={toggle} /> : null),
    [offered, settled, narrowed, toggle],
  );
  return { rows: filtered.rows, narrowed, pill };
};

/**
 * Play and Shuffle ([children]) with [pill] (`useInLibrary`'s) under them, the
 * same on every artist head: the YouTube Music head's gap between them and
 * nothing under the pill, so the head's own bottom padding follows it as it
 * follows Play and Shuffle without one.
 */
export function WithInLibraryPill({ pill, children }: { pill: ReactNode; children: ReactNode }) {
  if (pill == null) return children;
  return (
    <View style={{ gap: CELL }}>
      {children}
      {pill}
    </View>
  );
}

/**
 * In Library: narrows an artist's songs to the ones in the Library (Core's
 * `inLibraryFilter`). A toggle drawn at the full 48dp target, its label in
 * Body 500 as Play's: outlined in the separator tone while off, filled in the
 * accent with a check while on. Its edge sits on the margin under Play's glyph.
 */
function InLibraryPill({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const { strings } = useLocalisation();
  const label = strings.library.inLibrary;
  const outline = useThemeColor("separator");
  return (
    <TextButton
      variant="pill"
      tone="primary"
      label={label}
      accessibilityLabel={label}
      selected={on}
      onPress={onToggle}
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: CELL * 2,
        borderWidth: 1,
        borderColor: on ? "transparent" : outline,
        ...(on ? {} : { backgroundColor: "transparent" }),
      }}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL }}>
          {on && <IconCheck size={ICON.small.size} color={color} strokeWidth={ICON.small.stroke} />}
          <Text variant="body" weight={500} tone="none" style={{ color }}>
            {label}
          </Text>
        </View>
      )}
    </TextButton>
  );
}
