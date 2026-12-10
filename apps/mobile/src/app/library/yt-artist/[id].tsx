import { useScreenContent } from "@/lib/screenTiming";
import {
  inLibraryFilter,
  wikidataAwards,
  ytArtistPageRanks,
  type ArtistReleases,
  type Catalogue,
  type DiscoverSong,
  type YtArtistPageNote,
  type YtArtistRelease,
  type YtArtistShelf,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { LineWithActions, PlayShuffle } from "@/catalog/PlayShuffle";
import { HiddenSkeletonLine, PlayShuffleSkeleton } from "@/catalog/Skeletons";
import { CompactTitleFrame } from "@/components/CompactTitle";
import { ScreenHeader } from "@/components/ScreenHeader";
import { TextButton } from "@/components/TextButton";
import { useArtistShows } from "@/library/ArtistShows";
import { ArtistHero, FollowPill } from "@/library/ArtistTabs";
import {
  ArtistTabsList,
  libraryCell,
  ytCell,
  type AlbumCell,
  type ArtistTabsKnown,
} from "@/library/ArtistTabsList";
import { useFavoriteWithoutFileVideos } from "@/library/favorites";
import { songCount } from "@/library/TrackList";
import type { AlbumRow, SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { playPage } from "@/playback/actions";
import { artistSelectionTarget } from "@/playback/mixedItems";
import { mixedSongEntry } from "@/songs/mixedSongs";
import type { SongListEntry } from "@/songs/songListSources";
import { useYtArtistAwards } from "@/ytmusic/artistKeptPage";
import { useYtArtistPage } from "@/ytmusic/artistPage";
import { ytArtistNote } from "@/ytmusic/YtArtistSection";
import { useLocalisation } from "@/localisation/localisation";
import { useOpenedArtistCover, YT_ARTIST_BY_NAME } from "@/ytmusic/routes";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** A song of the page, ranked by its place in YouTube Music's list (Core's `ytArtistPageRanks`). */
type Song = DiscoverSong<NativeYtSong, SongRow> & { readonly popularRank: number };

const NO_SONGS: readonly DiscoverSong<NativeYtSong, SongRow>[] = [];
const NO_SHELVES: readonly YtArtistShelf<AlbumRow>[] = [];

/** The quiet line in place of what the page can't show (while it loads, skeletons show). */
const pageNote = (note: Exclude<YtArtistPageNote, "loading">, strings: Catalogue): string =>
  note === "off" ? strings.library.ytArtistOff : ytArtistNote(note, strings);

/** A release as a cover: the Library's album when the Library has it, else YouTube Music's. */
const releaseCell = ({ album, library }: YtArtistRelease<AlbumRow>): AlbumCell =>
  library === null ? ytCell(album) : { ...libraryCell(library), year: album.year ?? library.year };

/** The covers of the page's [kind] shelf, newest first as the page has them. */
const shelfCells = (
  shelves: readonly YtArtistShelf<AlbumRow>[],
  kind: YtArtistShelf<AlbumRow>["kind"],
): AlbumCell[] => shelves.find((shelf) => shelf.kind === kind)?.releases.map(releaseCell) ?? [];

/** A quiet line (offline, YT Music off…) and Try Again when it can be asked again. */
function QuietLine({
  note,
  retry,
  onRetry,
}: {
  note: string | null;
  retry: boolean;
  onRetry: () => void;
}) {
  const { strings } = useLocalisation();
  if (note === null && !retry) return null;
  return (
    <View style={{ paddingTop: CELL * 2 }}>
      {note !== null && (
        <View className="justify-center" style={{ minHeight: CELL * 6 }}>
          <Text variant="footnote" tone="secondary">
            {note}
          </Text>
        </View>
      )}
      {retry && <TextButton label={strings.library.tryAgain} onPress={onRetry} />}
    </View>
  );
}

/**
 * Under the hero: the count line with Follow at its end, then Play and Shuffle. While the page
 * loads ([line] null) a still line and Play and Shuffle's skeleton stand in; with no songs to
 * play there is no Play and Shuffle.
 */
function YtArtistIntro({
  line,
  follow,
  onPlay,
}: {
  line: string | null;
  follow: { readonly name: string; readonly ytBrowseId: string | null } | null;
  onPlay: ((shuffle: boolean) => void) | null;
}) {
  return (
    <View style={{ gap: CELL, paddingTop: CELL * 2, paddingBottom: CELL }}>
      <LineWithActions actions={follow === null ? null : <FollowPill artist={follow} />}>
        {line === null ? (
          <View style={{ width: "50%" }}>
            <HiddenSkeletonLine lineHeight={18} width="100%" />
          </View>
        ) : (
          <CatalogLine>{line}</CatalogLine>
        )}
      </LineWithActions>
      {line === null ? (
        <PlayShuffleSkeleton />
      ) : onPlay !== null ? (
        <PlayShuffle onPlay={() => onPlay(false)} onShuffle={() => onPlay(true)} />
      ) : null}
    </View>
  );
}

/** The page under Back: the hero and its intro over the tabs (`ArtistTabsList`). */
function YtArtistTabs({
  page: { view, similar, retry, browseId, name, contextId, savedKey, read },
  cover,
}: {
  page: ReturnType<typeof useYtArtistPage>;
  cover: string | null;
}) {
  const { strings, language } = useLocalisation();
  // Until the artist's page is in, skeletons hold its place (the view waits on the Library first).
  const loading = view === null || view.note === "loading";
  const songs = useMemo((): readonly Song[] => ytArtistPageRanks(view?.songs ?? NO_SONGS), [view]);
  // In Library, while some of the songs are the Library's: a favorite without a file included, so
  // a song starred, unstarred or downloaded joins or leaves the tab.
  const favoriteVideos = useFavoriteWithoutFileVideos();
  const inLibrary = useMemo(
    () => inLibraryFilter(songs, favoriteVideos, true),
    [songs, favoriteVideos],
  );
  const shelves = view?.shelves ?? NO_SHELVES;
  // Discography: their Albums and Singles & EPs, a release the Library has as its album.
  const releases = useMemo(
    (): ArtistReleases<AlbumCell> => ({
      albums: shelfCells(shelves, "albums"),
      singles: shelfCells(shelves, "singles"),
      appearsOn: [],
    }),
    [shelves],
  );
  // In Library's Your albums: the releases the Library has.
  const yourAlbums = useMemo(
    () =>
      shelves.flatMap((shelf) =>
        shelf.releases.flatMap(({ library }) => (library === null ? [] : [libraryCell(library)])),
      ),
    [shelves],
  );
  const shows = useArtistShows(name ?? "");
  // About's Awards from Wikidata, kept with the page, in the app's language (`wikidataAwards`).
  const wins = useYtArtistAwards(savedKey, name ?? "", read);
  const awards = useMemo(() => wikidataAwards(wins, language), [wins, language]);
  const known = useMemo(
    (): ArtistTabsKnown<Song> => ({
      songs,
      // The page's songs are YouTube Music's list itself once it's read.
      popularKnown: view !== null && view.note === null,
      settled: !loading,
      about: view?.about ?? null,
      similar,
      awards,
      // A YouTube Music artist has no Stats: nothing of theirs was played from the Library.
      stats: false,
      inLibrary,
      libraryAlbums: yourAlbums.length > 0,
      releases,
    }),
    [songs, view, loading, similar, awards, inLibrary, yourAlbums.length, releases],
  );
  const context = useMemo(() => ({ kind: "ytArtist", id: contextId }) as const, [contextId]);
  const entry = useCallback(
    (song: Song): SongListEntry =>
      mixedSongEntry(song, {
        leading: { kind: "rank", number: song.popularRank },
        kindLine: true,
      }),
    [],
  );
  const releaseCount = releases.albums.length + releases.singles.length;
  const line =
    view === null || loading
      ? null
      : view.note === null
        ? [
            releaseCount > 0 ? strings.library.albumCount(releaseCount) : null,
            songCount(songs.length, strings),
          ]
            .filter((part) => part !== null)
            .join(" · ")
        : "";
  const follow = name === null ? null : { name, ytBrowseId: browseId };
  // The page's own image once it's read, else the cover the tapped tile drew.
  const imageUrl = view?.artworkUrl ?? cover;
  const head = (play: readonly Song[]) => (
    <>
      <ArtistHero
        artist={{ name: name ?? "", thumbPath: null, artworkPath: null, imageUrl }}
        loading={loading}
      />
      <YtArtistIntro
        line={line}
        follow={follow}
        onPlay={
          play.length === 0
            ? null
            : (shuffle) => void playPage(play, undefined, context, { shuffle })
        }
      />
    </>
  );
  return (
    <ArtistTabsList
      known={known}
      head={head}
      context={context}
      entry={entry}
      yourAlbums={yourAlbums}
      // A release the Library has opens integrated, as the page always is.
      integrated
      shows={shows}
      target={artistSelectionTarget}
      // Its songs are YouTube Music's list itself, in its order: Find alone, no sort.
      sortable={false}
      popularFooter={
        view === null || view.note === "loading" ? null : (
          <QuietLine
            note={view.note === null ? null : pageNote(view.note, strings)}
            retry={view.retry}
            onRetry={retry}
          />
        )
      }
    />
  );
}

/**
 * A YouTube Music artist the Library doesn't have (docs/spec.md › YT Music artist page), opened
 * by their browse id (`/library/yt-artist/<UC…>?name=<name>`) or, from a streamed song, by
 * their name (`/library/yt-artist/by-name?name=<name>`, found with an Artists search; "Not found
 * online." when nobody matches). The Library artist page's head and tabs (`ArtistTabsList`):
 * their image edge to edge with their name over its foot, the count line with Follow, Play and
 * Shuffle, then **Popular**, every song of theirs in YouTube Music's order and ranked so, their
 * songs playlist read whole (the Library's play its files, the rest stream); **Discography**,
 * their Albums and Singles & EPs (a release the Library has opens the Library album); **In
 * Library**, while some of their songs are the Library's; and **About**, their description and
 * counts, Awards (looked up on Wikidata and kept with the page), Shows and Fans might also like (one the Library has opens the Library's page), with no
 * Stats. It's read as it opens and saved for a week; offline or failing, a quiet line with Try
 * Again under Popular, with the Fans might also like and the About of a page seen before; with YT
 * Music off, it says so. Its Songs screen's route opens it too, on Popular.
 */
export default function YtArtistScreen() {
  useScreenContent(true);
  const params = useLocalSearchParams<{ id: string; name?: string; offline?: string }>();
  const browseId = params.id === YT_ARTIST_BY_NAME ? null : (params.id ?? "");
  const knownName = params.name === undefined || params.name === "" ? null : params.name;
  const offline = params.offline === "1";
  const page = useYtArtistPage(browseId, knownName, offline);
  const cover = useOpenedArtistCover(browseId);
  return (
    <CompactTitleFrame title={page.name ?? undefined}>
      <View className="flex-1 bg-background">
        <PageTopGradient />
        <ScreenHeader overlay />
        <YtArtistTabs page={page} cover={cover} />
      </View>
    </CompactTitleFrame>
  );
}
