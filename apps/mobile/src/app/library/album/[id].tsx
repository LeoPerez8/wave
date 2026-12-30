import { useLocalSearchParams } from "expo-router";

import { AlbumPage } from "@/catalog/AlbumPage";
import { useLibraryAlbumPage } from "@/library/libraryAlbumPage";
import { parseId } from "@/library/routes";

/**
 * A Library album: the Album page every album opens on, filled by the Library's reader
 * (`useLibraryAlbumPage`), YouTube Music's songs joining its tracks where it may go online.
 */
export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const albumId = parseId(id);
  return <AlbumPage model={useLibraryAlbumPage(albumId)} sharedAlbumId={albumId} />;
}
