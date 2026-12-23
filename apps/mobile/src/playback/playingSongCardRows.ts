import {
  playingSongCard,
  type NowPlayingSlot,
  type PlayingSongCardDownloadKind,
  type PlayingSongCardRepeat,
  type PlayingSongCardSavePlace,
  type PlayingSongCardVersion,
} from "@wave/core";

import type { MenuChoice } from "@/overlay/MenuChoices";
import type { MenuSheet } from "@/overlay/menuSheet";
import type { ActionEntry } from "./itemActions";

/** The card's Save as Playlist, and where Core's `playingSongCard` puts it. */
export interface SaveQueueEntry {
  readonly place: PlayingSongCardSavePlace;
  readonly entry: MenuChoice;
}

export interface PlayingSongCardRowsOptions {
  readonly actions: readonly ActionEntry[];
  readonly card: PlayingSongCardVersion;
  readonly slots: readonly NowPlayingSlot[];
  readonly downloadKind: PlayingSongCardDownloadKind;
  readonly shuffle: boolean;
  readonly repeat: PlayingSongCardRepeat;
  readonly labels: {
    readonly party: { readonly menuLine: string; readonly end: string };
    readonly lyrics: string;
    readonly shuffle: string;
    readonly repeat: string;
    readonly download: string;
  };
  readonly endParty?: (() => void) | undefined;
  readonly toggleLyrics: () => void;
  readonly toggleShuffle: () => void;
  readonly cycleRepeat: () => void;
  readonly download: () => void;
  readonly saveAsPlaylist?: SaveQueueEntry | undefined;
}

const COMPACT_ROWS = 5;

/** Maps Core's visible playing-card plan to the app's menu rows and slot-equivalent actions. */
export const playingSongCardRows = ({
  actions,
  card,
  slots,
  downloadKind,
  shuffle,
  repeat,
  labels,
  endParty,
  toggleLyrics,
  toggleShuffle,
  cycleRepeat,
  download,
  saveAsPlaylist,
}: PlayingSongCardRowsOptions): Pick<MenuSheet, "entries" | "more"> => {
  const available = [
    ...actions.map(({ action }) => (action === "removeDislike" ? "dislike" : action)),
    "lyrics",
    "shuffle",
    "repeat",
    "download",
  ];
  const byAction = new Map(actions.map((entry) => [entry.action, entry]));
  const plan = playingSongCard({
    actions: available,
    card,
    slots,
    shuffle,
    repeat,
    downloadKind,
    saveAsPlaylist: saveAsPlaylist?.place,
  });

  const rows = plan.flatMap(({ action }): MenuChoice[] => {
    if (action === "lyrics") return [{ action, label: labels.lyrics, onPress: toggleLyrics }];
    if (action === "shuffle") return [{ action, label: labels.shuffle, onPress: toggleShuffle }];
    if (action === "repeat") return [{ action, label: labels.repeat, onPress: cycleRepeat }];
    if (action === "saveAsPlaylist")
      return saveAsPlaylist === undefined ? [] : [saveAsPlaylist.entry];
    if (action === "download") return [{ action, label: labels.download, onPress: download }];

    const menuAction = action === "dislike" && !byAction.has("dislike") ? "removeDislike" : action;
    const entry = byAction.get(menuAction);
    return entry === undefined
      ? []
      : [
          {
            action: entry.action,
            label: entry.label,
            ...(action === "partyRequests" ? { line: labels.party.menuLine } : {}),
            onPress: entry.onPress,
            destructive: entry.destructive,
            destination: entry.destination,
          },
        ];
  });
  if (endParty)
    rows.push({
      action: "endParty",
      label: labels.party.end,
      destructive: true,
      onPress: endParty,
    });
  return { entries: rows.slice(0, COMPACT_ROWS), more: rows.slice(COMPACT_ROWS) };
};
