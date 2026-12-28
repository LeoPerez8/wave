import IconDots from "@tabler/icons-react-native/IconDots";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconWifiOff from "@tabler/icons-react-native/IconWifiOff";
import {
  isSmartRulesId,
  isMadeForYouId,
  isTakenOutOf,
  largeCoverRadius,
  madeForYouEmpty,
  madeForYouLine,
  madeForYouName,
  madeForYouNeedsYouTubeMusic,
  madeForYouReleaseLine,
  ownSmartRules,
  smartRuleText,
  smartRulesOriginal,
  smartPlayContext,
  smartPlaylistChoices,
  smartPlaylistCountLine,
  smartPlaylistOnPage,
  takeOutKeyOf,
  type MadeForYouId,
  type MixedSong,
  type SmartRulesId,
  type TakeOutPlace,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useLocalSearchParams } from "expo-router";
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { LineWithActions, PlayShuffle } from "@/catalog/PlayShuffle";
import { useChromeInset } from "@/chrome/chrome";
import {
  CompactTitleFrame,
  CompactTitleHead,
  CompactTitleMark,
  useCompactTitleTopList,
} from "@/components/CompactTitle";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  pageMosaic,
  smartDuration,
  useMadeForYou,
  type SmartEntry,
  type SmartPlaylist,
} from "@/madeForYou/madeForYou";
import { openSmartRules, openUpdates } from "@/madeForYou/routes";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import { takeOutOfSmartPlaylist } from "@/madeForYou/takeOutSongs";
import { useTakenOutLists } from "@/madeForYou/takenOut";
import { useSmartRules } from "@/madeForYou/smartRules";
import { TextButton } from "@/components/TextButton";
import { online, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playDiscoverSongs } from "@/playback/actions";
import { SongList } from "@/songs/SongList";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import type { SongListEntry } from "@/songs/songListSources";

type Listed = MixedSong<NativeYtSong, SongRow>;

/**
 * A row of the page: a release's thin line (New releases for you), or a song at its place, with
 * a Throwbacks step's plays of it that week ("9×").
 */
type Item =
  | { readonly type: "release"; readonly key: string; readonly line: string }
  | {
      readonly type: "song";
      readonly key: string;
      readonly song: Listed;
      readonly place: number;
      /** A Throwbacks step: its counted plays that week ("9×"). */
      readonly plays: number | undefined;
      /** Global top: its place on the chart, which leads its row. */
      readonly position: number | undefined;
      /**
       * Where it can be taken out of and by which key (a keyed Library song of Forgotten
       * favorites, say; Core's `takeOutKeyOf`); undefined where it can't.
       */
      readonly takesOut: TakeOutPlace | undefined;
    };

const keyOf = (item: Item): string => item.key;

const listed = (entry: SmartEntry): Listed =>
  entry.source === "library"
    ? { source: "library", track: entry.track }
    : { source: "stream", song: entry.song };

/**
 * The smart playlist [id] as the page opened it: worked out once, then kept, so
 * an open page doesn't change by itself (it is worked out again on the next
 * opening). One opened before its first lookup (or Global top's chart) takes
 * the answer once it comes. Null when it isn't here today (or needs YT Music
 * while it's off); undefined until first read. After the owner's rules change
 * (a save, Restore Original, another phone's), the old list stays, [updating],
 * until the list the rules in force give is ready (Core's `smartPlaylistOnPage`).
 */
const useOpenedSmartPlaylist = (
  id: string,
): {
  readonly playlist: SmartPlaylist | null | undefined;
  readonly at: number;
  readonly updating: boolean;
} => {
  // The moment it opened: a Throwbacks step's line names its week then.
  const [at] = useState(Date.now);
  const all = useMadeForYou();
  const ytMusic = useYtMusicEnabled();
  // Global top with YT Music off isn't here: it has no songs to show then.
  const now =
    !isMadeForYouId(id) || (!ytMusic && madeForYouNeedsYouTubeMusic(id))
      ? null
      : all === undefined
        ? undefined
        : (all.find((list) => list.id === id) ?? null);
  const [opened, keep] = useState(now);
  const waiting = opened === undefined || (opened !== null && opened.status === "loading");
  const rules = useSmartRules();
  const inForce = isSmartRulesId(id) ? ownSmartRules(id, rules[id]) : null;
  const onPage = opened != null && !waiting ? smartPlaylistOnPage(opened, now, inForce) : null;
  const next = waiting ? now : onPage?.playlist;
  if (next !== undefined && next !== opened) keep(next);
  return {
    playlist: opened === undefined ? now : opened,
    at,
    updating: onPage?.updating ?? false,
  };
};

