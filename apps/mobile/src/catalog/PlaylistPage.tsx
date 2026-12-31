import type { ReactNode } from "react";

import { DetailFrame } from "@/library/DetailFrame";
import { PlaylistItems, type PlaylistSongs } from "@/library/PlaylistItems";
import { PlaylistSongSortButton } from "@/library/playlistSongSort";
import { useLocalisation } from "@/localisation/localisation";
import { useHeldInFlight } from "@/motion/FlightLayer";
import { usePageFlight } from "@/motion/pageFlight";

/**
 * A playlist as its page draws it, whatever it was read from (docs/spec.md, Playlist page): every
 * reader (the Library's, YouTube Music's) fills this in, and the page never asks which.
 */
export interface PlaylistPageModel extends PlaylistSongs {
  /** Which playlist it is: another one starts the page over. */
  readonly id: string;
  /** Gone: it was deleted, or left the Library. */
  readonly gone: boolean;
  /** Its title, for beside Back once the head's has scrolled away; none until known. */
  readonly title: string | undefined;
  /** The page-top gradient's cover (`PageTopGradient`): a local cover path, or the playing song's. */
  readonly cover: string | null | "loading" | undefined;
  /** What its song sort is kept under; null with nothing to sort. */
  readonly sortId: string | null;
}

/** The song sort, for a playlist that takes one and has songs. */
const sortButton = ({ abilities, sortId }: PlaylistPageModel): ReactNode =>
  abilities.sort && sortId !== null && <PlaylistSongSortButton id={sortId} />;

/**
 * The Playlist page, one for every playlist (docs/spec.md, Playlist page): its head
 * (`PlaylistHead`), then its songs (`PlaylistItems`). What it allows comes from the model's
 * abilities: a playlist Wave doesn't own shows no sort, grip, Add Songs or suggestions.
 */
export function PlaylistPage({ model }: { model: PlaylistPageModel }) {
  const { strings } = useLocalisation();
  return useHeldInFlight(
    usePageFlight(),
    <DetailFrame
      detail={model.gone ? null : model}
      noun="playlist"
      actions={sortButton}
      compactTitle={({ title }) => title}
      cover={({ cover }) => cover}
      goneMessage={strings.playlists.deleted}
    >
      {({ id, ...songs }) => <PlaylistItems key={id} {...songs} />}
    </DetailFrame>,
  );
}
