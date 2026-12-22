/** Design round 5's proposed screens. Canvas only, never merged. */
import type { AlbumRow, PlaylistRow, SongRow } from "@wave/client";
import { readLibrary } from "./libraryRead";
import type { CanvasScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const plain = (
  name: string,
  route: string,
  shows: string,
  open: () => Promise<void>,
): CanvasScenario => ({
  name: `round5-${name}`,
  route,
  shows,
  target: null,
  open: async () => {
    await releaseNoticeSaid();
    await open();
  },
});
/** One song an album, with a cover, spread over the Library. */
const samples = async (count: number): Promise<SongRow[]> => {
  const seen = new Set<string>();
  const songs = (await readLibrary((store) => store.listSongs)).filter((song) => {
    const key = `${song.artist}`;
    if (
      song.thumbPath === null ||
      song.title.length > 26 ||
      /^(Abandonado|Noriel Vilela|RED)$/.test(song.title) ||
      seen.has(key)
    )
      return false;
    seen.add(key);
    return true;
  });
  const step = Math.max(1, Math.floor(songs.length / count));
  return songs.filter((_, index) => index % step === 0).slice(0, count);
};
/** Made-up plays: the real history is never drawn. */
const samplePlays = async (): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const songs = await samples(12);
  songs.forEach((song, index) =>
    recordPlay(db, {
      trackId: String(song.id),
      context: null,
      startedAt: Date.now() - (index < 7 ? index * 240_000 : 86_400_000 + index * 260_000),
      listenedMs: 180_000,
      durationMs: 180_000,
      endReason: "completed",
      counted: true,
      source: "phone",
    }),
  );
  await readLibrary((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
};
const undo = async (text: string) => {
  const { showToast } = await import("@/overlay/toast");
  void showToast(text, { label: "Desfazer", run: () => {} });
};
const pinTwo = async (): Promise<void> => {
  const { pinned } = await import("@/library/round5");
  const lists = await readLibrary((store) => store.listPlaylists);
  pinned.set(lists.slice(-2).map((item: PlaylistRow) => item.id));
};

export const ROUND5_SCENARIOS: readonly CanvasScenario[] = [
  plain("recents", "/search", "Recents keep what was opened.", async () => {
    const { openedRecents, coverOf } = await import("@/library/round5");
    const { rememberSearch, clearRecentSearches } = await import("@/search/recentSearches");
    // The owner's own searches are never drawn.
    clearRecentSearches();
    await pause(300);
    const artists = (await readLibrary((store) => store.listArtists)).filter(
      (artist) => artist.thumbPath !== null && artist.albumCount > 1,
    );
    const albums = (await readLibrary((store) => store.listAlbums)).filter(
      (album) => album.thumbPath !== null && album.trackCount > 5,
    );
    const [song] = await samples(3);
    const artist = artists[3] ?? artists[0]!;
    const album = albums.find((item) => item.title.startsWith("Swim")) ?? albums[5]!;
    openedRecents.set([
      { key: "artist", title: artist.name, detail: "Artista", artist },
      {
        key: "album",
        title: album.title,
        detail: `Álbum · ${album.albumArtist}`,
        cover: coverOf(album),
      },
      {
        key: "song",
        title: song!.title,
        detail: `Música · ${song!.artist}`,
        cover: coverOf(song!),
      },
    ]);
    rememberSearch("ao vivo");
    await pause(200);
    rememberSearch("trilha sonora");
    await pause(500);
  }),
  plain("genre-find", "/library/genres", "Find in genre.", async () => {
    const [genre] = [...(await readLibrary((store) => store.listGenres))].sort(
      (a, b) => b.trackCount - a.trackCount,
    );
    const { openGenre } = await import("@/library/routes");
    openGenre(genre!.id, genre);
    await pause(2500);
  }),
  plain("pinned", "/playlists", "Pinned playlists lead the list.", async () => {
    await pinTwo();
    await pause(1500);
  }),
  {
    name: "round5-pin-menu",
    route: "/library/playlists",
    shows: "Pin to Top in a playlist's menu.",
    target: "playlist",
    open: async (playlist: PlaylistRow) => {
      await releaseNoticeSaid();
      const { pinMenu } = await import("@/library/round5");
      pinMenu.set(true);
      const { openPlaylistActions } = await import("@/playback/ActionsMenu");
      openPlaylistActions(playlist, { onSelect: () => {} });
      await pause(1500);
    },
  },
  {
    name: "round5-cover",
    route: "/library/albums",
    shows: "An album's cover, full width.",
    target: "album",
    open: async (album: AlbumRow) => {
      await releaseNoticeSaid();
      const { openAlbum } = await import("@/library/routes");
      openAlbum(album.id, album);
      await pause(2000);
      const { viewedCover } = await import("@/library/round5");
      const { artworkUri } = await import("@wave/client/artworkUri");
      viewedCover.set(artworkUri(album, "full" as never) ?? null);
    },
  },
  plain("recognized", "/library", "Several recognized songs checked.", async () => {
    const songs = await samples(7);
    const { keepRecognizedMatch } = await import("@/library/recognizedSongs");
    for (const song of [...songs].reverse()) {
      keepRecognizedMatch(
        {
          title: song.title,
          artist: song.artist,
          album: song.album,
          coverUrl: null,
          isrc: null,
          releaseYear: null,
        },
        {
          kind: "library",
          track: song,
          song: {
            title: song.title,
            artists: [song.artist],
            album: song.album,
            durationMs: song.durationMs,
            artworkUrl: null,
          },
        } as never,
      );
      await pause(150);
    }
    const { router } = await import("@/lib/timingRouter");
    router.push("/library/recognized");
    await pause(1500);
    const { recognizedSongs } = await import("@/library/round5");
    recognizedSongs.set(new Map(songs.map((song) => [song.title, song])));
    await pause(500);
  }),
  plain("history-swipe", "/settings/history", "A play swiped to Remove.", async () => {
    await samplePlays();
    await pause(2000);
    const { swipedPlay } = await import("@/library/round5");
    swipedPlay.set(true);
  }),
  plain("history-undo", "/settings/history", "Undo after removing a play.", async () => {
    await samplePlays();
    await pause(2000);
    await undo("Reprodução removida");
  }),
  plain("disliked", "/settings/disliked-songs", "Covers in Disliked Songs.", async () => {
    const { dislikedCovers, coverOf } = await import("@/library/round5");
    dislikedCovers.set(
      (await samples(6)).map((song) => ({
        key: String(song.id),
        title: song.title,
        artist: song.artist,
        cover: coverOf(song),
      })),
    );
    await waitForControl(() => document.querySelector("img"), "Round 5");
  }),
];
