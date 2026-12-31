import { useRenderCost } from "@/lib/renderCost";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import {
  likeliestArtist,
  MOTION_MS,
  searchFilterSections,
  searchKeyRow,
  toggleSearchFilter,
  type GeniusLyricsHit,
  type OpenedResult,
  type SearchFilter,
  type SearchKind,
} from "@wave/core";
import { useFocusEffect } from "expo-router";
import {
  memo,
  type ComponentRef,
  type RefObject,
  useImperativeHandle,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { Text } from "@/components/Text";
import { showToast } from "@/overlay/toast";
import { Crossfade } from "@/motion/Crossfade";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { perfMark, useRenderCount } from "@/perf/perf";
import { RecentSearchList } from "@/search/RecentSearchList";
import { rememberOpened, rememberSearch } from "@/search/recentSearches";
import type { SongRow } from "@wave/client";
import { makeExternalStore } from "@wave/client/externalStore";
import type { NativeYtSong } from "@/native/waveYtMusic";
import {
  listedTrackItem,
  trackItemKey,
  tracksTarget,
  type TrackItem,
} from "@/playback/actionTargets";
import {
  namedSongOnTop,
  geniusCandidates,
  namesTopResult,
  noLibraryResultsRow,
  RESULT_LIMIT,
  searchLayout,
  searchFilterCounts,
  searchKeyKind,
  songParts,
  ytBlockRows,
  ytFooterRows,
} from "@/search/rows";
import { useResultFrame } from "@/search/resultFrame";
import { useLocalLyricsSearch } from "@/search/lyricsSearch";
import { expansionAfterTyping, NO_EXPANSION, showAllLyricsOf, showAllOf } from "@/search/expansion";
import { useGeniusLyricsSearch } from "@/search/geniusLyricsSearch";
import { playSearchSong } from "@/search/playSearchSong";
import { openedSong, songOf, tapResultRow } from "@/search/resultTap";
import { usePlayableGeniusHits } from "@/search/playableGeniusHits";
import { geniusHitLookup } from "@/search/GeniusHitActions";
import { geniusHitOpener } from "@wave/client/geniusHitMenu";
import { openRecognize, recognizeAvailable } from "@/recognize/RecognizeCard";
import { growRecognize } from "@/recognize/RecognizeGrowth";
import type { Completions } from "@/search/ArtistCompletion";
import { useSearchRequests } from "@/search/queryRequest";
import { useYtMusicSection } from "@/search/ytMusicSearch";
import { useSearchFieldFocus } from "@/search/fieldFocus";
import { SEARCH_GLYPH } from "@/search/glyphFlight";
import { SearchField } from "@/search/SearchField";
import { SearchFilterPills } from "@/search/SearchFilterPills";
import { useLocalResults } from "@/search/useLocalResults";
import { useSearchIndex } from "@/search/searchIndex";
import { useTopArtistSongs } from "@/search/topArtistSongs";
import { SearchResultsList } from "@/search/SearchResultsList";
import { HiddenWhileSelecting } from "@/selection/HiddenWhileSelecting";
import { useKeptItems } from "@/selection/useKeptItems";
import { useListSelection } from "@/selection/useListSelection";
import { useSearchDownloads, useHeldYtSectionView, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { PageTopGradient } from "@/pageGradient/PageGradient";

const NO_YT_SONGS: readonly NativeYtSong[] = [];
const NO_SONG_ROWS: readonly SongRow[] = [];
const NO_ITEMS: readonly TrackItem[] = [];
const NO_GENIUS_HITS: readonly GeniusLyricsHit[] = [];
const NO_FILTERS: readonly SearchFilter[] = [];

/** Search's Recognize Song button opens the listening card; none in a build without Recognize. */
const recognizeSong = recognizeAvailable
  ? (from: Parameters<typeof growRecognize>[0]) => growRecognize(from, openRecognize)
  : undefined;

/**
 * The Search tab: results update as you type, grouped by type under a top
 * result. While YT Music is on and it may go online, YT Music's songs,
 * artists and albums join the library's as you type; offline, or on mobile
 * data with Use mobile data for YT Music off, a quiet line at the end says
 * why they don't. With nothing typed it shows the recent searches.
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
  // The filter pills show before anything is typed, so one can be picked first; those on stay
  // while the query changes or is cleared with X, and leaving Search turns them all off (#1815).
  const [filters, setFilters] = useState(NO_FILTERS);
  const clearFilters = useCallback(() => setFilters(NO_FILTERS), []);
  useFocusEffect(useCallback(() => clearFilters, [clearFilters]));
  const toggleFilter = useCallback(
    (filter: SearchFilter) => setFilters((on) => toggleSearchFilter(on, filter)),
    [],
  );
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  // The tab's tap raises the keyboard; the Library is read only once it has.
  const focus = useSearchFieldFocus(field);

  const [completions] = useState<Completions>(() => makeExternalStore<string | null>(null));
  const typed = useRef("");
  const commands = useRef<SearchCommands>(null);
  const submit = useCallback(() => commands.current?.submit(typed.current), []);
  const deferredQuery = useDeferredValue(query);
  const changeQuery = useCallback((text: string) => {
    perfMark("search.typed", text);
    typed.current = text;
    setQuery(text);
    setExpansion((current) => expansionAfterTyping(current, text));
  }, []);
  // What a result opened is kept in place of the text typed for it; a result the list doesn't
  // keep (a playlist, a genre) keeps the text.
  const remember = useCallback(
    (opened: OpenedResult | null) =>
      opened === null ? rememberSearch(typed.current) : rememberOpened(opened),
    [],
  );
  const pickRecent = useCallback((recent: string) => {
    typed.current = recent;
    setQuery(recent);
    rememberSearch(recent);
    commands.current?.submitLyrics(recent);
  }, []);
  // Opened with a query (an unavailable playlist entry's Search, Recognize's Search in Wave):
  // it searches for it.
  useSearchRequests(pickRecent);
  const showAll = useCallback(
    (kind: SearchKind) => setExpansion((current) => showAllOf(current, kind)),
    [],
  );
  const showAllLyrics = useCallback(() => setExpansion(showAllLyricsOf), []);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <View
        style={{ paddingTop: insets.top + CELL * 2, paddingHorizontal: grid.margin, gap: CELL * 2 }}
      >
        <HiddenWhileSelecting>
          <Text accessibilityRole="header" variant="largeTitle">
            {strings.playbackText.search}
          </Text>
        </HiddenWhileSelecting>
        <SearchField
          ref={field}
          value={query}
          onChange={changeQuery}
          onSubmit={submit}
          onLayout={focus.onLayout}
          onFocusChange={focus.onFocusChange}
          onRecognize={recognizeSong}
          glyphFlight={SEARCH_GLYPH}
          completions={completions}
        />
      </View>
      <SearchFilterPills on={filters} onToggle={toggleFilter} />
      <SearchContent
        query={deferredQuery}
        typed={typed}
        completions={completions}
        commands={commands}
        libraryWanted={focus.libraryWanted}
        filters={filters}
        expansion={expansion}
        remember={remember}
        pickRecent={pickRecent}
        showAll={showAll}
        showAllLyrics={showAllLyrics}
      />
    </View>
  );
}

type SearchCommands = {
  submit: (typed: string) => void;
  submitLyrics: (query: string) => void;
};

// Keep the input's urgent commit independent of the deferred results, and let provider
// answers update the results without asking the field or filter bar to render again.
const SearchContent = memo(function SearchContent({
  query,
  typed,
  completions,
  commands,
  libraryWanted,
  filters,
  expansion,
  remember,
  pickRecent,
  showAll,
  showAllLyrics,
}: {
  query: string;
  typed: RefObject<string>;
  completions: Completions;
  commands: RefObject<SearchCommands | null>;
  libraryWanted: boolean;
  filters: readonly SearchFilter[];
  expansion: typeof NO_EXPANSION;
  remember: (opened: OpenedResult | null) => void;
  pickRecent: (query: string) => void;
  showAll: (kind: SearchKind) => void;
  showAllLyrics: () => void;
}) {
  useRenderCost("SearchContent");
  const { strings, language } = useLocalisation();
  const reduceMotion = useReducedMotion();
  const active = query.trim() !== "";
  const library = useSearchIndex(libraryWanted || active, active);
  const index = library?.index ?? null;
  // YT Music's songs shown for this query keep their rows while their downloads finish, until
  // the query changes or the tab is left (`useSongsInPlace`). The Library's matches leave
  // those files out, so they show once, and neither take the top result nor end YT Music's
  // matches the Library had nothing for.
  const find = library?.find ?? null;
  const { holding, downloads } = useSearchDownloads(query, find);
  // A query naming a Library song by its title has that song on top (#1470, #1813).
  const ranked = useLocalResults(index, query, downloads, RESULT_LIMIT);
  const libraryResults = useMemo(
    () => (ranked === null ? null : namedSongOnTop(ranked, query)),
    [ranked, query],
  );
  const empty = libraryResults !== null && libraryResults.groups.length === 0;
  // YT Music is asked as you type while it may go online; it answers on its own time, and
  // its songs, artists and albums the library doesn't have join the library's. Offline, or
  // on mobile data with Use mobile data for YT Music off, one quiet line says why it isn't.
  const [ytSection, block] = useYtMusicSection(query, !empty);
  const inLibrary = library?.library;
  const view = useHeldYtSectionView(ytSection, inLibrary, holding.held);
  // YT Music's song the query names, left out because the Library has it: the Library's copy is
  // the top result, never another online result (#1813).
  const namedInLibrary = view?.namedInLibrary ?? null;
  const matches = useMemo(
    () =>
      libraryResults === null || namedInLibrary === null || find === null
        ? libraryResults
        : namedSongOnTop(libraryResults, query, find(namedInLibrary)),
    [libraryResults, namedInLibrary, find, query],
  );
  // The field offers the rest of the name, for the text it has by then. While the next letter is
  // still being searched for, the last answer stands.
  const artist = useMemo(() => {
    const found = matches?.groups.find(({ kind }) => kind === "artist")?.items ?? [];
    const artists = found.flatMap((hit) => (hit.kind === "artist" ? [hit.artist] : []));
    return likeliestArtist(query, artists);
  }, [matches, query]);
  useEffect(() => {
    if (matches !== null || !active) completions.set(artist);
  }, [completions, artist, matches, active]);
  const placement = useSongsInPlace(holding, view?.songs ?? NO_YT_SONGS, find);
  // Lyrics read their word index once typing pauses, or on submit; the rest answers from memory.
  const {
    current: lyricsCurrent,
    hits: local,
    submit: submitLyrics,
  } = useLocalLyricsSearch(query, library?.songs ?? NO_SONG_ROWS);
  // Genius isn't asked for a query that names the song or album on top by its title.
  const namesTop = matches !== null && namesTopResult(matches, view, query);
  const { state: geniusLyrics, retry: retryGeniusLyrics } = useGeniusLyricsSearch(
    query,
    libraryResults !== null,
    namesTop,
  );
  // A Library artist on top, with Online, counts the songs their online page adds.
  const topArtist = matches?.top?.kind === "artist" ? matches.top.artist : null;
  const artistSongs = useTopArtistSongs(ytSection, topArtist, inLibrary?.hasSong ?? null);
  // Idle, loading and disabled all contribute the same empty Genius section.
  const geniusHits = geniusLyrics.status === "hits" ? geniusLyrics.hits : NO_GENIUS_HITS;
  // Only songs Wave can play show (#2882). Their lookups wait for YT Music's songs, which leave
  // out the ones Search already shows, and for a pill that shows Lyrics.
  const lyricsShown = filters.length === 0 || filters.includes("lyrics");
  const waiting = !lyricsShown || view?.loading === true;
  const songsShown = filters.length === 0 || filters.includes("songs");
  const candidates = useMemo(
    () =>
      waiting || matches === null
        ? NO_GENIUS_HITS
        : geniusCandidates(query, geniusHits, matches, placement.songs, local, songsShown),
    [waiting, matches, query, geniusHits, placement.songs, local, songsShown],
  );
  const {
    hits,
    more: moreHits,
    failed: lookupsFailed,
    retry: retryLookups,
  } = usePlayableGeniusHits(query, candidates, {
    find,
    all: expansion.lyrics || filters.includes("lyrics"),
    mayAsk: block === null,
  });
  const status =
    geniusLyrics.status === "signedOut" ||
    geniusLyrics.status === "offline" ||
    geniusLyrics.status === "failed"
      ? geniusLyrics.status
      : lookupsFailed
        ? "failed"
        : null;
  const answers = useMemo(
    () => ({
      query,
      filters,
      results: matches,
      libraryEmpty: empty,
      ytView: view,
      ytBlock: block,
      placed: placement,
      lyricHits: local,
      lyricsCurrent,
      topArtistSongs: artistSongs,
      onlineLyrics: hits,
      moreOnlineLyrics: moreHits,
      onlineLyricsStatus: status,
    }),
    [
      query,
      filters,
      matches,
      empty,
      view,
      block,
      placement,
      local,
      lyricsCurrent,
      artistSongs,
      hits,
      moreHits,
      status,
    ],
  );
  // A filter tap changes which lyric duplicates are hidden. Apply both changes together.
  const ranking = active && index !== null && ranked === null;
  const displayed = useResultFrame(answers, ranking);
  const pending = ranking || (active && displayed.results === null && matches !== null);
  const {
    results,
    libraryEmpty,
    ytView,
    ytBlock,
    placed,
    lyricHits,
    lyricsCurrent: currentLines,
    topArtistSongs,
    onlineLyrics,
    moreOnlineLyrics,
    onlineLyricsStatus,
  } = ranking || displayed.filters === filters ? displayed : answers;

  // Songs lists originals and the Library's songs; Covers & remixes every version (#1812).
  const parts = useMemo(
    () => (results === null ? null : songParts(results, placed.songs, query)),
    [results, placed.songs, query],
  );
  // How many results each pill has, and the sections the pills on give (Core decides).
  const filterCounts = useMemo(
    () =>
      filters.length === 0 || results === null || parts === null
        ? null
        : searchFilterCounts(results, ytView, parts, lyricHits, onlineLyrics),
    [filters.length, results, ytView, parts, lyricHits, onlineLyrics],
  );
  const sections = useMemo(
    () => (filterCounts === null ? NO_FILTERS : searchFilterSections(filters, filterCounts)),
    [filterCounts, filters],
  );
  const { rows, songs } = useMemo(() => {
    if (results === null || parts === null) return { rows: [], songs: NO_ITEMS };
    const ytFound =
      ytView === null
        ? 0
        : ytView.songs.length +
          ytView.artists.length +
          ytView.albums.length +
          ytView.playlists.length;
    const layout = searchLayout(
      results,
      expansion.kinds,
      ytView,
      placed,
      topArtistSongs,
      language,
      lyricHits,
      expansion.lyrics,
      query,
      onlineLyrics,
      onlineLyricsStatus,
      sections,
      parts,
      currentLines,
      moreOnlineLyrics,
    );
    // With nothing found, the library's line stays and Lyrics says why it has nothing online.
    const ours =
      libraryEmpty && ytFound === 0 && lyricHits.length === 0 && onlineLyrics.length === 0
        ? [
            noLibraryResultsRow(query, language),
            ...(onlineLyricsStatus === null ? [] : layout.rows),
          ]
        : layout.rows;
    const selected = new Map<string, TrackItem>();
    for (const row of layout.selectable) {
      const song = songOf(row);
      if (song === null) continue;
      const item = listedTrackItem(song);
      selected.set(trackItemKey(item), item);
    }
    return {
      rows: [...ours, ...ytFooterRows(ytView, language), ...ytBlockRows(ytBlock, language)],
      songs: [...selected.values()],
    };
  }, [
    results,
    libraryEmpty,
    query,
    expansion,
    ytView,
    placed,
    topArtistSongs,
    language,
    lyricHits,
    onlineLyrics,
    moreOnlineLyrics,
    onlineLyricsStatus,
    ytBlock,
    sections,
    parts,
    currentLines,
  ]);
  // Song results can be selected. The selection lives here, not in the list,
  // so a new query (or none matching) keeps it: checked songs that drop out of
  // the results stay checked, as they were last shown.
  const lookup = useKeptItems(songs, trackItemKey);
  const selection = useListSelection({
    items: songs,
    keyOf: trackItemKey,
    target: tracksTarget,
    lookup,
    allKeepsHidden: true,
  });

  // A tapped Genius result plays what its long press would, one at a time; its row shows
  // it's being looked up meanwhile. One found nowhere shows a toast and stays in Search, which
  // keeps the text typed for it; the song found is kept in its place.
  const [pendingGeniusHit, setPendingGeniusHit] = useState<number | null>(null);
  const [openGeniusHit] = useState(() => {
    let searched = "";
    const open = geniusHitOpener(geniusHitLookup, {
      play: (song) => {
        rememberOpened(openedSong(song));
        void playSearchSong(song);
      },
      notFound: () => {
        rememberSearch(searched);
        void showToast(currentLocalisation().strings.playbackText.couldntFindThisSong);
      },
      pending: (hit) => {
        if (hit !== null) searched = typed.current;
        setPendingGeniusHit(hit?.id ?? null);
      },
    });
    // A lookup that fails counts as found nowhere, so this never rejects.
    return (hit: GeniusLyricsHit) => void open(hit);
  });

  // The search key asks the lyrics and remembers the search; with results shown for the query as
  // typed, it also runs the tap of the first result row Core picks (#1953), which remembers it.
  const integrated = ytView?.integrated ?? false;
  const submit = useCallback(
    (text: string) => {
      submitLyrics(text);
      const row = searchKeyRow({
        typed: text,
        resultsFor: pending || results === null ? null : query,
        rows,
        kindOf: searchKeyKind,
        selecting: selection.selecting,
      });
      if (row === null) rememberSearch(text);
      else tapResultRow(row, { integrated, onOpen: remember, onGeniusHit: openGeniusHit });
    },
    [
      query,
      pending,
      submitLyrics,
      results,
      rows,
      selection.selecting,
      integrated,
      remember,
      openGeniusHit,
    ],
  );

  useImperativeHandle(commands, () => ({ submit, submitLyrics }), [submit, submitLyrics]);

  // The release runner's typing response: the results for what was typed, on screen.
  useEffect(() => {
    if (pending || results === null) return undefined;
    const frame = requestAnimationFrame(() => {
      if (typed.current === query) perfMark("search.results", query);
    });
    return () => cancelAnimationFrame(frame);
  }, [pending, results, typed, query]);

  // What's shown; a change crossfades in place. Results and no results count as
  // one, so refining a query never animates or remounts the list.
  const content = !active ? "recents" : results === null ? "preparing" : "results";
  // With YT Music on, its results (or its quiet line) show when the library has nothing.
  const noResults =
    libraryEmpty &&
    ytView === null &&
    ytBlock === null &&
    lyricHits.length === 0 &&
    onlineLyrics.length === 0 &&
    onlineLyricsStatus === null;
  return (
    <View style={{ flex: 1 }}>
      <LayoutAnimationConfig skipEntering>
        <Animated.View
          key={content}
          pointerEvents={pending ? "none" : "auto"}
          importantForAccessibility={pending ? "no-hide-descendants" : "auto"}
          accessibilityElementsHidden={pending}
          entering={
            reduceMotion
              ? undefined
              : FadeIn.duration(motionDuration(MOTION_MS.searchCrossfade)).reduceMotion(
                  ReduceMotion.Never,
                )
          }
          exiting={
            reduceMotion
              ? undefined
              : FadeOut.duration(motionDuration(MOTION_MS.searchCrossfade)).reduceMotion(
                  ReduceMotion.Never,
                )
          }
          style={StyleSheet.absoluteFill}
        >
          {content === "recents" ? (
            <RecentSearchList onPick={pickRecent} />
          ) : content === "preparing" ? (
            <Text
              accessibilityLiveRegion="polite"
              variant="subheadline"
              tone="secondary"
              style={{ paddingHorizontal: grid.margin, paddingTop: CELL * 3 }}
            >
              {strings.playbackText.gettingYourLibraryReadyToSearch}
            </Text>
          ) : (
            // Refining a query keeps the list as it is: only the message taking its place fades.
            <Crossfade
              swapKey={noResults ? "none" : "list"}
              duration={MOTION_MS.searchCrossfade}
              style={{ flex: 1 }}
            >
              {noResults ? (
                <EmptyState
                  icon={IconSearch}
                  title={strings.playbackText.noResults}
                  message={strings.playbackText.nothingInYourLibraryMatchesValue(query.trim())}
                />
              ) : (
                <SearchResultsList
                  query={pending ? null : query}
                  filters={filters}
                  rows={rows}
                  onOpen={remember}
                  onShowAll={showAll}
                  onShowAllLyrics={showAllLyrics}
                  onGeniusHit={openGeniusHit}
                  pendingGeniusHit={pendingGeniusHit}
                  onRetryGenius={lookupsFailed ? retryLookups : retryGeniusLyrics}
                  integrated={integrated}
                  selection={selection}
                />
              )}
            </Crossfade>
          )}
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
});
