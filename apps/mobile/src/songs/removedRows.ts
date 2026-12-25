import { formatDate } from "@wave/core";
import { useFocusEffect } from "expo-router";
import { cloneElement, useCallback, type ReactElement } from "react";

import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";

import type { SongRowPresentation } from "./songListModel";

/**
 * A list of songs taken away (a playlist's Graveyard, a smart playlist's Removed from This
 * Playlist): each row's second line says when ("Removed on Dec 3"), which TalkBack reads after
 * the row, from [line] and each item's moment [at].
 */
export const useRemovedOnRows = <T>(line: (date: string) => string, at: (item: T) => number) => {
  const { language } = useLocalisation();
  return useCallback(
    (row: ReactElement, item: T) => {
      const said = line(formatDate(language, at(item), { day: "numeric", month: "short" }));
      const shown = row as ReactElement<SongRowPresentation>;
      return cloneElement(shown, {
        secondLine: said,
        accessibilityLabel: `${shown.props.accessibilityLabel}, ${said}`,
      });
    },
    [language, line, at],
  );
};

/**
 * Goes back once the list is [empty] (its menu row hides then), only while in front: emptied
 * under a screen a song's menu opened, it goes once that one closes.
 */
export const useBackOnceEmpty = (empty: boolean): void => {
  useFocusEffect(
    useCallback(() => {
      if (empty && router.canGoBack()) router.back();
    }, [empty]),
  );
};
