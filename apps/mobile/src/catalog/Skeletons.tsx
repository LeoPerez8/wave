import { ICON, RADIUS, fullRadius } from "@wave/core";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import {
  CELL,
  compactRowHeight,
  FOOTNOTE_LINE,
  grid,
  lengthUnderTitle,
  SUBHEADLINE_LINE,
  twoLineRowHeight,
} from "./grid";
import { useLocalisation } from "@/localisation/localisation";
import { SkeletonLine as Line } from "./SkeletonLine";

/*
 * Placeholders in the shape of what's coming, while online content loads.
 * They hold still: an animated pulse would make the glass chrome re-blur on
 * every frame (issue #93), and stillness is what reduce motion asks for anyway.
 */

/** Hides a placeholder from screen readers: its group (or the page) says it's loading. */
const HIDDEN = {
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
} as const;

/**
 * Placeholders heard as one element: a screen reader reads [label]
 * ("Loading songs") and that it's busy, and nothing inside.
 */
export function SkeletonGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessible accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <View {...HIDDEN}>{children}</View>
    </View>
  );
}

/** As `SongRow`'s thumbnail. */
const THUMB = grid.rowCover;

/** As `SongRow`'s gap between its cells. */
const ROW_GAP = CELL * 1.5;

/** The background disc that cuts a song card's corner (`leading` "card"). */
const DISC = CELL * 2.5;

/**
 * What ends a track row: `SongRow`'s length, or an Up Next
 * row's two cells (remove and the drag handle, `nowPlaying/QueueView.tsx`).
 */
type SkeletonTrailing = "length" | "queue";

/**
 * A track row's leading: a square cover, a song card's cover (Search's and the artist page's
 * songs), a number, or a ranking's number before its cover (the artist page's Popular).
 */
type TrackLeading = "artwork" | "card" | "number" | "rankedCard";

/**
 * A track row's stand-in, laid out as `SongRow` is: the leading cover square
 * (or a numbered list's number), two lines and the
 * length, which large text takes off the end as `SongRow` does; or as an Up Next row is, ending in the space of its two cells.
 */
function TrackRowSkeleton({
  leading = "artwork",
  trailing = "length",
}: {
  leading?: TrackLeading;
  trailing?: SkeletonTrailing;
}) {
  const { fontScale } = useWindowDimensions();
  const rowHeight = twoLineRowHeight(fontScale);
  const scale = Math.max(1, fontScale);
  const start = (
    <>
      {leading === "rankedCard" && (
        <View style={{ width: grid.rankCell }}>
          <Line lineHeight={22} width="60%" />
        </View>
      )}
      {leading === "rankedCard" ? (
        <View className="bg-fill" style={{ width: THUMB, height: THUMB, borderRadius: CELL / 2 }} />
      ) : leading !== "number" ? (
        // A song card's cover has 4dp corners; the others are square.
        <View
          className="bg-fill"
          style={{ width: THUMB, height: THUMB, borderRadius: leading === "card" ? CELL / 2 : 0 }}
        >
          {leading === "card" && (
            <View
              className="bg-background"
              style={{
                position: "absolute",
                width: DISC,
                height: DISC,
                borderRadius: fullRadius(DISC),
                right: -4,
                bottom: -4,
              }}
            />
          )}
        </View>
      ) : (
        <View style={{ width: grid.stateCell }}>
          <Line lineHeight={22} width="50%" />
        </View>
      )}
      <View className="flex-1">
        <Line lineHeight={SUBHEADLINE_LINE * scale} width="60%" />
        <Line lineHeight={FOOTNOTE_LINE * scale} width="40%" />
      </View>
    </>
  );
  if (trailing === "queue")
    // As an Up Next row: the gap only runs between cover and lines, its end cells sit flush.
    return (
      <View className="flex-row items-center" style={{ height: rowHeight }}>
        <View className="flex-1 flex-row items-center" style={{ gap: ROW_GAP }}>
          {start}
        </View>
        <View style={{ width: grid.upNextTrailing }} />
      </View>
    );
  return (
    <View className="flex-row items-center" style={{ height: rowHeight, gap: ROW_GAP }}>
      {start}
      {!lengthUnderTitle(fontScale) && (
        <View style={{ width: CELL * 5 * scale }}>
          <Line lineHeight={18 * scale} width="70%" />
        </View>
      )}
    </View>
  );
}

/** As `IconButton`: a 48dp target around a 24dp glyph. */
const CONTROL = 48;

/**
 * A track row with icon controls after it (a playlist recommendation's Add
 * and Dismiss) standing in for one that is on its way: `SongRow`'s stand-in
 * followed by [controls] 48dp cells, each with a 24dp glyph's square, so it
 * is exactly as tall and wide as the row it replaces. Screen readers skip
 * it; its container says what is busy.
 */
export function ControlledTrackRowSkeleton({ controls }: { controls: number }) {
  const { fontScale } = useWindowDimensions();
  return (
    <View
      {...HIDDEN}
      className="flex-row items-center"
      style={{ height: twoLineRowHeight(fontScale) }}
    >
      <View className="flex-1">
        <TrackRowSkeleton />
      </View>
      {Array.from({ length: controls }, (_, index) => (
        <View
          key={index}
          className="items-center justify-center"
          style={{ width: CONTROL, height: CONTROL }}
        >
          <View
            className="bg-fill"
            style={{
              width: ICON.button.size,
              height: ICON.button.size,
              borderRadius: fullRadius(ICON.button.size),
            }}
          />
        </View>
      ))}
    </View>
  );
}

