import IconDots from "@tabler/icons-react-native/IconDots";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconWifiOff from "@tabler/icons-react-native/IconWifiOff";
import {
  isSmartRulesId,
  isMadeForYouId,
  isTakenOutOf,
  largeCoverRadius,
  MOTION_MS,
  madeForYouEmpty,
  RADIUS,
  smartLimitText,
  smartPlaylistReason,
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
  type SmartRules,
  type TakeOutPlace,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useLocalSearchParams } from "expo-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { CountWithToggle } from "@/catalog/CountWithToggle";
import { PlayShuffle } from "@/catalog/PlayShuffle";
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
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { MotionSlot } from "@/motion/MotionSlot";
import { online, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playDiscoverSongs } from "@/playback/actions";
import { SongList } from "@/songs/SongList";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import type { SongListEntry } from "@/songs/songListSources";
import { playsOffline, usePlayableFirst } from "@/songs/usePlayableFirst";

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
 * A smart playlist of Made for you: its mosaic, name, a reason saying where its
 * songs come from, the usual count line, Play and Shuffle, then its songs in
 * the rule's order (a Throwbacks step's with each song's plays that week,
 * "9×"). Its ⋯ beside Back opens its menu (Play Next, Add to Queue, Edit Rules, Removed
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
 * the criteria and Core's sentence saying why (from the owner's rules when it has
 * some), with no cover, and Edit Rules on the three that have rules. After a
 * save the old list stays, faded, the count line saying "Updating…", until
 * the new one is ready: no spinner, no skeleton. With a newer Wave's rules it
 * says to update Wave, with See Updates, and nothing plays or opens the
 * editor; its menu still has Restore Original. Playing records the
 * playlist's context and queues the list as the page shows it. Offline a while, the songs that
 * play come first (`usePlayableFirst`).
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

