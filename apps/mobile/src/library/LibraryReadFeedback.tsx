import { enterContent, MotionSlot } from "@/motion/MotionSlot";
import { useReducedMotion } from "@/motion/motionDuration";
import { useState, type ReactNode } from "react";
import Animated from "react-native-reanimated";
import type { Catalogue, LibraryQueryState } from "@wave/core";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL, FOOTNOTE_LINE, grid, SUBHEADLINE_LINE, twoLineRowHeight } from "@/catalog/grid";
import { SkeletonLine } from "@/catalog/SkeletonLine";
import { AlbumCardSkeleton, SkeletonGroup, TrackSkeletons } from "@/catalog/Skeletons";
import { useChromeInset } from "@/chrome/chrome";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";

import { retryLibraryQuery } from "./sharedQueries";

type Shape = "songs" | "albums" | "artists" | "genres";

/** The list being read, which names it in the loading and failure lines. */
type ReadList = keyof Catalogue["library"]["loadingList"];

/** Still placeholders matching the list ahead, without preparing any Library data. */
function LoadingList({ list, shape }: { list: ReadList; shape: Shape }) {
  const { width, fontScale } = useWindowDimensions();
  const loading = useLocalisation().strings.library.loadingList[list];
  if (shape === "songs") return <TrackSkeletons label={loading} />;
  const tile = Math.max(0, (width - grid.margin * 2 - grid.gutter) / 2);
  return (
    <SkeletonGroup label={loading}>
      {shape === "albums" ? (
        <View className="flex-row" style={{ gap: grid.gutter }}>
          <AlbumCardSkeleton size={tile} fontScale={fontScale} />
          <AlbumCardSkeleton size={tile} fontScale={fontScale} />
        </View>
      ) : (
        Array.from({ length: 3 }, (_, index) => (
          <View
            key={index}
            className="flex-row items-center"
            style={{ height: twoLineRowHeight(fontScale), gap: CELL * 1.5 }}
          >
            {shape === "artists" && (
              <View
                className="bg-fill"
                style={{
                  width: grid.rowCover,
                  height: grid.rowCover,
                  borderRadius: grid.rowCover / 2,
                }}
              />
            )}
            <View className="flex-1">
              <SkeletonLine lineHeight={SUBHEADLINE_LINE * Math.max(1, fontScale)} width="60%" />
              <SkeletonLine lineHeight={FOOTNOTE_LINE * Math.max(1, fontScale)} width="40%" />
            </View>
          </View>
        ))
      )}
    </SkeletonGroup>
  );
}

/**
 * First-read feedback alongside the parent's shared query subscription. Failure
 * is distinct from an empty answer; Retry repeats only that query, once.
 */
export function LibraryReadFeedback({
  queryKey,
  state,
  list,
  shape = "songs",
  scan = false,
}: {
  queryKey: string;
  /** Where its first read is (`useLibraryQueryState`), read by the screen that asks for it. */
  state: LibraryQueryState;
  /** The list being read, which its loading and failure lines name. */
  list: ReadList;
  shape?: Shape;
  scan?: boolean;
}) {
  const bottomInset = useChromeInset();
  useScreenContent(state === "error");
  return (
    <ScrollView
      className="flex-1"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
    >
      {scan && <ScanProgressBanner />}
      <LibraryReadNote queryKey={queryKey} state={state} list={list} shape={shape} />
    </ScrollView>
  );
}

/**
 * The list that takes the feedback's place. [waited]: the feedback was on screen, so the list
 * fades in; one read by the screen's first frame is simply there.
 */
export function ReadList({ waited, children }: { waited: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  // Settled as it mounts, so the list under it never mounts again.
  const [fades] = useState(waited && !reduced);
  if (!fades) return children;
  return (
    <Animated.View className="flex-1" entering={enterContent}>
      {children}
    </Animated.View>
  );
}

/** Whether a screen's first frame showed the feedback, its [read] not in yet. */
export const useWaited = (waiting: boolean): boolean => useState(waiting)[0];

/** Inline feedback keeps Find's field, query and keyboard reachable during a read or retry. */
export function LibraryReadNote({
  queryKey,
  state,
  list,
  shape = "songs",
  onRetry = () => retryLibraryQuery(queryKey),
}: {
  queryKey: string;
  state: LibraryQueryState;
  list: ReadList;
  shape?: Shape;
  /** What Try Again does, when more than [queryKey]'s read may have failed. */
  onRetry?: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <MotionSlot swapKey={state}>
      {state === "ready" ? null : state === "error" ? (
        <View style={{ gap: CELL, paddingTop: CELL * 3 }}>
          <Text variant="subheadline" tone="secondary" accessibilityLiveRegion="polite">
            {strings.library.couldntLoadList[list]}
          </Text>
          <TextButton label={strings.library.tryAgain} onPress={onRetry} />
        </View>
      ) : (
        <LoadingList list={list} shape={shape} />
      )}
    </MotionSlot>
  );
}
