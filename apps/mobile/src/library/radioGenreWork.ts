import type { GenresEdited } from "@wave/client/genreClassifier";
import { freeTurnAlone } from "@/lib/backgroundWork";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { libraryEdited, streamedGenresEdited } from "./LibraryScan";
import { AppState } from "react-native";

const turn = () => freeTurnAlone("genre classification");

/** Pass these same device policies to LibraryStore.classifyRadioGenres during a Magic Queue. */
export const radioGenreWork = {
  enabled: () => AppState.currentState === "active" && lyricsAndGenreLookupsEnabled(),
  turn,
  edited: ({ trackIds, videoIds }: GenresEdited) => {
    if (trackIds.length > 0) libraryEdited(trackIds);
    if (videoIds.length > 0) streamedGenresEdited();
  },
};