/** The criteria stay available even when no song matches. */
function SmartCriteria({ id, details }: { id: SmartRulesId; details: SmartRules }) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  return (
    <View className="bg-fill px-4 py-3" style={{ gap: CELL, borderRadius: RADIUS.overlay }}>
      <Text variant="footnote" tone="secondary">
        {texts.matchLead} {texts.match[details.match].toLowerCase()}
      </Text>
      {details.rules.map((rule, index) => {
        const text = smartRuleText(rule, strings);
        const favorite = rule.field === "favorite" && rule.op === "is";
        const criterion = favorite
          ? strings.madeForYou.favoriteCriterion
          : (rule.field === "lastPlayed" || rule.field === "added") && rule.op === "moreThan"
            ? strings.madeForYou.cutoff(text.field, texts.period(rule.value.count, rule.value.unit))
            : `${text.field} · ${text.value}`;
        return (
          <Text
            key={`${rule.field}:${index}`}
            variant={favorite ? "subheadline" : "footnote"}
            tone={favorite ? "foreground" : "secondary"}
          >
            {criterion}
          </Text>
        );
      })}
      {details.limit !== null && (
        <Text variant="footnote" tone="secondary">
          {texts.limit} {"\u00b7"} {smartLimitText(details.limit, strings)}
        </Text>
      )}
      <TextButton
        className="self-start"
        label={texts.editRules}
        onPress={() => openSmartRules(id)}
        labelVariant={{ variant: "footnote" }}
      />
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

/**
 * The list's fade: the old one dims while the new one is worked out, which then brightens in its
 * place, and a first answer fades in. A page that opens on its songs wraps no row until then.
 */
const useListFade = (shown: number) => {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(shown);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const [fades, setFades] = useState(shown !== 1);
  if (shown !== 1 && !fades) setFades(true);
  useEffect(() => {
    opacity.set(
      reduced ? shown : withTiming(shown, timingConfig(motionDuration(MOTION_MS.skipIn))),
    );
  }, [opacity, reduced, shown]);
  const row = useCallback(
    (content: ReactElement) => <Animated.View style={style}>{content}</Animated.View>,
    [style],
  );
  return { style, row: fades ? row : undefined };
};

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
  const context = useMemo(() => smartPlayContext(playlist.id), [playlist.id]);
  const order = usePlayableFirst(playlist.songs, listed, context);
  const items = useMemo((): readonly Item[] => {
    const lines = new Set<string>();
    return order.rows.flatMap((entry, place): Item[] => {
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
      const { release } = entry;
      if (release === undefined || release.key === order.rows[place - 1]?.release?.key)
        return [row];
      // Offline, a release has a line over its songs that play and one over the others.
      const again = lines.has(release.key);
      lines.add(release.key);
      return [
        {
          type: "release",
          key: again ? `r${release.key}:others` : `r${release.key}`,
          line: madeForYouReleaseLine(release, strings, language),
        },
        row,
      ];
    });
  }, [playlist.id, order.rows, strings, language]);
  // The queue is the list as the page shows it: playing freezes it.
  const play = useCallback(
    (start: number | undefined, shuffle = false) =>
      void playDiscoverSongs((shuffle ? order.shuffled : order.rows).map(listed), start, context, {
        shuffle,
      }),
    [order.shuffled, order.rows, context],
  );

  const streams = playlist.songs.some((entry) => entry.source === "stream");
  const offlineLine =
    !isOnline && streams
      ? strings.madeForYou.offlineCount(
          playlist.songs.filter((entry) => playsOffline(listed(entry))).length,
        )
      : null;
  const countLine = smartPlaylistCountLine(
    playlist,
    updating,
    { durationMs: smartDuration(playlist), missing: missingCount(playlist) },
    strings,
  );
  // Use the saved criteria even while the previous list is still fading out.
  const rules = useSmartRules();
  const stored = takesOut === undefined ? null : rules[takesOut];
  const { newer, editRules: rulesId } = smartPlaylistChoices(playlist.id, { rules: stored });
  const reason = smartPlaylistReason(playlist.id, strings, at, stored);
  const hasSongs = playlist.songs.length > 0;
  const fade = useListFade(loading && !hasSongs ? 0 : updating ? UPDATING_OPACITY : 1);

  const body = hasSongs
    ? "songs"
    : newer
      ? "newer"
      : updating
        ? undefined
        : loading
          ? isOnline
            ? undefined
            : "offline"
          : "empty";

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
      <MotionSlot swapKey={hasSongs ? "cover" : "name"}>
        <View className="flex-row items-center" style={{ gap: CELL * 2 }}>
          {hasSongs && (
            <Animated.View style={fade.style}>
              <Mosaic
                paths={pageMosaic(playlist)}
                size={CELL * 13}
                radius={largeCoverRadius(CELL * 13)}
              />
            </Animated.View>
          )}
          <View className="flex-1" style={{ gap: CELL * 0.75 }}>
            <CompactTitleMark>
              <Text variant={hasSongs ? "title2" : "title1"} accessibilityRole="header">
                {madeForYouName(playlist.id, strings)}
              </Text>
            </CompactTitleMark>
            <Text variant="footnote" tone="secondary">
              {rulesId === null && `${strings.madeForYou.mark} `}
              {reason}
            </Text>
          </View>
        </View>
      </MotionSlot>
      <CountWithToggle
        count={countLine}
        toggle={
          rulesId === null
            ? null
            : {
                label: criteriaExpanded
                  ? strings.smartRules.hideCriteria
                  : strings.smartRules.showCriteria,
                expanded: criteriaExpanded,
                hint: criteriaExpanded ? undefined : strings.smartRules.lineHint,
                onPress: () => setCriteriaExpanded((expanded) => !expanded),
              }
        }
      />
      <MotionSlot swapKey={criteriaExpanded ? "criteria" : "hidden"}>
        {criteriaExpanded && rulesId !== null && (
          <SmartCriteria
            id={rulesId}
            details={stored?.kind === "rules" ? stored.rules : smartRulesOriginal(rulesId)}
          />
        )}
      </MotionSlot>
      <View>
        <MotionSlot swapKey={offlineLine === null ? undefined : "offline"}>
          {offlineLine !== null && (
            <Text variant="footnote" tone="secondary" style={{ paddingBottom: CELL * 2 }}>
              {offlineLine}
            </Text>
          )}
        </MotionSlot>
        <MotionSlot swapKey={body}>
          {hasSongs ? (
            <Animated.View style={fade.style}>
              <PlayShuffle onPlay={() => play(undefined)} onShuffle={() => play(undefined, true)} />
            </Animated.View>
          ) : newer ? (
            // A newer Wave's rules: nothing to play or edit here; its ⋯ keeps Restore Original.
            <View style={{ gap: CELL * 2 }}>
              <Text variant="body" tone="secondary">
                {strings.smartRules.updateWave}
              </Text>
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
            <View>
              <Text variant="body" tone="secondary">
                {madeForYouEmpty(playlist.id, strings, at, playlist.rules)}
              </Text>
              <MotionSlot swapKey={criteriaExpanded ? undefined : "edit"}>
                {rulesId !== null && !criteriaExpanded && (
                  <View style={{ paddingTop: CELL * 2 }}>
                    <TextButton
                      variant="pill"
                      className="self-start"
                      label={strings.smartRules.editRules}
                      onPress={() => openSmartRules(rulesId)}
                    />
                  </View>
                )}
              </MotionSlot>
            </View>
          )}
        </MotionSlot>
      </View>
    </View>
  );

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader actions={menu} />
      <SongList
        {...listProps}
        {...order.listProps}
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
        decorateRow={fade.row}
        extraData={fade.row}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={<CompactTitleHead>{head}</CompactTitleHead>}
      />
    </View>
  );
}
