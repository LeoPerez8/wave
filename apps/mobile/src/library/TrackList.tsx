import { type Catalogue, type MixedSong, type QueueContext, type YtSong } from "@wave/core";
import type { SongRow } from "@wave/client";
import { useMemo, type ReactNode } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { PlayShuffle, type LastListAction } from "@/catalog/PlayShuffle";
import { usePlayPage } from "@/playback/hooks";

/** A list's song count on its opening line ("12 songs"), in [strings]' language. */
export const songCount = (count: number, strings: Catalogue): string =>
  strings.library.songCount(count);

/**
 * A list's opening: a catalog line (the count, a path…) over Play and
 * Shuffle, with the list's sort control (if any) on the right.
 */
export function ListIntro({
  line,
  songs,
  mixed,
  context,
  sortControl,
  last,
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
  last?: LastListAction | null;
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
    />
  );
}

/**
 * What `ListIntro` draws: [line] over Play and Shuffle, [sortControl] (if
 * any) on the right.
 */
export function ListIntroLayout({
  line,
  onPlay,
  onShuffle,
  sortControl,
  last,
  status,
}: {
  line: string;
  onPlay: () => void;
  onShuffle: () => void;
  sortControl?: ReactNode;
  last?: LastListAction | null;
  /** A status under the count line (Favorites' download progress). */
  status?: ReactNode;
}) {
  return (
    <View style={{ gap: CELL, paddingBottom: CELL }}>
      <CatalogLine>{line}</CatalogLine>
      {status}
      <View className="flex-row items-center justify-between">
        <PlayShuffle onPlay={onPlay} onShuffle={onShuffle} last={last} />
        {sortControl !== undefined && (
          // Its glyph sits on the right margin, like Back on the left.
          <View className="-mr-3">{sortControl}</View>
        )}
      </View>
    </View>
  );
}