/** Related's rows' stand-in, as a compact `SongRow`: a 44dp cover and two lines, no length. */
export function CompactTrackSkeletons({ count }: { count: number }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const cover = grid.compactCover;
  return (
    <SkeletonGroup label={strings.library.loadingSongs}>
      {Array.from({ length: count }, (_, index) => (
        <View
          key={index}
          className="flex-row items-center"
          style={{ height: compactRowHeight(fontScale), gap: ROW_GAP }}
        >
          <View
            className="bg-fill"
            style={{ width: cover, height: cover, borderRadius: RADIUS.row }}
          />
          <View className="flex-1">
            <Line lineHeight={SUBHEADLINE_LINE * fontScale} width="60%" />
            <Line lineHeight={FOOTNOTE_LINE * fontScale} width="40%" />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

/** How many skeleton rows stand for songs to come. */
export const SKELETON_ROWS = 3;

/** [count] track row skeletons, heard as one busy group ("Loading songs"). */
export function TrackSkeletons({
  label,
  count = SKELETON_ROWS,
  leading,
  trailing,
}: {
  label?: string;
  count?: number;
  leading?: TrackLeading;
  trailing?: SkeletonTrailing;
}) {
  const { strings } = useLocalisation();
  return (
    <SkeletonGroup label={label ?? strings.library.loadingSongs}>
      {Array.from({ length: count }, (_, index) => (
        <TrackRowSkeleton key={index} leading={leading} trailing={trailing} />
      ))}
    </SkeletonGroup>
  );
}

/**
 * An album card's stand-in, laid out as `AlbumCard` is at [size]: the square
 * cover with 6dp corners, then the title line and the artist line under it.
 */
export function AlbumCardSkeleton({ size, fontScale = 1 }: { size: number; fontScale?: number }) {
  return (
    <View style={{ width: size }}>
      <View className="bg-fill" style={{ width: size, height: size, borderRadius: CELL * 0.75 }} />
      <View style={{ paddingTop: CELL * 1.5 }}>
        <Line lineHeight={22 * Math.max(1, fontScale)} width="85%" />
        <Line lineHeight={18 * Math.max(1, fontScale)} width="50%" />
      </View>
    </View>
  );
}

/** A song tile's cover, play-disc space and two caption lines, as `SongCard` draws them. */
export function SongCardSkeleton({ size, fontScale }: { size: number; fontScale: number }) {
  const disc = size * (28 / 104);
  const inset = size * (8 / 104);
  return (
    <View style={{ width: size }}>
      <View className="bg-fill" style={{ width: size, height: size, borderRadius: CELL / 2 }}>
        <View
          className="bg-background"
          style={{
            position: "absolute",
            width: disc,
            height: disc,
            borderRadius: disc / 2,
            right: inset,
            bottom: inset,
          }}
        />
      </View>
      <View style={{ paddingTop: CELL * 1.5 }}>
        <Line lineHeight={22 * Math.max(1, fontScale)} width="85%" />
        <Line lineHeight={18 * Math.max(1, fontScale)} width="50%" />
      </View>
    </View>
  );
}

/** How many skeleton tiles stand for releases to come: enough to run past the screen's edge. */
export const SKELETON_TILES = 3;

/** One Play or Shuffle action's stand-in: its icon and its label. */
function ActionSkeleton() {
  return (
    <View className="flex-row items-center" style={{ gap: CELL }}>
      <View className="bg-fill" style={{ width: 24, height: 24 }} />
      <View style={{ width: CELL * 7 }}>
        <Line lineHeight={22} width="100%" />
      </View>
    </View>
  );
}

/**
 * Play and Shuffle's stand-in, on a line as tall as theirs. Screen readers
 * skip it: the songs' skeleton below says the page is loading.
 */
export function PlayShuffleSkeleton({ centred = false }: { centred?: boolean } = {}) {
  return (
    <View
      {...HIDDEN}
      className={
        centred ? "flex-row items-center justify-center self-stretch" : "flex-row items-center"
      }
      style={{ minHeight: 48, columnGap: CELL * 4 }}
    >
      <ActionSkeleton />
      <ActionSkeleton />
    </View>
  );
}

/**
 * A line of text's stand-in that screen readers skip (a page head's detail
 * line, a name not known yet), [width] wide, as tall as its type's line.
 */
export function HiddenSkeletonLine({
  lineHeight,
  width,
}: {
  lineHeight: number;
  width: `${number}%`;
}) {
  return (
    <View {...HIDDEN}>
      <Line lineHeight={lineHeight} width={width} />
    </View>
  );
}

/**
 * A picture's stand-in that screen readers skip (a page head's cover or
 * portrait not known yet): a still fill box, [width] by [height], rounded by
 * [radius].
 */
export function HiddenSkeletonBox({
  width,
  height,
  radius,
}: {
  width: number;
  height: number;
  radius?: number;
}) {
  return <View {...HIDDEN} className="bg-fill" style={{ width, height, borderRadius: radius }} />;
}
