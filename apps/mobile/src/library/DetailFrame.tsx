import IconStack2 from "@tabler/icons-react-native/IconStack2";
import type { ReactNode } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { CompactTitleFrame } from "@/components/CompactTitle";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { PageTopGradient } from "@/pageGradient/PageGradient";

type Props<A> = {
  /** `undefined` while loading, `null` once the item left the library. */
  detail: A | null | undefined;
  /** What it is, for the gone and loading states. */
  noun: "genre" | "playlist";
  actions?: (detail: A) => ReactNode;
  title?: (detail: A) => string;
  /** The title the content scrolls away, for beside Back; its list runs `useCompactTitleList`. */
  compactTitle?: (detail: A) => string | undefined;
  /**
   * Its cover's artwork path (null without one, "loading" until known), for the page-top
   * gradient's colours; a page without it takes the playing song's.
   */
  cover?: (detail: A) => string | null | undefined;
  /** The gone state's message, when "its files are gone" isn't why (a deleted playlist). */
  goneMessage?: string;
  /** The flight that brings the title from the row tapped (`ScreenHeader`). */
  titleFlight?: string | undefined;
  children: (detail: A) => ReactNode;
};

/**
 * A pushed detail screen: Back (and the title), then the content once it has loaded, under
 * the page-top gradient from its [cover].
 */
export function DetailFrame<A>({
  detail,
  noun,
  actions,
  title,
  compactTitle,
  cover,
  goneMessage,
  titleFlight,
  children,
}: Props<A>) {
  const { strings } = useLocalisation();
  const frame = (
    <View className="flex-1 bg-background">
      <PageTopGradient
        cover={
          cover === undefined || detail === null
            ? undefined
            : detail === undefined
              ? "loading"
              : cover(detail)
        }
      />
      <ScreenHeader
        actions={detail != null && actions?.(detail)}
        titleFlight={titleFlight}
        title={detail != null && title !== undefined ? title(detail) : undefined}
      />
      <Crossfade
        swapKey={detail === null ? "gone" : detail === undefined ? "loading" : "shown"}
        style={{ flex: 1 }}
      >
        {detail === null ? (
          <View style={{ paddingHorizontal: grid.margin }}>
            <EmptyState
              icon={IconStack2}
              title={strings.library.gone[noun]}
              message={goneMessage ?? strings.library.filesGone}
            />
          </View>
        ) : detail === undefined ? (
          <View style={{ paddingHorizontal: grid.margin }}>
            <TrackSkeletons label={strings.library.loadingDetail[noun]} />
          </View>
        ) : (
          children(detail)
        )}
      </Crossfade>
    </View>
  );
  return compactTitle === undefined ? (
    frame
  ) : (
    <CompactTitleFrame
      title={detail == null ? undefined : compactTitle(detail)}
      verbatim={noun === "playlist"}
    >
      {frame}
    </CompactTitleFrame>
  );
}
