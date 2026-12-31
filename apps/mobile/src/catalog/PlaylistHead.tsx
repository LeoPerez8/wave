import IconDots from "@tabler/icons-react-native/IconDots";
import { largeCoverRadius } from "@wave/core";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { PlaylistCover, playlistCoverSize } from "@/catalog/playlistFlight";
import { LineWithActions, PlayShuffle } from "@/catalog/PlayShuffle";
import { HiddenSkeletonBox, HiddenSkeletonLine, PlayShuffleSkeleton } from "@/catalog/Skeletons";
import { CompactTitleMark } from "@/components/CompactTitle";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { CATALOG_SIZE, TITLE1_SIZE } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { FlightEnd } from "@/motion/FlightLayer";
import { headInSight } from "@/motion/measureRect";
import { MotionSwap } from "@/motion/MotionSwap";
import { usePageFlight } from "@/motion/pageFlight";
import { Press } from "@/motion/Press";
import { CountEnd, TitleEnd } from "@/motion/rowPage";

/** A playlist's cover: its songs' mosaic (a Library playlist's) or its own artwork. */
export type PlaylistHeadCover =
  | {
      readonly kind: "mosaic";
      readonly paths: readonly string[];
      /** The same covers as a row shows them, for until these load. */
      readonly small?: readonly string[] | undefined;
    }
  | { readonly kind: "artwork"; readonly url: string | null };

/**
 * What the Playlist page's head shows, whatever the playlist was read from (spec #2577): the
 * Library and YouTube Music fill it in, and the head never asks which.
 */
export interface PlaylistHeadModel {
  /** Its cover; none (a skeleton) while nothing is known yet. */
  readonly cover: PlaylistHeadCover | undefined;
  /** Tapping the cover opens its image card (a playlist Wave owns). */
  readonly onCoverPress?: (() => void) | undefined;
  /** Drawn over the cover (an import's ring). */
  readonly coverOverlay?: ReactNode;
  /** Its title; none (a skeleton) while nothing is known yet. */
  readonly title: string | undefined;
  /** Who made it, under the title ("" or none: no line). */
  readonly maker?: string | undefined;
  /** A collaborative playlist's members, under the title. */
  readonly members?: ReactNode;
  /** Its count and length; none while it loads (a skeleton). */
  readonly furniture: string | null;
  /** Opens the ⋯ menu: the entries this playlist allows (Core's `playlistMenu`). */
  readonly onMenu: (() => void) | null;
  /** Its status line under the furniture (a download's progress, an import's…). */
  readonly status?: ReactNode;
  /** Play and Shuffle; none with nothing to play. */
  readonly play: ((shuffle: boolean) => void) | null;
  /** Still being read: skeletons for the furniture and Play / Shuffle. */
  readonly loading?: boolean | undefined;
}

/**
 * The Playlist page's head, one for every playlist: cover, title, maker or members, count and
 * length with ⋯ at their end, its status line, then Play / Shuffle.
 */
export function PlaylistHead({ model }: { model: PlaylistHeadModel }) {
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const flight = usePageFlight();
  const size = playlistCoverSize(width);
  const radius = largeCoverRadius(size);
  const { cover, onCoverPress, title, maker, onMenu, play, loading = false } = model;
  const art =
    cover === undefined ? (
      <HiddenSkeletonBox width={size} height={size} radius={radius} />
    ) : cover.kind === "mosaic" ? (
      <PlaylistCover small={cover.small} paths={cover.paths} size={size} />
    ) : (
      <Artwork uri={cover.url ?? undefined} size={size} radius={radius} />
    );
  const picture = (
    <FlightEnd flight={flight} part="cover" radius={radius} place={headInSight}>
      {art}
      {model.coverOverlay}
    </FlightEnd>
  );
  const menu = onMenu !== null && (
    <IconButton
      icon={IconDots}
      label={strings.playlists.playlistActions}
      opensMenu
      onPress={onMenu}
    />
  );
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <Crossfade opaque swapKey={cover === undefined ? "loading" : "cover"}>
        {onCoverPress === undefined ? (
          picture
        ) : (
          <Press
            accessibilityRole="button"
            accessibilityLabel={strings.playlists.playlistImage}
            haptic="selection"
            depth={0.02}
            opensMenu
            onPress={onCoverPress}
          >
            {picture}
          </Press>
        )}
      </Crossfade>
      <View style={{ gap: CELL / 2 }}>
        <Crossfade swapKey={title === undefined ? "loading" : "title"}>
          {title === undefined ? (
            <HiddenSkeletonLine lineHeight={34} width="70%" />
          ) : (
            <CompactTitleMark>
              <TitleEnd title={title} size={TITLE1_SIZE}>
                <Text verbatim variant="title1" accessibilityRole="header">
                  {title}
                </Text>
              </TitleEnd>
            </CompactTitleMark>
          )}
        </Crossfade>
        {maker !== undefined && maker !== "" && (
          <Text variant="body" weight={500} tone="secondary">
            {maker}
          </Text>
        )}
        {model.members}
        {(loading || model.furniture !== null) && (
          <Crossfade swapKey={model.furniture === null ? "loading" : "duration"}>
            {model.furniture === null ? (
              <View style={{ minHeight: 24, justifyContent: "center" }}>
                <HiddenSkeletonLine lineHeight={18} width="40%" />
              </View>
            ) : (
              <LineWithActions actions={menu}>
                <CountEnd line={model.furniture} size={CATALOG_SIZE} dissolves>
                  <MotionSwap swapKey={model.furniture}>
                    <Text variant="catalog" tone="secondary" tabular>
                      {model.furniture}
                    </Text>
                  </MotionSwap>
                </CountEnd>
              </LineWithActions>
            )}
          </Crossfade>
        )}
        {model.status}
      </View>
      {(loading || play !== null) && (
        <Crossfade swapKey={loading ? "loading" : "actions"}>
          {loading ? (
            <PlayShuffleSkeleton />
          ) : (
            play !== null && <PlayShuffle onPlay={() => play(false)} onShuffle={() => play(true)} />
          )}
        </Crossfade>
      )}
    </View>
  );
}
