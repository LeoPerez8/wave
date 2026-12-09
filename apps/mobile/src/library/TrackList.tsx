import { type Catalogue, type MixedSong, type QueueContext, type YtSong } from "@wave/core";
import type { SongRow } from "@wave/client";
import { useMemo, type ReactNode } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import {
  HeadActionButton,
  LineWithActions,
  PlayShuffle,
  type HeadAction,
} from "@/catalog/PlayShuffle";
import { WithInLibraryPill } from "@/library/InLibraryPill";
import { usePlayPage } from "@/playback/hooks";

/** A list's song count on its opening line ("12 songs"), in [strings]' language. */
export const songCount = (count: number, strings: Catalogue): string =>
  strings.library.songCount(count);

/**
 * A list's opening: a catalog line (the count, a path…) with the list's
 * other action (Follow, Download) and sort control (if any) at its end, over
 * Play and Shuffle, then [filter] (an artist's In Library pill) on its own line.
 */
export function ListIntro({
  line,
  songs,
  mixed,
  context,
  sortControl,
  last,
  filter,
}: {
  line: string;
  /**
   * In the order the list shows them: Play and Shuffle play them so.
   * Undefined while they load: a press then plays them once read.
   */
  songs: readonly SongRow[] | undefined;
  /**
   * A page that can be integrated (an artist's): its whole list, the Library's
   * songs and YouTube Music's in page order, played instead of [songs] (by
   * `playPage`, so streams only in an integrated view).
   */
  mixed?: readonly MixedSong<YtSong, SongRow>[] | undefined;
  context: QueueContext;
  sortControl?: ReactNode;
  last?: HeadAction | null;
  filter?: ReactNode;
}) {
  const library = useMemo(
    () => songs?.map((track) => ({ source: "library" as const, track })),
    [songs],
  );
  const play = usePlayPage(mixed ?? library, context);
  return (
    <ListIntroLayout
      line={line}
      onPlay={() => play(false)}
      onShuffle={() => play(true)}
      sortControl={sortControl}
      last={last}
      filter={filter}
    />
  );
}

/**
 * What `ListIntro` draws: [line] with [last] and [sortControl] (if any) at
 * its end, over Play and Shuffle, then [filter] (if any) on its own line.
 */
export function ListIntroLayout({
  line,
  onPlay,
  onShuffle,
  sortControl,
  last,
  status,
  filter,
}: {
  line: string;
  onPlay: () => void;
  onShuffle: () => void;
  sortControl?: ReactNode;
  last?: HeadAction | null;
  /** A status under the count line (Favorites' download progress). */
  status?: ReactNode;
  /** A filter under Play and Shuffle (an artist's In Library pill). */
  filter?: ReactNode;
}) {
  return (
    <View style={{ gap: CELL, paddingBottom: CELL }}>
      <LineWithActions
        actions={
          (last != null || sortControl !== undefined) && (
            <>
              {last != null && <HeadActionButton action={last} />}
              {sortControl}
            </>
          )
        }
      >
        <CatalogLine>{line}</CatalogLine>
      </LineWithActions>
      {status}
      <WithInLibraryPill pill={filter}>
        <PlayShuffle onPlay={onPlay} onShuffle={onShuffle} />
      </WithInLibraryPill>
    </View>
  );
}