/**
 * A smart playlist of Made for you: its mosaic, name, a ✦ line saying where its
 * songs come from, the usual count line, Play and Shuffle, then its songs in
 * the rule's order (a Throwbacks step's with each song's plays that week,
 * "9×"). Its ⋯ at the count line's end (at the end of the sentence saying why
 * when it's empty) opens its menu (Play Next, Add to Queue, Edit Rules, Removed
 * from This Playlist while it has songs taken out, Restore Original while the
 * owner's rules differ, Show in Playlists), always, so an
 * empty one shown in Playlists can be taken out from its page. Play only: no
 * sort, no Add Songs, no edit mode, no drag; a song's long press has the usual
 * song menu, without Remove from Playlist. On Forgotten favorites, Just arrived
 * and Never played a left swipe set to Remove, and the song menu's Remove from
 * This Playlist, take the song out of that playlist only (`takeOutSongs.ts`):
 * its row slides out, and the page leaves out every song taken out since it
 * opened. New releases for you has a thin line before each
 * release ("Single · 12 Dec"), and Global top's rows lead with their chart
 * place; opened before its first lookup (or chart), its count line
 * says it's looking, with no song skeleton; offline, its YouTube Music songs
 * are greyed and a line says how many of the Library's play. Songs missing
 * from the phone are greyed and a tap downloads them, as in the Library, and
 * the count line says how many aren't here. Empty, it shows only its name,
 * the line and Core's sentence saying why (from the owner's rules when it has
 * some), with no cover, and Edit Rules on the three that have rules. After a
 * save the old list stays, faded, the count line saying "Updating…", until
 * the new one is ready: no spinner, no skeleton. With a newer Wave's rules it
 * says to update Wave, with See Updates, and nothing plays or opens the
 * editor; its menu still has Restore Original. Playing records the
 * playlist's context and queues the list as the page shows it.
 */
export default function SmartPlaylistScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const { strings } = useLocalisation();
  const { playlist, at, updating } = useOpenedSmartPlaylist(id);
  return (
    <CompactTitleFrame title={playlist ? madeForYouName(playlist.id, strings) : undefined}>
      <SmartPlaylistPage playlist={playlist} at={at} updating={updating} />
    </CompactTitleFrame>
  );
}

function SmartPlaylistPage({
  playlist,
  at,
  updating,
}: {
  playlist: SmartPlaylist | null | undefined;
  at: number;
  updating: boolean;
}) {
  const { strings } = useLocalisation();
  useScreenContent(playlist !== undefined);
  if (playlist === undefined) return <View className="flex-1 bg-background" />;
  if (playlist === null)
    return (
      <View className="flex-1 bg-background">
        <ScreenHeader />
        <EmptyState
          icon={IconSparkles}
          title={strings.madeForYou.gone.title}
          message={strings.madeForYou.gone.message}
        />
      </View>
    );
  return <SmartPlaylistSongs playlist={playlist} at={at} updating={updating} />;
}

/** The reason sentence and expandable criteria of an editable smart playlist (#3032). */
function SmartLine({
  playlist,
  at,
  expanded = false,
}: {
  playlist: SmartPlaylist;
  at: number;
  expanded?: boolean;
}) {
  const { strings } = useLocalisation();
  const rules = useSmartRules();
  const id = playlist.id;
  const stored = isSmartRulesId(id) ? rules[id] : null;
  const line = madeForYouLine(id, strings, at, stored);
  const details =
    !isSmartRulesId(id) || stored?.kind === "newer"
      ? null
      : stored?.kind === "rules"
        ? stored.rules
        : smartRulesOriginal(id);
  if (expanded) {
    if (details === null) return null;
    return (
      <View style={{ gap: CELL }}>
        <Text variant="footnote" tone="secondary">
          {strings.smartRules.matchLead} {strings.smartRules.match[details.match].toLowerCase()}
        </Text>
        {details.rules.map((rule, index) => {
          const text = smartRuleText(rule, strings);
          return (
            <Text key={`${rule.field}:${index}`} variant="footnote">
              {text.field} {"\u00b7"} {text.value}
            </Text>
          );
        })}
        <TextButton
          label={strings.smartRules.editRules}
          onPress={() => openSmartRules(id as SmartRulesId)}
          labelVariant={{ variant: "footnote" }}
        />
      </View>
    );
  }
  return (
    <View style={{ gap: CELL }}>
      <Text variant="subheadline" tone="secondary">
        <Text variant="subheadline" tone="accent">
          {`${strings.madeForYou.mark} `}
        </Text>
        {line}
      </Text>
    </View>
  );
}

/**
 * A row's list entry: a release's line, or a song whose stream greys while it can't play, a
 * Throwbacks step's with its plays that week.
 */
const songEntry = (item: Item): SongListEntry =>
  item.type === "release"
    ? { source: { kind: "discHeader", key: item.key, label: item.line } }
    : item.takesOut !== undefined
      ? takeOutEntry(listedEntry(item))
      : listedEntry(item);

