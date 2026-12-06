import { useRenderCost } from "@/lib/renderCost";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import {
  heldTracks,
  inLibraryUnlessHeld,
  type SearchKind,
  type YtPick,
  ytSectionToggle,
  ytSectionView,
} from "@wave/core";
import {
  type ComponentRef,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ScrollView, TextInput, View } from "react-native";
import Animated, { LayoutAnimationConfig, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { Text } from "@/components/Text";
import { showToast } from "@/overlay/toast";
import { TextButton } from "@/components/TextButton";
import { rise, riseReduced } from "@/motion/entry";
import { perfMark, useRenderCount } from "@/perf/perf";
import { clearRecentSearches, rememberSearch, useRecentSearches } from "@/search/recentSearches";
import type { SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import {
  listedTrackItem,
  trackItemKey,
  tracksTarget,
  type TrackItem,
} from "@/playback/actionTargets";
import {
  namedSongOnTop,
  namesTopSong,
  noLibraryResultsRow,
  RESULT_LIMIT,
  resultRows,
  songResults,
  ytFooterRows,
} from "@/search/rows";
import { useLocalLyricsSearch } from "@/search/lyricsSearch";
import { expansionAfterTyping, NO_EXPANSION, showAllLyricsOf, showAllOf } from "@/search/expansion";
import { useGeniusLyricsSearch } from "@/search/geniusLyricsSearch";
import { playSearchSong } from "@/search/playSearchSong";
import { geniusHitLookup } from "@/search/GeniusHitActions";
import { geniusHitOpener } from "@wave/client/geniusHitMenu";
import { openRecognize, recognizeAvailable } from "@/recognize/RecognizeCard";
import { noteSearchTab, useSearchRequests, type SearchRequest } from "@/search/queryRequest";
import { useYtMusicSection } from "@/search/ytMusicSearch";
import { useSearchFieldFocus } from "@/search/fieldFocus";
import { SearchField } from "@/search/SearchField";
import { SearchFieldRow } from "@/search/SearchFieldRow";
import { useSearchIndex } from "@/search/searchIndex";
import { useTopArtistSongs } from "@/search/topArtistSongs";
import { SearchResultsList } from "@/search/SearchResultsList";
import { useListSelection } from "@/selection/useListSelection";
import { useLineToggle } from "@/ytmusic/OnlineToggle";
import { useHeldSongs, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { PageTopGradient } from "@/pageGradient/PageGradient";

const NO_YT_SONGS: readonly NativeYtSong[] = [];
const NO_TRACKS: ReadonlySet<number> = new Set();
const NO_SONG_ROWS: readonly SongRow[] = [];

const trackId = (song: SongRow): number => song.id;

function RecentSearches({ onPick }: { onPick: (query: string) => void }) {
  const { strings } = useLocalisation();
  const recent = useRecentSearches();
  const bottom = useChromeInset();
  if (recent.length === 0) {
    return (
      <EmptyState
        icon={IconSearch}
        title={strings.playbackText.searchYourLibrary}
        message={strings.playbackText.findSongsAlbumsArtistsGenresAndPlaylists}
      />
    );
  }
  return (
    <ScrollView
      className="flex-1"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}
    >
      {/* The label sits 4dp over its first row; Clear shares its bottom edge and keeps a 48dp target through slop. */}
      <View className="mb-1 flex-row items-end justify-between" style={{ paddingTop: CELL * 1.5 }}>
        <CatalogLine header>{strings.playbackText.recentSearches}</CatalogLine>
        <TextButton
          label={strings.playbackText.clear}
          onPress={clearRecentSearches}
          style={{ minHeight: 0 }}
          hitSlop={{ top: CELL * 3, bottom: CELL / 4 }}
        />
      </View>
      {recent.map((query) => (
        <CardChoiceRow key={query} label={query} onPress={() => onPick(query)} />
      ))}
    </ScrollView>
  );
}

/** Search's Recognize Song button opens the listening card; none in a build without Recognize. */
const recognizeSong = recognizeAvailable ? () => openRecognize() : undefined;

/**
 * The Search tab: results update as you type, grouped by type under a top
 * result. Typing searches the library only; Online on the Library | Online
 * toggle at the end of the field's row (or a query the library has nothing
 * for) merges YT Music's songs, artists and albums in, and Library hides them
 * again. With nothing typed it shows the recent searches.
 * Tapping the tab raises the keyboard; leaving it puts the keyboard away.
 * Switching between recents and results rises the new content in.
 */
export default function SearchScreen() {
  const { strings } = useLocalisation();
  useScreenContent(true);
  useRenderCount("SearchScreen");
  useRenderCost("SearchScreen");
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [expansion, setExpansion] = useState(NO_EXPANSION);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const reduceMotion = useReducedMotion();
  // The tab's tap raises the keyboard; the Library is read only once it has.
  const focus = useSearchFieldFocus(field);

  // The index is started once the field is focused, and followed once something is typed.
  const library = useSearchIndex(focus.libraryWanted || query !== "", query !== "");
  const index = library?.index ?? null;
  // The field updates on every keystroke; results follow as soon as they're ready.
  const deferredQuery = useDeferredValue(query);
  // YT Music's songs shown for this query keep their rows while their downloads finish, until
  // the query changes or the tab is left (`useSongsInPlace`). The Library's results leave
  // those files out, so they show once, and neither take the top result nor end YT Music's
  // results the Library had nothing for.
  const find = library?.find ?? null;
  const holding = useHeldSongs(deferredQuery);
  const downloads = useMemo(
    () => (find === null ? NO_TRACKS : heldTracks(holding.held, find, trackId)),
    [holding.held, find],
  );
  // A query naming a Library song by its title and artist has that song on top (#1470).
  const results = useMemo(() => {
    const found = index?.search(deferredQuery, {
      limit: RESULT_LIMIT,
      skip:
        downloads.size === 0
          ? undefined
          : (hit) => hit.kind === "song" && downloads.has(hit.song.id),
    });
    return found === undefined ? null : namedSongOnTop(found, deferredQuery);
  }, [index, deferredQuery, downloads]);
  const libraryEmpty = results !== null && results.groups.length === 0;
  // YT Music is asked once Online is picked on the toggle beside the field, or on
  // its own when the library has nothing, or as you type with Search online set to
  // Always (the toggle's long press chooses it); it answers on its own time, and its
  // songs, artists and albums the library doesn't have join the library's.
  // Until the library is ready, nothing is asked.
  const [ytSection, pickYtSection] = useYtMusicSection(deferredQuery, !libraryEmpty);
  // Each tap on Online, so a top artist whose page couldn't be read is tried again.
  const [onlineTaps, setOnlineTaps] = useState(0);
  const pickYt = useCallback(
    (pick: YtPick) => {
      if (pick === "online") setOnlineTaps((taps) => taps + 1);
      pickYtSection(pick);
    },
    [pickYtSection],
  );
  const toggle = useLineToggle(ytSectionToggle(ytSection), pickYt);
  const inLibrary = library?.library;
  const ytView = useMemo(
    () =>
      inLibrary === undefined
        ? null
        : ytSectionView(ytSection, {
            ...inLibrary,
            hasSong: inLibraryUnlessHeld(holding.held, inLibrary.hasSong),
          }),
    [ytSection, inLibrary, holding.held],
  );
  const placed = useSongsInPlace(holding, ytView?.songs ?? NO_YT_SONGS, find);
  const lyricsSkipIds = useMemo(
    () =>
      new Set([
        ...(results === null ? [] : songResults(results).map((song) => song.id)),
        ...placed.songs.flatMap((row) => (row.source === "library" ? [row.track.id] : [])),
      ]),
    [results, placed.songs],
  );
  // Lyrics read their word index once typing pauses, or on submit; the rest answers from memory.
  const { hits: lyricHits, submit: submitLyrics } = useLocalLyricsSearch(
    deferredQuery,
    library?.songs ?? NO_SONG_ROWS,
    lyricsSkipIds,
  );
  // Genius isn't asked for a query that names the song on top by its title and artist.
  const namesSong = results !== null && namesTopSong(results, ytView, deferredQuery);
  const { state: geniusLyrics, retry: retryGeniusLyrics } = useGeniusLyricsSearch(
    deferredQuery,
    index !== null,
    namesSong,
  );
  // A Library artist on top, with Online, counts the songs their online page adds.
  const topArtist = results?.top?.kind === "artist" ? results.top.artist : null;
  const topArtistSongs = useTopArtistSongs(
    ytSection,
    topArtist,
    inLibrary?.hasSong ?? null,
    onlineTaps,
  );
  const { language } = useLocalisation();
  const rows = useMemo(() => {
    if (results === null) return [];
    const ytFound =
      ytView === null
        ? 0
        : ytView.songs.length +
          ytView.artists.length +
          ytView.albums.length +
          ytView.playlists.length;
    const onlineLyrics = geniusLyrics.status === "hits" ? geniusLyrics.hits : [];
    const onlineLyricsStatus =
      geniusLyrics.status === "signedOut" ||
      geniusLyrics.status === "offline" ||
      geniusLyrics.status === "failed"
        ? geniusLyrics.status
        : null;
    const found = () =>
      resultRows(
        results,
        expansion.kinds,
        ytView,
        placed,
        topArtistSongs,
        language,
        lyricHits,
        expansion.lyrics,
        deferredQuery,
        onlineLyrics,
        onlineLyricsStatus,
      );
    // With nothing found, the library's line stays and Lyrics says why it has nothing online.
    const ours =
      libraryEmpty && ytFound === 0 && lyricHits.length === 0 && onlineLyrics.length === 0
        ? [
            noLibraryResultsRow(deferredQuery, language),
            ...(onlineLyricsStatus === null ? [] : found()),
          ]
        : found();
    return [...ours, ...ytFooterRows(ytView, language)];
  }, [
    results,
    libraryEmpty,
    deferredQuery,
    expansion,
    ytView,
    placed,
    topArtistSongs,
    language,
    lyricHits,
    geniusLyrics,
  ]);

  // Song results can be selected. The selection lives here, not in the list,
  // so a new query (or none matching) keeps it: checked songs that drop out of
  // the results stay checked, found again among every song shown since.
  const songs = useMemo(
    (): TrackItem[] => [
      ...(results === null ? [] : songResults(results).map((song) => ({ song }))),
      ...placed.songs.map(listedTrackItem),
    ],
    [results, placed.songs],
  );
  const [seen] = useState(() => new Map<string, TrackItem>());
  for (const song of songs) seen.set(trackItemKey(song), song);
  const lookup = useCallback((key: string) => seen.get(key), [seen]);
  const selection = useListSelection({
    items: songs,
    keyOf: trackItemKey,
    target: tracksTarget,
    lookup,
  });

  const changeQuery = useCallback((text: string) => {
    perfMark("search.typed", text);
    setQuery(text);
    setExpansion((current) => expansionAfterTyping(current, text));
  }, []);
  const submit = useCallback(() => {
    rememberSearch(query);
    submitLyrics(query);
  }, [query, submitLyrics]);
  const remember = useCallback(() => rememberSearch(query), [query]);
  const pickRecent = useCallback(
    (recent: string) => {
      setQuery(recent);
      rememberSearch(recent);
      submitLyrics(recent);
    },
    [submitLyrics],
  );
  // Opened with a query (an unavailable playlist entry's Search, Recognize's Search in Wave):
  // it searches for it, on the Library | Online segment the request names. The segment applies
  // to that query once it lands, so the query before it is never asked for.
  const openRequest = useCallback(
    (request: SearchRequest) => {
      pickRecent(request.query);
      if (request.tab !== null) pickYtSection(request.tab, request.query);
    },
    [pickRecent, pickYtSection],
  );
  useSearchRequests(openRequest);
  // The segment a query's results show on, for Search in Wave's "last open" tab.
  const shownTab = query.trim() === "" ? null : ytSectionToggle(ytSection);
  useEffect(() => {
    if (shownTab !== null) noteSearchTab(shownTab);
  }, [shownTab]);
  const showAll = useCallback(
    (kind: SearchKind) => setExpansion((current) => showAllOf(current, kind)),
    [],
  );
  const showAllLyrics = useCallback(() => setExpansion(showAllLyricsOf), []);
  // A tapped Genius result plays what its long press would, one at a time; its row shows
  // it's being looked up meanwhile. One found nowhere shows a toast and stays in Search.
  const [pendingGeniusHit, setPendingGeniusHit] = useState<number | null>(null);
  const [openGeniusHit] = useState(() =>
    geniusHitOpener(geniusHitLookup, {
      play: (song) => void playSearchSong(song),
      notFound: () =>
        void showToast(currentLocalisation().strings.playbackText.couldntFindThisSong),
      pending: (hit) => setPendingGeniusHit(hit?.id ?? null),
    }),
  );

  // The release runner's typing response: the results for what was typed, on screen.
  useEffect(() => {
    if (results === null || deferredQuery !== query) return undefined;
    const frame = requestAnimationFrame(() => perfMark("search.results", deferredQuery));
    return () => cancelAnimationFrame(frame);
  }, [results, deferredQuery, query]);

  // What's shown; a change of it rises in. Results and no results count as
  // one, so refining a query never animates or remounts the list.
  const content = query.trim() === "" ? "recents" : index === null ? "preparing" : "results";
  // With YT Music on, its results (or its quiet line) show when the library has nothing.
  const noResults =
    libraryEmpty &&
    ytView === null &&
    lyricHits.length === 0 &&
    !(geniusLyrics.status === "hits" && geniusLyrics.hits.length > 0) &&
    geniusLyrics.status !== "signedOut" &&
    geniusLyrics.status !== "offline" &&
    geniusLyrics.status !== "failed" &&
    deferredQuery === query;
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <View
        style={{ paddingTop: insets.top + CELL * 2, paddingHorizontal: grid.margin, gap: CELL * 2 }}
      >
        <Text accessibilityRole="header" variant="largeTitle">
          {strings.playbackText.search}
        </Text>
        <SearchFieldRow
          toggle={toggle}
          field={
            <SearchField
              ref={field}
              value={query}
              onChange={changeQuery}
              onSubmit={submit}
              onLayout={focus.onLayout}
              onFocusChange={focus.onFocusChange}
              onRecognize={recognizeSong}
            />
          }
        />
      </View>
      {/* Only a change of kind rises in; the screen's first content doesn't. */}
      <LayoutAnimationConfig skipEntering>
        <Animated.View
          key={content}
          entering={reduceMotion ? riseReduced : rise}
          style={{ flex: 1 }}
        >
          {content === "recents" ? (
            <RecentSearches onPick={pickRecent} />
          ) : content === "preparing" ? (
            <Text
              accessibilityLiveRegion="polite"
              variant="subheadline"
              tone="secondary"
              style={{ paddingHorizontal: grid.margin, paddingTop: CELL * 3 }}
            >
              {strings.playbackText.gettingYourLibraryReadyToSearch}
            </Text>
          ) : noResults ? (
            <EmptyState
              icon={IconSearch}
              title={strings.playbackText.noResults}
              message={strings.playbackText.nothingInYourLibraryMatchesValue(query.trim())}
            />
          ) : (
            <SearchResultsList
              rows={rows}
              onOpen={remember}
              onShowAll={showAll}
              onShowAllLyrics={showAllLyrics}
              onGeniusHit={openGeniusHit}
              pendingGeniusHit={pendingGeniusHit}
              onRetryGenius={retryGeniusLyrics}
              integrated={ytView?.integrated ?? false}
              selection={selection}
            />
          )}
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}
