import { useRenderCost } from "@/lib/renderCost";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import {
  SEARCH_FILTERS,
  searchFilterSections,
  searchKeyRow,
  toggleSearchFilter,
  type GeniusLyricsHit,
  type SearchFilter,
  type SearchKind,
} from "@wave/core";
import { useFocusEffect } from "expo-router";
import {
  memo,
  type ComponentRef,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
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

import IconX from "@tabler/icons-react-native/IconX";
import { IconButton } from "@/components/IconButton";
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
import { songOf, tapResultRow } from "@/search/resultTap";
import { geniusHitLookup } from "@/search/GeniusHitActions";
import { geniusHitOpener } from "@wave/client/geniusHitMenu";
import { openRecognize, recognizeAvailable } from "@/recognize/RecognizeCard";
import { useSearchRequests } from "@/search/queryRequest";
import { useYtMusicSection } from "@/search/ytMusicSearch";
import { useSearchFieldFocus } from "@/search/fieldFocus";
import { SearchField } from "@/search/SearchField";
import { SearchFilterPills } from "@/search/SearchFilterPills";
import { useLocalResults } from "@/search/useLocalResults";
import { useSearchIndex } from "@/search/searchIndex";
import { useTopArtistSongs } from "@/search/topArtistSongs";
import { SearchResultsList } from "@/search/SearchResultsList";
import { useListSelection } from "@/selection/useListSelection";
import { useSearchDownloads, useHeldYtSectionView, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { CardRow } from "@/catalog/cards/CardParts";
import { openedRecents, RecentLead, useStored } from "@/library/round5";
import { useThemeColor } from "@/theme/useThemeColor";
import { PageTopGradient } from "@/pageGradient/PageGradient";

const NO_YT_SONGS: readonly NativeYtSong[] = [];
const NO_SONG_ROWS: readonly SongRow[] = [];
const NO_ITEMS: readonly TrackItem[] = [];
const NO_GENIUS_HITS: readonly GeniusLyricsHit[] = [];
const NO_FILTERS: readonly SearchFilter[] = [];

function RecentSearches({ onPick }: { onPick: (query: string) => void }) {
  const { strings } = useLocalisation();
  const recent = useRecentSearches();
  const opened = useStored(openedRecents);
  const quiet = useThemeColor("secondary");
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
      {/* The label sits 8dp over its first row; Clear shares its bottom edge and keeps a 48dp target through slop. */}
      <View className="mb-2 flex-row items-end justify-between" style={{ paddingTop: CELL * 1.5 }}>
        <CatalogLine header>{strings.playbackText.recentSearches}</CatalogLine>
        <TextButton
          label={strings.playbackText.clear}
          tone="secondary"
          onPress={clearRecentSearches}
          style={{ minHeight: 0 }}
          hitSlop={{ top: CELL * 3, bottom: CELL / 4 }}
        />
      </View>
      {opened.map((item) => (
        <View key={item.key} className="flex-row items-center">
          <View className="flex-1">
            <CardRow
              lead={<RecentLead item={item} />}
              title={item.title}
              detail={item.detail}
              onPress={() => {}}
            />
          </View>
          <IconButton
            icon={IconX}
            tone="secondary"
            label={`${strings.playbackText.clear}, ${item.title}`}
            onPress={() => {}}
          />
        </View>
      ))}
      {recent.map((query) => (
        <View key={query} className="flex-row items-center">
          <View className="items-center" style={{ width: CELL * 5, marginRight: CELL * 1.5 }}>
            <IconSearch size={20} color={quiet} strokeWidth={1.75} />
          </View>
          <View className="flex-1">
            <CardChoiceRow label={query} divider={false} onPress={() => onPick(query)} />
          </View>
          <IconButton
            icon={IconX}
            tone="secondary"
            label={`${strings.playbackText.clear}, ${query}`}
            onPress={() => {}}
          />
        </View>
      ))}
    </ScrollView>
  );
}

/** Search's Recognize Song button opens the listening card; none in a build without Recognize. */
const recognizeSong = recognizeAvailable ? () => openRecognize() : undefined;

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
  const remember = useCallback(() => rememberSearch(typed.current), []);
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
        <Text accessibilityRole="header" variant="largeTitle">
          {strings.playbackText.search}
        </Text>
        <SearchField
          ref={field}
          value={query}
          onChange={changeQuery}
          onSubmit={submit}
          onLayout={focus.onLayout}
          onFocusChange={focus.onFocusChange}
          onRecognize={recognizeSong}
        />
      </View>
      <SearchFilterPills pills={SEARCH_FILTERS} on={filters} onToggle={toggleFilter} />
      <SearchContent
        query={deferredQuery}
        typed={typed}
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
  commands: RefObject<SearchCommands | null>;
  libraryWanted: boolean;
  filters: readonly SearchFilter[];
  expansion: typeof NO_EXPANSION;
  remember: () => void;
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
  const placement = useSongsInPlace(holding, view?.songs ?? NO_YT_SONGS, find);
  // Lyrics read their word index once typing pauses, or on submit; the rest answers from memory.
  const {
    current: lyricsCurrent,
    hits: local,
    submit: submitLyrics,
  } = useLocalLyricsSearch(query, library?.songs ?? NO_SONG_ROWS);
  // Genius isn't asked for a query that names the song on top by its title.
  const namesSong = matches !== null && namesTopSong(matches, view, query);
  const { state: geniusLyrics, retry: retryGeniusLyrics } = useGeniusLyricsSearch(
    query,
    libraryResults !== null,
    namesSong,
  );
  // A Library artist on top, with Online, counts the songs their online page adds.
  const topArtist = matches?.top?.kind === "artist" ? matches.top.artist : null;
  const artistSongs = useTopArtistSongs(ytSection, topArtist, inLibrary?.hasSong ?? null);
  // Idle, loading and disabled all contribute the same empty Genius section.
  const hits = geniusLyrics.status === "hits" ? geniusLyrics.hits : NO_GENIUS_HITS;
  const status =
    geniusLyrics.status === "signedOut" ||
    geniusLyrics.status === "offline" ||
    geniusLyrics.status === "failed"
      ? geniusLyrics.status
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
    onlineLyricsStatus,
    ytBlock,
    sections,
    parts,
    currentLines,
  ]);
  // Song results can be selected. The selection lives here, not in the list,
  // so a new query (or none matching) keeps it: checked songs that drop out of
  // the results stay checked, found again among every song shown since.
  const [seen] = useState(() => new Map<string, TrackItem>());
  useLayoutEffect(() => {
    for (const song of songs) seen.set(trackItemKey(song), song);
  }, [songs, seen]);
  const lookup = useCallback((key: string) => seen.get(key), [seen]);
  const selection = useListSelection({
    items: songs,
    keyOf: trackItemKey,
    target: tracksTarget,
    lookup,
  });

  // A tapped Genius result plays what its long press would, one at a time; its row shows
  // it's being looked up meanwhile. One found nowhere shows a toast and stays in Search.
  const [pendingGeniusHit, setPendingGeniusHit] = useState<number | null>(null);
  const [openGeniusHit] = useState(() => {
    const open = geniusHitOpener(geniusHitLookup, {
      play: (song) => void playSearchSong(song),
      notFound: () =>
        void showToast(currentLocalisation().strings.playbackText.couldntFindThisSong),
      pending: (hit) => setPendingGeniusHit(hit?.id ?? null),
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

  // What's shown; a change of it rises in. Results and no results count as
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
    <LayoutAnimationConfig skipEntering>
      <Animated.View
        key={content}
        pointerEvents={pending ? "none" : "auto"}
        importantForAccessibility={pending ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={pending}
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
            integrated={integrated}
            selection={selection}
          />
        )}
      </Animated.View>
    </LayoutAnimationConfig>
  );
});