/** A song row's entry, as any list of mixed songs has it. */
const listedEntry = (item: Extract<Item, { type: "song" }>): SongListEntry =>
  mixedSongEntry(
    item.song,
    item.position !== undefined
      ? { leading: { kind: "rankedCover", number: item.position } }
      : item.plays !== undefined
        ? { countedPlays: item.plays }
        : undefined,
    true,
  );

/** A row whose song can be taken out: its swipe set to Remove takes it out of this playlist. */
const takeOutEntry = (entry: SongListEntry): SongListEntry => ({
  ...entry,
  facts: { ...entry.facts, takesOut: true },
});

/** Where [entry] of the playlist [id] can be taken out of, by its key (Core's `takeOutKeyOf`). */
const takeOutPlace = (id: MadeForYouId, entry: SmartEntry): TakeOutPlace | undefined => {
  const recordingKey = takeOutKeyOf(id, entry);
  return recordingKey === null || !isSmartRulesId(id) ? undefined : { id, recordingKey };
};

/**
 * [opened] as its page shows it now: the songs taken out of it since it opened left out
 * (Core's `isTakenOutOf`), by the recording keys its songs carry: nothing is read for it.
 */
const useShownSmartPlaylist = (opened: SmartPlaylist, takesOut: SmartRulesId | undefined) => {
  const lists = useTakenOutLists();
  return useMemo(() => {
    if (takesOut === undefined || lists[takesOut] === undefined) return opened;
    const songs = opened.songs.filter(
      (entry) => !isTakenOutOf(lists, takesOut, takeOutKeyOf(takesOut, entry)),
    );
    return songs.length === opened.songs.length ? opened : { ...opened, songs };
  }, [opened, takesOut, lists]);
};

/** How faded the old list is while the saved rules' list is worked out. */
const UPDATING_OPACITY = 0.45;

/** A row of the old list while the new one is worked out: faded. */
const fadedRow = (row: ReactElement): ReactNode => (
  <View style={{ opacity: UPDATING_OPACITY }}>{row}</View>
);

/** Library songs of [playlist] missing from the phone: greyed, a tap downloads them. */
const missingCount = (playlist: SmartPlaylist): number =>
  playlist.songs.filter((entry) => entry.source === "library" && entry.track.path === null).length;

