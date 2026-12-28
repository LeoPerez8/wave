import { useIsFocused } from "expo-router";
import { MotionSlot } from "@/motion/MotionSlot";
import {
  HEALTH_PROBLEMS,
  PLAYLIST_PROBLEMS,
  formatNumber,
  formatStorageSize,
  healthAllInOrder,
  healthBarPercent,
  healthContext,
  healthCount,
  healthFixIds,
  healthHeader,
  healthLeftCount,
  healthRow,
  healthSourceLine,
  healthToFix,
  type HealthContext,
  type HealthProblem,
  type HealthRow,
  type HealthRunProgress,
  type LibraryHealth,
  type PlaylistAction,
  type PlaylistProblem,
  type PlaylistRow,
  playlistHealthCount,
  playlistHealthRow,
  videoSwapProgress,
} from "@wave/core";
import { useEffect, useState, type ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SkeletonLine } from "@/catalog/SkeletonLine";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { router } from "@/lib/timingRouter";
import { useScreenContent } from "@/lib/screenTiming";
import { ensureAutoFixWeek, useAutoFixWeek } from "@/library/autoFix";
import { ensureEntrySwaps, useEntrySwaps } from "@/library/entrySwaps";
import { ensureUpdatedGenres, useUpdatedGenres } from "@/library/genreUpdates";
import { cancelFixSongs, useHealthFixedCount, useFixSongsRun } from "@/library/findLyricsAndGenre";
import {
  cancelVideoSwap,
  ensureLibraryHealth,
  fixFromHealth,
  healthRunning,
  useHealthCount,
  useHealthOnline,
  useHealthView,
  useVideoSwapRun,
} from "@/library/libraryHealth";
import {
  downloadPlaylists,
  ensurePlaylistHealth,
  findOtherVersions,
  searchEntriesAgain,
  usePlaylistHealth,
  type PlaylistHealthState,
} from "@/library/playlistHealth";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import {
  setLyricsAndGenreLookupsEnabled,
  useLyricsAndGenreLookupsEnabled,
} from "@/settings/lyricsAndGenre";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { BottomAction, useListBottomRoom } from "./BottomAction";
import {
  SECTION_GAP,
  SettingsEditorScreen,
  SettingsPageRow,
  SettingsSectionHeading,
} from "./SettingsPage";

/** The count column: wide enough for "1.903" in Title 1, so the names line up. */
const COUNT_WIDTH = CELL * 9;
/** A count's row: the Title 1 count beside a name over its source line. */
const ROW_HEIGHT = CELL * 9;
/** The bar under the header line. */
const BAR = 4;
/**
 * From this font scale a row's button goes under its name, so the count and the button don't
 * squeeze the name until a word breaks ("Indispon/íveis" at font 2).
 */
const STACKED_FONT_SCALE = 1.5;

/** A count row's frame: the count and name, with the button beside them, or under them at large text. */
const useRowFrame = () => {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= STACKED_FONT_SCALE;
  return {
    row: stacked ? undefined : "flex-row items-center",
    button: stacked ? { alignSelf: "flex-end" as const, paddingBottom: CELL } : undefined,
  };
};

/** A Playlists row's list, by its route. */
const PLAYLIST_LIST = {
  notFound: "not-found",
  unavailable: "unavailable",
  repeated: "repeated",
  onlineOnly: "online-only",
} as const satisfies { readonly [P in PlaylistProblem]: string };

/**
 * Opens a problem's list (or the songs left as they are, a Playlists row's list, the entries
 * swapped or the genres replaced on their own).
 */
const openHealthList = (
  list:
    HealthProblem | "left" | "swapped" | "genres-updated" | (typeof PLAYLIST_LIST)[PlaylistProblem],
): void => router.push(`/settings/library-health/${list}`);

/**
 * What the rows need besides the counts, as the page and its lists share it: the network, Fix
 * Songs Online, the page's run (its progress while it goes on) and Swap for the Original's.
 */
export const useHealthContext = (
  health: LibraryHealth | null,
): {
  readonly context: HealthContext | null;
  readonly run: HealthRunProgress | null;
  readonly online: boolean;
  readonly lookupsOn: boolean;
} => {
  const view = useHealthView();
  const online = useHealthOnline();
  const lookupsOn = useLyricsAndGenreLookupsEnabled();
  const fixing = useFixSongsRun();
  const swap = useVideoSwapRun();
  const running = healthRunning(view, fixing);
  const videoSwap = swap === null ? null : videoSwapProgress(swap);
  return {
    context:
      health === null
        ? null
        : healthContext(view.run, health, { online, lookupsOn, running, videoSwap }),
    run: running && fixing.status === "running" ? fixing : null,
    online,
    lookupsOn,
  };
};

