import { useLocalSearchParams } from "expo-router";

import { ArtistPage } from "@/catalog/ArtistPage";
import {
  libraryArtistWithout,
  useLibraryArtist,
  useLibraryArtistPage,
  type LibraryArtistShown,
} from "@/library/libraryArtistPage";
import { parseId } from "@/library/routes";

/** The Artist page drawing the Library artist [shown] (`useLibraryArtistPage`). */
function LibraryArtist({ shown, songsOnly }: { shown: LibraryArtistShown; songsOnly: boolean }) {
  return <ArtistPage model={useLibraryArtistPage(shown)} songsOnly={songsOnly} />;
}

/**
 * A Library artist: the Artist page every artist opens on, filled by the Library's reader
 * (`useLibraryArtistPage`), YouTube Music's releases and songs joining where it may go online.
 * Opened from a list that knows the artist, the head is there on the first frame and the rest
 * follows once read. The Songs child shares this reader and lists every song.
 */
export default function ArtistScreen({ songsOnly = false }: { songsOnly?: boolean } = {}) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const shown = useLibraryArtist(parseId(id));
  return shown == null ? (
    <ArtistPage model={libraryArtistWithout(shown)} songsOnly={songsOnly} />
  ) : (
    <LibraryArtist shown={shown} songsOnly={songsOnly} />
  );
}
