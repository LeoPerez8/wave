import { useLocalSearchParams } from "expo-router";

import { PlaylistPage } from "@/catalog/PlaylistPage";
import { useRenderCost } from "@/lib/renderCost";
import { useLibraryPlaylistPage } from "@/library/libraryPlaylistPage";
import { parseId } from "@/library/routes";
import { useRenderCount } from "@/perf/perf";

/** A Library playlist, on the Playlist page every playlist has. */
export default function PlaylistScreen() {
  useRenderCount("PlaylistScreen");
  // Its songs arriving render it from its read, not its route: named apart from "untimed" (#2399).
  useRenderCost("PlaylistScreen");
  const { id } = useLocalSearchParams<{ id: string }>();
  const { model, visit } = useLibraryPlaylistPage(parseId(id));
  return (
    <>
      <PlaylistPage model={model} />
      {visit}
    </>
  );
}