function SmartPlaylistSongs({
  playlist: opened,
  at,
  updating,
}: {
  playlist: SmartPlaylist;
  at: number;
  updating: boolean;
}) {
  const { language, strings } = useLocalisation();
  const [criteriaExpanded, setCriteriaExpanded] = useState(false);
  const takesOut = isSmartRulesId(opened.id) ? opened.id : undefined;
  const playlist = useShownSmartPlaylist(opened, takesOut);
  const bottomInset = useChromeInset();
  const { list, listProps } = useCompactTitleTopList();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  // Before the first lookup (Home's focus or the daily task starts it), the page waits for it.
  const loading = playlist.status === "loading";
  const items = useMemo(
    (): readonly Item[] =>
      playlist.songs.flatMap((entry, place): Item[] => {
        const song = listed(entry);
        const key = song.source === "library" ? `l${song.track.id}` : `s${song.song.videoId}`;
        const row: Item = {
          type: "song",
          key,
          song,
          place,
          plays: entry.plays,
          position: entry.position,
          takesOut: takeOutPlace(playlist.id, entry),
        };
        if (entry.release?.first !== true) return [row];
        return [
          {
            type: "release",
            key: `r${entry.release.key}`,
            line: madeForYouReleaseLine(entry.release, strings, language),
          },
          row,
        ];
      }),
    [playlist, strings, language],
  );
  const songs = useMemo(() => playlist.songs.map(listed), [playlist]);
  const context = useMemo(() => smartPlayContext(playlist.id), [playlist]);
  // The queue is the list as the page shows it: playing freezes it.
  const play = useCallback(
    (start: number | undefined, shuffle = false) =>
      void playDiscoverSongs(songs, start, context, { shuffle }),
    [songs, context],
  );

  const streams = playlist.songs.filter((entry) => entry.source === "stream").length;
  const offlineLine =
    !isOnline && streams > 0
      ? strings.madeForYou.offlineCount(playlist.songs.length - streams)
      : null;
  const countLine = smartPlaylistCountLine(
    playlist,
    updating,
    { durationMs: smartDuration(playlist), missing: missingCount(playlist) },
    strings,
  );
  // What its list was worked out by: a newer Wave's rules play nothing and can't be edited here.
  const { newer, editRules: rulesId } = smartPlaylistChoices(playlist.id, {
    rules: playlist.rules,
  });
  const faded = updating ? { opacity: UPDATING_OPACITY } : undefined;

  const menu = (
    <IconButton
      icon={IconDots}
      label={strings.madeForYou.actions}
      opensMenu
      onPress={() => openSmartPlaylistActions(playlist)}
    />
  );

  const head = (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      {playlist.songs.length > 0 && (
        <View className="flex-row items-center" style={{ gap: CELL * 2 }}>
          <View style={faded}>
            <Mosaic
              paths={pageMosaic(playlist)}
              size={CELL * 13}
              radius={largeCoverRadius(CELL * 13)}
            />
          </View>
          <View className="flex-1" style={{ gap: CELL / 2 }}>
            <CompactTitleMark>
              <Text variant="title2" accessibilityRole="header">
                {madeForYouName(playlist.id, strings)}
              </Text>
            </CompactTitleMark>
            <SmartLine playlist={playlist} at={at} />
          </View>
        </View>
      )}
      {playlist.songs.length === 0 && (
        <View style={{ gap: CELL / 2 }}>
          <CompactTitleMark>
            <Text variant="title1" accessibilityRole="header">
              {madeForYouName(playlist.id, strings)}
            </Text>
          </CompactTitleMark>
          <SmartLine playlist={playlist} at={at} />
        </View>
      )}
      {countLine !== null && (
        <LineWithActions
          actions={
            <View className="flex-row items-center" style={{ gap: CELL }}>
              {rulesId !== null && (
                <TextButton
                  label={
                    criteriaExpanded
                      ? strings.smartRules.hideCriteria
                      : strings.smartRules.showCriteria
                  }
                  accessibilityState={{ expanded: criteriaExpanded }}
                  accessibilityHint={strings.smartRules.lineHint}
                  onPress={() => setCriteriaExpanded((expanded) => !expanded)}
                  labelVariant={{ variant: "footnote" }}
                />
              )}
              {menu}
            </View>
          }
        >
          <Text variant="catalog" tone="secondary" tabular>
            {countLine}
          </Text>
        </LineWithActions>
      )}
      {criteriaExpanded && rulesId !== null && <SmartLine playlist={playlist} at={at} expanded />}
      {offlineLine !== null && (
        <Text variant="footnote" tone="secondary">
          {offlineLine}
        </Text>
      )}
      {playlist.songs.length > 0 ? (
        <View style={faded}>
          <PlayShuffle onPlay={() => play(undefined)} onShuffle={() => play(undefined, true)} />
        </View>
      ) : newer ? (
        // A newer Wave's rules: nothing to play or edit here; its ⋯ keeps Restore Original.
        <View style={{ gap: CELL * 2 }}>
          <LineWithActions actions={menu}>
            <Text variant="body" tone="secondary">
              {strings.smartRules.updateWave}
            </Text>
          </LineWithActions>
          <TextButton
            variant="pill"
            className="self-start"
            label={strings.smartRules.seeUpdates}
            onPress={openUpdates}
          />
        </View>
      ) : updating ? null : loading ? (
        // Nothing kept and offline: the usual no-connection message; online, the count line waits.
        !isOnline && (
          <EmptyState
            icon={IconWifiOff}
            title={strings.library.offline}
            message={strings.library.songsNeedNetwork}
          />
        )
      ) : (
        // No count line: its ⋯ ends the sentence, so an empty shown one can still leave Playlists.
        <View style={{ gap: CELL * 2 }}>
          <LineWithActions actions={menu}>
            <Text variant="body" tone="secondary">
              {madeForYouEmpty(playlist.id, strings, at, playlist.rules)}
            </Text>
          </LineWithActions>
          {rulesId !== null && (
            <TextButton
              variant="pill"
              className="self-start"
              label={strings.smartRules.editRules}
              onPress={() => openSmartRules(rulesId)}
            />
          )}
        </View>
      )}
    </View>
  );

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      <SongList
        {...listProps}
        ref={list}
        className="flex-1"
        data={items}
        keyExtractor={keyOf}
        song={songEntry}
        context={context}
        onPlay={(item) => {
          if (item.type === "song") play(item.place);
        }}
        onMenu={(item, options) => {
          if (item.type === "song")
            openMixedSongActions(item.song, {
              ...options,
              smartPlaylist: item.takesOut,
            });
        }}
        onSongSwipe={(item, shown) => {
          if (item.type === "song") runMixedSongSwipe(item.song, shown);
        }}
        onSongRemove={
          takesOut === undefined
            ? undefined
            : (item) =>
                item.type === "song" && item.takesOut !== undefined
                  ? takeOutOfSmartPlaylist(item.takesOut)
                  : undefined
        }
        decorateRow={updating ? fadedRow : undefined}
        extraData={updating}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={<CompactTitleHead>{head}</CompactTitleHead>}
      />
    </View>
  );
}