/**
 * Settings › Library › Library Health: the share of the Library in order, then one row per
 * problem with its count, where the fix comes from and its button, then the Playlists section
 * with its own counts, then the songs left as they are, the playlist entries swapped for the
 * original on their own and the genres Wave replaced. The bottom button runs Fix Songs on every online problem at once, and
 * cancels it; while Music Videos swaps, it cancels that.
 */
export function LibraryHealthPage() {
  const { strings, language } = useLocalisation();
  const h = strings.libraryHealth;
  const focused = useIsFocused();
  const count = useHealthCount();
  const fixed = useHealthFixedCount();
  const alone = useAutoFixWeek();
  const bottomRoom = useListBottomRoom();
  useEffect(() => {
    ensureLibraryHealth();
    ensurePlaylistHealth();
    ensureEntrySwaps();
    ensureAutoFixWeek();
    ensureUpdatedGenres();
  }, []);
  useScreenContent(true);
  const swaps = useEntrySwaps();
  const genres = useUpdatedGenres();
  const swapping = useVideoSwapRun() !== null;
  const [showZero, setShowZero] = useState(false);

  const health = count.status === "ready" ? count.health : null;
  const { context, run, online, lookupsOn } = useHealthContext(health);
  const allInOrder = health !== null && healthAllInOrder(health);
  const toFix =
    health === null || context === null ? [] : healthFixIds(health, healthToFix(health, context));
  const left = health === null ? 0 : healthLeftCount(health);
  const line = healthHeader(health, { run, online, lookupsOn }, strings);

  return (
    <SettingsEditorScreen title={h.title}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: bottomRoom,
        }}
      >
        <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
          {count.status === "counting" && count.total !== null
            ? h.headerCounting(count.total)
            : line}
        </Text>
        <Text variant="footnote" tone="secondary">
          {h.fixedHere(fixed)}
        </Text>
        {alone > 0 && (
          <Text variant="footnote" tone="secondary">
            {h.fixedAlone(alone)}
          </Text>
        )}
        <ShareBar percent={healthBarPercent(health, run)} />
        <MotionSlot active={focused} swapKey={allInOrder ? "clear" : "lookups"}>
          {health !== null && !lookupsOn && !allInOrder ? (
            <View className="flex-row items-center" style={{ gap: CELL * 2, marginBottom: CELL }}>
              <Text variant="footnote" tone="secondary" className="flex-1">
                {h.lookupsOff}
              </Text>
              <TextButton label={h.turnOn} onPress={() => setLyricsAndGenreLookupsEnabled(true)} />
            </View>
          ) : (
            allInOrder && (
              <Text variant="body" className="py-3">
                {h.allInOrderLine}
              </Text>
            )
          )}
        </MotionSlot>
        <HealthProblemSection
          kind="automatic"
          problems={HEALTH_PROBLEMS.filter(
            (problem) => problem !== "duplicates" && problem !== "videos",
          )}
          health={health}
          context={context}
          language={language}
        />
        <HealthProblemSection
          kind="manual"
          problems={HEALTH_PROBLEMS.filter(
            (problem) => problem === "duplicates" || problem === "videos",
          )}
          health={health}
          context={context}
          language={language}
        />
        <MotionSlot active={focused}>
          {health !== null && (
            <ZeroCategories
              health={health}
              context={context}
              language={language}
              expanded={showZero}
              onToggle={() => setShowZero((shown) => !shown)}
            />
          )}
        </MotionSlot>
        <PlaylistsSection online={online} language={language} />
        {(left > 0 || swaps.length > 0 || genres.length > 0) && (
          <View style={{ marginTop: SECTION_GAP }}>
            {left > 0 && (
              <>
                <Hairline />
                <SettingsPageRow
                  title={h.left}
                  summary={h.leftCount(left)}
                  onPress={() => openHealthList("left")}
                />
              </>
            )}
            {swaps.length > 0 && (
              <>
                <Hairline />
                <SettingsPageRow
                  title={h.swapped.title}
                  summary={h.swapped.count(swaps.length)}
                  onPress={() => openHealthList("swapped")}
                />
              </>
            )}
            {genres.length > 0 && (
              <>
                <Hairline />
                <SettingsPageRow
                  title={h.genreUpdates.title}
                  summary={h.swapped.count(genres.length)}
                  onPress={() => openHealthList("genres-updated")}
                />
              </>
            )}
          </View>
        )}
      </ScrollView>
      <MotionSlot active={focused} swapKey={swapping ? "video" : "songs"}>
        {swapping ? (
          <BottomAction>
            <TextButton
              variant="pill"
              className="items-center"
              label={h.cancel}
              onPress={cancelVideoSwap}
            />
          </BottomAction>
        ) : (
          (run !== null || (health !== null && lookupsOn && toFix.length > 0)) && (
            <BottomAction>
              <TextButton
                variant="pill"
                className="items-center"
                label={run !== null ? h.cancel : h.fixAll(toFix.length)}
                disabled={run === null && !online}
                onPress={() =>
                  run !== null
                    ? cancelFixSongs()
                    : health !== null &&
                      context !== null &&
                      fixFromHealth(healthToFix(health, context))
                }
              />
            </BottomAction>
          )
        )}
      </MotionSlot>
    </SettingsEditorScreen>
  );
}

