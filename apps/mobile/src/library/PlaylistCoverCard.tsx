/**
 * A tap on a playlist's cover (docs/spec.md, Playlists): its image's card, Change Image, and
 * Adjust Image and Remove Image once it has an image of its own (Core's `playlistCoverActions`).
 * The playlist's menu doesn't offer them.
 */
import type { PlaylistRow } from "@wave/client";
import { playlistCoverActions } from "@wave/core";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { currentLocalisation } from "@/localisation/localisation";
import { openOverlay } from "@/overlay/overlay";

import {
  adjustPlaylistImageFlow,
  changePlaylistImageFlow,
  removePlaylistImageFlow,
} from "./PlaylistSheets";

const FLOWS = {
  changeImage: changePlaylistImageFlow,
  adjustImage: adjustPlaylistImageFlow,
  removeImage: removePlaylistImageFlow,
} as const;

export const openPlaylistCoverCard = (playlist: PlaylistRow): void => {
  const { strings } = currentLocalisation();
  const actions = playlistCoverActions(playlist.hasImage);
  openOverlay({
    label: playlist.name,
    render: (close) => (
      <>
        <CatalogLine verbatim>{playlist.name}</CatalogLine>
        {actions.map((action, index) => (
          <CardChoiceRow
            key={action}
            label={strings.itemActions.labels[action]}
            divider={index > 0}
            onPress={() => {
              close();
              void FLOWS[action](playlist);
            }}
          />
        ))}
      </>
    ),
  });
};
