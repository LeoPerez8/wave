import { useLocalSearchParams } from "expo-router";

import { ArtistPage } from "@/catalog/ArtistPage";
import { YT_ARTIST_BY_NAME } from "@/ytmusic/routes";
import { useYtArtistPageModel } from "@/ytmusic/ytArtistPage";

/**
 * A YouTube Music artist the Library doesn't have, opened by their browse id
 * (`/library/yt-artist/<UC…>?name=<name>`) or, from a streamed song, by their name
 * (`/library/yt-artist/by-name?name=<name>`, found with an Artists search; "Not found online."
 * when nobody matches): the Artist page every artist opens on, filled by YouTube Music's reader
 * (`useYtArtistPageModel`). The Songs child shares the page reader and shows every song.
 */
export default function YtArtistScreen({ songsOnly = false }: { songsOnly?: boolean } = {}) {
  const params = useLocalSearchParams<{ id: string; name?: string; offline?: string }>();
  const browseId = params.id === YT_ARTIST_BY_NAME ? null : (params.id ?? "");
  const knownName = params.name === undefined || params.name === "" ? null : params.name;
  const model = useYtArtistPageModel(browseId, knownName, params.offline === "1");
  return <ArtistPage model={model} songsOnly={songsOnly} />;
}
