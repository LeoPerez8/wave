import IconArrowDown from "@tabler/icons-react-native/IconArrowDown";
import IconArrowUp from "@tabler/icons-react-native/IconArrowUp";
import {
  goToSuggestionsOffered,
  playingSongRows,
  type PlaylistPill as PlaylistPillShown,
} from "@wave/core";
import type { ExternalStore } from "@wave/client/externalStore";
import { useEffect, useSyncExternalStore } from "react";

import { FloatingPill } from "@/components/FloatingPill";
import { useLocalisation } from "@/localisation/localisation";
import { useCurrentPlayingIds, useCurrentPlaylistItem } from "@/playback/hooks";

import type { PlaylistPageEntry } from "./PlaylistItems";
import type { PlaylistSuggestionsVisit } from "./playlistSuggestionsVisit";

/**
 * A playlist's pill while the list's scrolling asks for one ([shown], Core's `playlistPillShown`):
 * the playing song's, or Go to Suggestions when the section has something to go to. It's one pill
 * whose content changes, so the two never overlap as one fades. It also tells the list where the
 * playing song is ([onPlaces]), so a song change renders only this.
 */
export function PlaylistPill({
  shown,
  hidden,
  entries,
  playlistId,
  lead,
  rowHeight,
  onPlaces,
  visit,
  bottom,
  onSong,
  onSuggestions,
}: {
  shown: ExternalStore<PlaylistPillShown | null>;
  /** Finding, selecting or dragging a row: no pill, whatever the scroll. */
  hidden: boolean;
  /** The whole playlist in the order shown. */
  entries: readonly PlaylistPageEntry[];
  playlistId: number | null;
  /** Where the first row starts; 0 until the head is laid out. */
  lead: number;
  /** Every row's height as drawn: larger text makes them taller. */
  rowHeight: number;
  /** Hears the top of each row the playing song is at; keep it stable. */
  onPlaces: (tops: readonly number[]) => void;
  visit: PlaylistSuggestionsVisit;
  bottom: number;
  onSong: () => void;
  onSuggestions: () => void;
}) {
  const { strings } = useLocalisation();
  const playingIds = useCurrentPlayingIds();
  const itemId = useCurrentPlaylistItem(playlistId);
  // After the paint: opening a page doesn't wait to know where its playing song is.
  useEffect(() => {
    const rows = lead > 0 ? playingSongRows(entries, { itemId, playingIds }) : [];
    onPlaces(rows.map((row) => lead + row * rowHeight));
  }, [entries, itemId, playingIds, lead, rowHeight, onPlaces]);
  const { session } = visit;
  const offered = useSyncExternalStore(session.subscribe, () =>
    goToSuggestionsOffered(session.get()),
  );
  const pill = useSyncExternalStore(shown.subscribe, shown.get);
  if (hidden || pill === null || (pill === "suggestions" && !offered)) return null;
  const suggesting = pill === "suggestions";
  return (
    <FloatingPill
      icon={pill === "songUp" ? IconArrowUp : IconArrowDown}
      label={suggesting ? strings.playlists.goToSuggestions : strings.playbackText.currentSong}
      accessibilityLabel={
        suggesting ? strings.playlists.goToSuggestions : strings.playbackText.backToCurrentSong
      }
      bottom={bottom}
      onPress={suggesting ? onSuggestions : onSong}
    />
  );
}
