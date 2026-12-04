import { ScrollView, Text, View } from "react-native";
import { AlbumCard, AlbumCardRow } from "@/catalog/cards/AlbumCard";
import { ArtistCard, ArtistCardRow } from "@/catalog/cards/ArtistCard";
import { PlaylistCard, PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { SongCard } from "@/catalog/cards/SongCard";
import { CoverRow, COVER_ROW_TILE } from "@/catalog/CoverRow";
import { CELL, grid } from "@/catalog/grid";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { SongRow } from "@/songs/SongRow";
import { songRowPresentation } from "@/songs/songListModel";
import { artworkUri } from "@wave/client/artworkUri";
import type { AlbumRow, ArtistRow, PlaylistRow, SongRow as LibrarySong } from "@wave/client";
import type { ReactNode } from "react";
import * as Effect from "effect/Effect";

// react-dom ships the runtime; this canvas needs only its root's render operation.
const { createRoot } = require("react-dom/client") as {
  createRoot: (host: HTMLElement) => { render: (children: ReactNode) => void };
};

const noop = () => {};

interface Cards {
  readonly albums: readonly AlbumRow[];
  readonly artists: readonly ArtistRow[];
  readonly songs: readonly LibrarySong[];
  readonly playlists: readonly PlaylistRow[];
}

/** The preview's comparison layout, using shared cards and real Library rows. */
function KindCards({ albums, artists, songs, playlists }: Cards) {
  const { strings } = currentLocalisation();
  const songRow = (song: LibrarySong) => (
    <SongRow
      key={song.id}
      {...songRowPresentation(
        { kind: "library", song },
        { leading: { kind: "playDisc" }, kindLine: true },
      )}
      onPress={noop}
    />
  );
  const albumProps = (album: AlbumRow) => ({
    title: album.title,
    artist: album.albumArtist,
    artworkUri: artworkUri(album, "thumbnail"),
    onPress: noop,
  });
  const artistProps = (artist: ArtistRow) => ({ name: artist.name, artist, onPress: noop });
  const playlistProps = (playlist: PlaylistRow) => ({
    name: playlist.name,
    detail: strings.library.songCount(playlist.trackCount),
    paths: playlist.thumbPaths,
    onPress: noop,
  });
  const section = (name: string, tiles: ReactNode, rows: ReactNode) => (
    <View>
      <Text
        className="font-sans text-title2 font-light text-foreground"
        style={{ paddingTop: CELL * 5 }}
      >
        {name}
      </Text>
      <View style={{ paddingTop: CELL * 3 }}>
        <CoverRow>{tiles}</CoverRow>
      </View>
      <View style={{ paddingTop: CELL }}>{rows}</View>
    </View>
  );
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: CELL * 8 }}
    >
      {section(
        strings.tabs.albums,
        albums.map((album) => (
          <AlbumCard key={album.id} {...albumProps(album)} size={COVER_ROW_TILE} />
        )),
        albums.slice(0, 2).map((album) => <AlbumCardRow key={album.id} {...albumProps(album)} />),
      )}
      {section(
        strings.tabs.artists,
        artists.map((artist) => (
          <ArtistCard key={artist.id} {...artistProps(artist)} size={COVER_ROW_TILE} />
        )),
        artists
          .slice(0, 2)
          .map((artist) => <ArtistCardRow key={artist.id} {...artistProps(artist)} />),
      )}
      {section(
        strings.tabs.songs,
        songs.map((song) => (
          <SongCard
            key={song.id}
            title={song.title}
            artist={song.artist}
            artworkUri={artworkUri(song, "thumbnail")}
            onPress={noop}
          />
        )),
        songs.slice(0, 2).map(songRow),
      )}
      {section(
        strings.tabs.playlists,
        playlists.map((playlist) => (
          <PlaylistCard key={playlist.id} {...playlistProps(playlist)} size={COVER_ROW_TILE} />
        )),
        playlists
          .slice(0, 2)
          .map((playlist) => <PlaylistCardRow key={playlist.id} {...playlistProps(playlist)} />),
      )}
      {section(
        strings.tabs.search,
        <>
          {albums[1] && <AlbumCard {...albumProps(albums[1])} size={COVER_ROW_TILE} />}
          {playlists[1] && <PlaylistCard {...playlistProps(playlists[1])} size={COVER_ROW_TILE} />}
          {artists[1] && <ArtistCard {...artistProps(artists[1])} size={COVER_ROW_TILE} />}
          {songs[0] && (
            <SongCard
              title={songs[0].title}
              artist={songs[0].artist}
              artworkUri={artworkUri(songs[0], "thumbnail")}
              onPress={noop}
            />
          )}
        </>,
        <>
          {artists[0] && <ArtistCardRow {...artistProps(artists[0])} />}
          {albums[0] && <AlbumCardRow {...albumProps(albums[0])} />}
          {songs[0] && songRow(songs[0])}
          {playlists[0] && <PlaylistCardRow {...playlistProps(playlists[0])} />}
          {songs[1] && songRow(songs[1])}
          {albums[1] && <AlbumCardRow {...albumProps(albums[1])} />}
        </>,
      )}
    </ScrollView>
  );
}

export const showKindCards = async (): Promise<void> => {
  const [albums, artists, songs, playlists] = await Promise.all([
    appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.listAlbums)),
    appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.listArtists)),
    appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.listSongs)),
    appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.listPlaylists)),
  ]);
  // An empty Library keeps its real Search route, as every targetless item scenario does.
  if (albums.length + artists.length + songs.length + playlists.length === 0) return;
  const host = document.createElement("div");
  host.dataset.canvasKinds = "true";
  host.style.cssText = "position:absolute;inset:0;display:flex;z-index:1";
  document.getElementById("root")!.append(host);
  createRoot(host).render(
    <KindCards
      albums={albums.slice(0, 6)}
      artists={artists.slice(0, 6)}
      songs={songs.slice(0, 8)}
      playlists={playlists.slice(0, 6)}
    />,
  );
};