function HealthProblemSection({
  kind,
  problems,
  health,
  context,
  language,
}: {
  kind: "automatic" | "manual";
  problems: readonly HealthProblem[];
  health: LibraryHealth | null;
  context: HealthContext | null;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const focused = useIsFocused();
  return (
    <View>
      <SettingsSectionHeading>{h.sections[kind]}</SettingsSectionHeading>
      {problems.map((problem) => (
        <MotionSlot active={focused} key={problem} swapKey={health === null ? "counting" : "ready"}>
          {(health === null || healthCount(health, problem) > 0) && (
            <ProblemRow
              problem={problem}
              count={health === null ? null : healthCount(health, problem)}
              row={
                health === null || context === null
                  ? null
                  : healthRow(problem, healthCount(health, problem), context)
              }
              language={language}
            />
          )}
        </MotionSlot>
      ))}
      <Hairline />
    </View>
  );
}

function ZeroCategories({
  health,
  context,
  language,
  expanded,
  onToggle,
}: {
  health: LibraryHealth;
  context: HealthContext | null;
  language: Parameters<typeof formatNumber>[0];
  expanded: boolean;
  onToggle: () => void;
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const clear = HEALTH_PROBLEMS.filter((problem) => healthCount(health, problem) === 0);
  if (clear.length === 0) return null;
  return (
    <>
      <Hairline />
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? h.collapseClear : h.expandClear}: ${h.clearCategories(clear.length)}`}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        haptic="selection"
        className="flex-row items-center justify-between py-3"
      >
        <Text variant="body" tone="secondary">
          {h.clearCategories(clear.length)}
        </Text>
        <Text variant="body" tone="secondary">
          {expanded ? "⌃" : "⌄"}
        </Text>
      </Press>
      {expanded &&
        clear.map((problem) => (
          <ProblemRow
            key={problem}
            problem={problem}
            count={0}
            row={context === null ? null : healthRow(problem, 0, context)}
            language={language}
          />
        ))}
    </>
  );
}

/** The share in order, as a teal bar on the fill. */
function ShareBar({ percent }: { percent: number }) {
  return (
    <View
      className="bg-fill rounded-full overflow-hidden"
      style={{ height: BAR, marginTop: CELL * 1.5, marginBottom: CELL * 2 }}
      importantForAccessibility="no-hide-descendants"
    >
      <View className="bg-accent rounded-full" style={{ height: BAR, width: `${percent}%` }} />
    </View>
  );
}

/**
 * A problem's row: its count (a skeleton while counting, teal at zero), its name over where the
 * fix comes from or how the run went, and its button. Tapping the count or the name opens the
 * list.
 */
function ProblemRow({
  problem,
  count,
  row,
  language,
}: {
  problem: HealthProblem;
  count: number | null;
  row: HealthRow | null;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const zero = count === 0;
  const source = row === null ? null : healthSourceLine(row, h);
  const figure = count === null ? null : formatNumber(language, count);
  const action = row?.action ?? null;
  return (
    <ProblemRowFrame
      label={[h.problems[problem], figure, source].filter(Boolean).join(", ")}
      disabled={count === null || zero}
      onOpen={() => openHealthList(problem)}
      figure={
        figure === null ? (
          <View style={{ width: CELL * 6 }}>
            <SkeletonLine lineHeight={34} width="100%" />
          </View>
        ) : (
          <Text variant="title1" tabular tone={zero ? "accent" : "foreground"}>
            {figure}
          </Text>
        )
      }
      name={h.problems[problem]}
      line={
        source === null ? (
          <SkeletonLine lineHeight={18} width="55%" />
        ) : (
          // A stopped run says so in the same neutral grey: ember stays for favorite and playing.
          <Text variant="footnote" tone="secondary">
            {source}
          </Text>
        )
      }
      button={
        action === null
          ? null
          : {
              label: h.actions[action],
              disabled: row?.disabled === true,
              onPress: () =>
                action === "see" ? openHealthList(problem) : fixFromHealth([problem]),
            }
      }
    />
  );
}

/**
 * The frame both sections' problem rows share: the count and the name over its line in one
 * press that opens the list, and the row's own button beside it.
 */
function ProblemRowFrame({
  label,
  disabled,
  onOpen,
  figure,
  name,
  line,
  button,
}: {
  label: string;
  disabled: boolean;
  onOpen: () => void;
  figure: ReactNode;
  name: string;
  line: ReactNode;
  button: { label: string; disabled: boolean; onPress: () => void } | null;
}) {
  const frame = useRowFrame();
  return (
    <View>
      <Hairline />
      <View className={frame.row} style={{ minHeight: ROW_HEIGHT, gap: CELL }}>
        <Press
          className={
            frame.row === undefined ? "flex-row items-center" : "flex-1 flex-row items-center"
          }
          style={{ gap: CELL * 2, paddingVertical: CELL }}
          accessibilityRole="button"
          accessibilityLabel={label}
          disabled={disabled}
          onPress={onOpen}
          haptic="selection"
        >
          <View style={{ minWidth: COUNT_WIDTH, alignItems: "flex-end" }}>{figure}</View>
          <View className="flex-1">
            <Text variant="body" weight={500}>
              {name}
            </Text>
            {line}
          </View>
        </Press>
        {button !== null && (
          <TextButton
            style={frame.button}
            label={button.label}
            disabled={button.disabled}
            onPress={button.onPress}
          />
        )}
      </View>
    </View>
  );
}

/**
 * The Playlists section, under the Library's rows (and under the all-in-order sentence): what the
 * playlists hold that doesn't play, plays twice or plays only online, from the count in memory.
 * Its counts are its own; the share in order stays the Library's. Only Play Online comes last,
 * in the secondary tone: it isn't a fault.
 */
function PlaylistsSection({
  online,
  language,
}: {
  online: boolean;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const p = strings.libraryHealth.playlists;
  const state = usePlaylistHealth();
  const ytMusicOn = useYtMusicEnabled();
  if (state.status !== "ready" || state.health.entries === 0) return null;
  const { health } = state;
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <SettingsSectionHeading>{p.title}</SettingsSectionHeading>
      <Text variant="footnote" tone="secondary" style={{ marginBottom: CELL }}>
        {p.line(health.entries, health.playlists)}
      </Text>
      {PLAYLIST_PROBLEMS.map((problem) => {
        const count = playlistHealthCount(health, problem);
        return (
          <PlaylistProblemRow
            key={problem}
            problem={problem}
            count={count}
            row={playlistHealthRow(problem, count, { online, ytMusicOn })}
            state={state}
            language={language}
          />
        );
      })}
      <Hairline />
    </View>
  );
}

/** The count in memory, once read. */
type PlaylistCount = Extract<PlaylistHealthState, { readonly status: "ready" }>;

/** What a Playlists row's own button does, on the entries the row counts; See opens the list. */
const PLAYLIST_ACTION: {
  readonly [A in PlaylistAction]: ((count: PlaylistCount) => void) | null;
} = {
  searchAgain: ({ health }) => searchEntriesAgain(health.ids.notFound),
  find: ({ health }) => findOtherVersions(health.ids.unavailable),
  download: ({ onlineOnly }) => downloadPlaylists(onlineOnly.map((row) => row.playlistId)),
  see: null,
};

/**
 * A Playlists row: as a Library row, its count (the secondary tone for Only Play Online, the
 * accent at zero), its name over its line, and its button. Tapping the count or the name opens
 * the list.
 */
function PlaylistProblemRow({
  problem,
  count,
  row,
  state,
  language,
}: {
  problem: PlaylistProblem;
  count: number;
  row: PlaylistRow;
  state: PlaylistCount;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const p = strings.libraryHealth.playlists;
  const zero = count === 0;
  const source =
    row.source === "download"
      ? p.sources.download(formatStorageSize(state.health.onlineOnlyBytes, language))
      : p.sources[row.source];
  const figure = formatNumber(language, count);
  const open = () => openHealthList(PLAYLIST_LIST[problem]);
  const action = row.action;
  const act = action === null ? null : PLAYLIST_ACTION[action];
  return (
    <ProblemRowFrame
      label={[p.problems[problem], figure, source].join(", ")}
      disabled={zero}
      onOpen={open}
      figure={
        <Text
          variant="title1"
          tabular
          tone={zero ? "accent" : row.neutral ? "secondary" : "foreground"}
        >
          {figure}
        </Text>
      }
      name={p.problems[problem]}
      line={
        <Text variant="footnote" tone="secondary">
          {source}
        </Text>
      }
      button={
        action === null
          ? null
          : {
              label: p.actions[action],
              disabled: row.disabled,
              onPress: () => (act === null ? open() : act(state)),
            }
      }
    />
  );
}
