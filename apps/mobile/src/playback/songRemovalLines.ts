import { songFileSize } from "@wave/core";
import { useEffect, useState } from "react";
import { currentPlaylists, knownPlaylists } from "@/library/playlists";
import { preparedFileSize } from "@/library/songDetailsAhead";
import { useLocalisation } from "@/localisation/localisation";
import type { ActionEntry } from "./itemActions";
import type { TrackItem } from "./actionTargets";

/** A queue entry may know only the playlist id. Read the name without delaying the menu. */
export function useRemovalPlaylistName(id: number | undefined) {
  const [name, setName] = useState(() =>
    id === undefined ? undefined : knownPlaylists()?.find((row) => row.id === id)?.name,
  );
  useEffect(() => {
    if (id === undefined || name !== undefined) return;
    let open = true;
    void currentPlaylists().then(
      (rows) => {
        if (open) setName(rows.find((row) => row.id === id)?.name);
      },
      () => {},
    );
    return () => {
      open = false;
    };
  }, [id, name]);
  return name;
}

/** Song Details already reads this file as the sheet opens. Keep deletion independent of that read. */
export function useSongRemovalLines(entries: readonly ActionEntry[], item: TrackItem | undefined) {
  const { language, strings } = useLocalisation();
  const playlist = useRemovalPlaylistName(item?.playlistItem?.playlistId);
  const id =
    item && "song" in item && entries.some((e) => e.action === "delete") ? item.song.id : undefined;
  const [bytes, setBytes] = useState<number>();
  useEffect(() => {
    if (id === undefined) return;
    let open = true;
    void preparedFileSize(id).then((size) => {
      if (open) setBytes(size);
    });
    return () => {
      open = false;
    };
  }, [id]);
  return entries.map((entry) => {
    if (entry.action === "removeFromPlaylist") return { ...entry, line: playlist };
    if (entry.action === "delete")
      return {
        ...entry,
        label: strings.itemActions.deleteFromDevice,
        line: bytes === undefined || bytes <= 0 ? undefined : songFileSize(bytes, language),
      };
    return entry;
  });
}
