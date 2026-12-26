/** What Wave fixed on its own, as Library Health shows it. A canvas proposal: only scenarios fill it. */
import { useSyncExternalStore } from "react";
import { makeExternalStore } from "@wave/client/externalStore";

interface GenreUpdate {
  readonly path: string;
  readonly title: string;
  readonly artist: string;
  readonly before: string;
  readonly after: string;
}

export const autoFix = makeExternalStore<{
  readonly week: number;
  readonly genres: readonly GenreUpdate[];
}>({ week: 0, genres: [] });

export const useAutoFix = () => useSyncExternalStore(autoFix.subscribe, autoFix.get);

export const undoGenreUpdate = (path: string): void =>
  autoFix.update((state) => ({
    ...state,
    genres: state.genres.filter((song) => song.path !== path),
  }));
