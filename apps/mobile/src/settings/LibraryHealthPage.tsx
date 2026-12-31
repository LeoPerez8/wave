import { useIsFocused } from "expo-router";
import { DisclosureChevron } from "@/components/DisclosureChevron";
import { Appear } from "@/motion/Appear";
import { MotionBar } from "@/motion/MotionBar";
import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { pushPage } from "@/motion/pushPage";
import { leavesFrom } from "@/motion/flightPlace";
import { useRowPage } from "@/motion/rowPage";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import { useThemeColor } from "@/theme/useThemeColor";
import {
  HEALTH_PROBLEMS,
  ICON,
  PLAYLIST_PROBLEMS,
  formatNumber,
  formatStorageSize,
  healthAllInOrder,
  healthBarPercent,
  healthContext,
  healthCount,
  healthFixIds,
  healthHeader,
  healthHeaderKind,
  healthLeftCount,
  healthRepairLabel,
  healthRow,
  healthSourceLine,
  healthToFix,
  type HealthContext,
  type HealthProblem,
  type HealthRepairs,
  type HealthRow,
  type HealthRunProgress,
  type LibraryHealth,
  type PlaylistAction,
  type PlaylistProblem,
  type PlaylistRow,
  type RepairLabel as Label,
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
import { BODY_SIZE } from "@/components/textVariants";
import { useScreenContent } from "@/lib/screenTiming";
import { ensureAutoFixWeek, useAutoFixWeek } from "@/library/autoFix";
import { ensureEntrySwaps, useEntrySwaps } from "@/library/entrySwaps";
import { ensureUpdatedGenres, useUpdatedGenres } from "@/library/genreUpdates";
import { cancelFixSongs, useHealthFixedCount, useFixSongsRun } from "@/library/findLyricsAndGenre";
import {
  cancelVideoSwap,
  ensureLibraryHealth,
  fixFromHealth,
  forgetDoneRepairs,
  healthRunning,
  useHealthCount,
  useHealthOnline,
  useHealthRepairs,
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
import { RepairLabel } from "./RepairLabel";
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

type HealthList =
  HealthProblem | "left" | "swapped" | "genres-updated" | (typeof PLAYLIST_LIST)[PlaylistProblem];

const healthListPath = (list: HealthList): string => `/settings/library-health/${list}`;

/**
 * Opens a problem's list (or the songs left as they are, a Playlists row's list, the entries
 * swapped or the genres replaced on their own).
 */
const openHealthList = (list: HealthList): void => pushPage(healthListPath(list));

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
    return forgetDoneRepairs;
  }, []);
  useScreenContent(true);
  const swaps = useEntrySwaps();
  const genres = useUpdatedGenres();
  const swapping = useVideoSwapRun() !== null;
  const playlistState = usePlaylistHealth();
  const playlists =
    playlistState.status === "ready" && playlistState.health.entries > 0 ? playlistState : null;
  const [showZero, setShowZero] = useState(false);

  const health = count.status === "ready" ? count.health : null;
  const { context, run, online, lookupsOn } = useHealthContext(health);
  const allInOrder = health !== null && healthAllInOrder(health);
  const toFix =
    health === null || context === null ? [] : healthFixIds(health, healthToFix(health, context));
  const left = health === null ? 0 : healthLeftCount(health);
  const headerKind = healthHeaderKind(health, { run, online, lookupsOn });
  // What was left, swapped or replaced on its own, each opening its list.
  const settled = [
    { list: "left", title: h.left, count: left, summary: h.leftCount(left) },
    {
      list: "swapped",
      title: h.swapped.title,
      count: swaps.length,
      summary: h.swapped.count(swaps.length),
    },
    {
      list: "genres-updated",
      title: h.genreUpdates.title,
      count: genres.length,
      summary: h.swapped.count(genres.length),
    },
  ] as const;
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
        <View accessibilityLiveRegion="polite">
          <MotionSlot active={focused} swapKey={headerKind}>
            <Text variant="body" tone="secondary">
              {count.status === "counting" && count.total !== null
                ? h.headerCounting(count.total)
                : line}
            </Text>
          </MotionSlot>
        </View>
        <MotionSlot active={focused}>
          {fixed > 0 && (
            <Text variant="footnote" tone="secondary">
              {h.fixedHere(fixed)}
            </Text>
          )}
        </MotionSlot>
        <MotionSlot active={focused}>
          {alone > 0 && (
            <Text variant="footnote" tone="secondary">
              {h.fixedAlone(alone)}
            </Text>
          )}
        </MotionSlot>
        <ShareBar percent={healthBarPercent(health, run)} />
        <MotionSlot active={focused} swapKey={allInOrder ? "clear" : "lookups"}>
          {!lookupsOn && toFix.length > 0 ? (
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
          kind="manual"
          problems={HEALTH_PROBLEMS.filter(
            (problem) => problem === "duplicates" || problem === "videos",
          )}
          health={health}
          context={context}
          language={language}
        />
        <HealthProblemSection
          kind="automatic"
          problems={HEALTH_PROBLEMS.filter(
            (problem) => problem !== "duplicates" && problem !== "videos",
          )}
          health={health}
          context={context}
          language={language}
        />
        <MotionSlot active={focused}>
          {!swapping && run === null && health !== null && lookupsOn && toFix.length > 0 && (
            <View style={{ paddingVertical: CELL }}>
              <TextButton
                variant="primary"
                className="items-center"
                label={h.fixAll(toFix.length)}
                disabled={!online}
                onPress={() => context !== null && fixFromHealth(healthToFix(health, context))}
              />
            </View>
          )}
        </MotionSlot>
        <MotionSlot active={focused}>
          {playlists !== null && (
            <PlaylistsSection state={playlists} online={online} language={language} />
          )}
        </MotionSlot>
        <MotionSlot active={focused}>
          {health !== null && (
            <ZeroCategories
              health={health}
              playlists={playlists}
              expanded={showZero}
              onToggle={() => setShowZero((shown) => !shown)}
            />
          )}
        </MotionSlot>
        <MotionSlot active={focused}>
          {settled.some((row) => row.count > 0) && (
            <View style={{ marginTop: SECTION_GAP }}>
              {settled.map((row) => (
                <MotionSlot key={row.list} active={focused}>
                  {row.count > 0 && (
                    <>
                      <Hairline />
                      <SettingsPageRow
                        title={row.title}
                        summary={row.summary}
                        opens={healthListPath(row.list)}
                        onPress={() => openHealthList(row.list)}
                      />
                    </>
                  )}
                </MotionSlot>
              ))}
            </View>
          )}
        </MotionSlot>
      </ScrollView>
      <BottomAction swapKey={swapping ? "video" : "songs"}>
        {(swapping || run !== null) && (
          <TextButton
            variant="pill"
            className="items-center"
            label={h.cancel}
            onPress={swapping ? cancelVideoSwap : cancelFixSongs}
          />
        )}
      </BottomAction>
    </SettingsEditorScreen>
  );
}

/** A problem with none left stays while its label says it was all done, until the page is left. */
const allRepaired = (repairs: HealthRepairs, problem: HealthProblem): boolean =>
  repairs[problem]?.left === 0;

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
  const repairs = useHealthRepairs();
  const listed = (problem: HealthProblem) =>
    health === null || healthCount(health, problem) > 0 || allRepaired(repairs, problem);
  const visible = problems.some(listed);
  return (
    <MotionSlot active={focused}>
      {visible && (
        <View style={{ paddingTop: CELL }}>
          <SettingsSectionHeading>{h.sections[kind]}</SettingsSectionHeading>
          {problems.map((problem) => (
            <MotionSlot
              active={focused}
              key={problem}
              swapKey={health === null ? "counting" : "ready"}
            >
              {listed(problem) && (
                <ProblemRow
                  problem={problem}
                  count={health === null ? null : healthCount(health, problem)}
                  row={
                    health === null || context === null
                      ? null
                      : healthRow(problem, healthCount(health, problem), context)
                  }
                  repair={repairs[problem]}
                  running={context?.run != null}
                  canRetry={context !== null && context.online && context.lookupsOn}
                  language={language}
                />
              )}
            </MotionSlot>
          ))}
          <Hairline />
        </View>
      )}
    </MotionSlot>
  );
}

function ZeroCategories({
  health,
  playlists,
  expanded,
  onToggle,
}: {
  health: LibraryHealth;
  playlists: PlaylistCount | null;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const repairs = useHealthRepairs();
  const [secondary, accent] = useThemeColor(["secondary", "accent"]);
  const clear = [
    ...HEALTH_PROBLEMS.filter(
      (problem) => healthCount(health, problem) === 0 && !allRepaired(repairs, problem),
    ).map((problem) => h.problems[problem]),
    ...(playlists === null
      ? []
      : PLAYLIST_PROBLEMS.filter(
          (problem) => playlistHealthCount(playlists.health, problem) === 0,
        ).map((problem) => h.playlists.problems[problem])),
  ];
  if (clear.length === 0) return null;
  return (
    <>
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? h.collapseClear : h.expandClear}: ${h.clearCategories(clear.length)}`}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        haptic="selection"
        className="flex-row items-center py-3"
        style={{ minHeight: grid.row }}
      >
        <Text variant="body" tone="secondary" className="flex-1">
          {h.clearCategories(clear.length)}
        </Text>
        <DisclosureChevron
          expanded={expanded}
          size={ICON.small.size}
          strokeWidth={ICON.small.stroke}
          color={secondary}
        />
      </Press>
      <MotionRows>
        {expanded &&
          clear.map((name) => (
            <MotionRow key={name}>
              <Hairline />
              <View className="flex-row items-center py-3">
                <Text variant="subheadline" className="flex-1">
                  {name}
                </Text>
                <IconCheck size={ICON.small.size} strokeWidth={ICON.small.stroke} color={accent} />
              </View>
            </MotionRow>
          ))}
      </MotionRows>
    </>
  );
}

/** The share in order, as a teal bar on the fill. */
function ShareBar({ percent }: { percent: number }) {
  return (
    <View
      style={{ marginTop: CELL * 1.5, marginBottom: CELL * 2 }}
      importantForAccessibility="no-hide-descendants"
    >
      <MotionBar fraction={percent / 100} height={BAR} rounded track="bg-fill" />
    </View>
  );
}

/**
 * A problem's row: its count (a skeleton while counting), its name over where the
 * fix comes from, and its button. While Wave repairs it and after, a label with how far it is or
 * how it ended takes that line's place. Tapping the count or the name opens the list.
 */
function ProblemRow({
  problem,
  count,
  row,
  repair,
  running,
  canRetry,
  language,
}: {
  problem: HealthProblem;
  count: number | null;
  row: HealthRow | null;
  repair: HealthRepairs[HealthProblem];
  /** The page's run goes on. */
  running: boolean;
  canRetry: boolean;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const source = row === null ? null : healthSourceLine(row, h);
  const figure = count === null ? null : formatNumber(language, count);
  const action = row?.action ?? null;
  const swap = row?.progress;
  const labelAt = (now: number | null): Label | null =>
    source !== null && swap !== undefined
      ? { kind: "fixing", text: source, fraction: (swap.done - 1) / swap.total }
      : healthRepairLabel(repair, { now, first: row?.source === "fixing", running }, h);
  const label = labelAt(null);
  // A stopped run's line names the service that didn't answer.
  const line = label === null || row?.source === "stopped" ? source : null;
  return (
    <ProblemRowFrame
      label={[h.problems[problem], figure, line, label?.text].filter(Boolean).join(", ")}
      disabled={count === null || count === 0}
      opens={healthListPath(problem)}
      onOpen={() => openHealthList(problem)}
      figure={
        figure === null ? (
          <View style={{ width: CELL * 6 }}>
            <SkeletonLine lineHeight={34} width="100%" />
          </View>
        ) : (
          <MotionSwap swapKey={figure} align="end">
            <Text variant="title1" tabular tone="foreground">
              {figure}
            </Text>
          </MotionSwap>
        )
      }
      name={h.problems[problem]}
      line={
        source === null ? (
          <SkeletonLine lineHeight={18} width="55%" />
        ) : (
          line !== null && (
            <Text variant="footnote" tone="secondary">
              {line}
            </Text>
          )
        )
      }
      repair={
        label !== null && (
          <RepairLabel read={labelAt} onRetry={canRetry ? () => fixFromHealth([problem]) : null} />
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
 * press that opens the list, the label of a repair under it, and the row's own button beside it.
 */
function ProblemRowFrame({
  label,
  disabled,
  opens,
  onOpen,
  figure,
  name,
  line,
  repair,
  button,
}: {
  label: string;
  disabled: boolean;
  /** The list's page, titled with [name], which flies there. */
  opens: string;
  onOpen: () => void;
  figure: ReactNode;
  name: string;
  line: ReactNode;
  repair?: ReactNode;
  button: { label: string; disabled: boolean; onPress: () => void } | null;
}) {
  const frame = useRowFrame();
  const page = useRowPage(opens, { name: { text: name, size: BODY_SIZE } });
  const focused = useIsFocused();
  const labelled = Boolean(repair);
  return (
    <View>
      <Hairline />
      <View className={frame.row} style={{ minHeight: ROW_HEIGHT, gap: CELL }}>
        <View className={frame.row === undefined ? undefined : "flex-1"}>
          <Press
            className="flex-row items-center"
            style={{ gap: CELL * 2, paddingTop: CELL, paddingBottom: labelled ? 0 : CELL }}
            accessibilityRole="button"
            accessibilityLabel={label}
            disabled={disabled}
            onPress={() => {
              page.fly();
              onOpen();
            }}
            haptic="selection"
          >
            <View style={{ minWidth: COUNT_WIDTH, alignItems: "flex-end" }}>{figure}</View>
            <View className="flex-1">
              {leavesFrom(
                page.title,
                page.nameAway,
                <Text variant="body" weight={500}>
                  {name}
                </Text>,
              )}
              <MotionSlot active={focused}>{line}</MotionSlot>
            </View>
          </Press>
          <MotionSlot active={focused}>
            {labelled && <View style={{ paddingLeft: COUNT_WIDTH + CELL * 2 }}>{repair}</View>}
          </MotionSlot>
        </View>
        <Appear>
          {button !== null && (
            <TextButton
              style={frame.button}
              label={button.label}
              disabled={button.disabled}
              onPress={button.onPress}
            />
          )}
        </Appear>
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
  state,
  online,
  language,
}: {
  state: PlaylistCount;
  online: boolean;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const p = strings.libraryHealth.playlists;
  const ytMusicOn = useYtMusicEnabled();
  const { health } = state;
  const focused = useIsFocused();
  if (PLAYLIST_PROBLEMS.every((problem) => playlistHealthCount(health, problem) === 0)) return null;
  return (
    <View style={{ marginTop: CELL * 2 }}>
      <SettingsSectionHeading>{p.title}</SettingsSectionHeading>
      <Text variant="footnote" tone="secondary" style={{ marginBottom: CELL }}>
        {p.line(health.entries, health.playlists)}
      </Text>
      {PLAYLIST_PROBLEMS.map((problem) => {
        const count = playlistHealthCount(health, problem);
        return (
          <MotionSlot key={problem} active={focused}>
            {count > 0 && (
              <PlaylistProblemRow
                problem={problem}
                count={count}
                row={playlistHealthRow(problem, count, { online, ytMusicOn })}
                state={state}
                language={language}
              />
            )}
          </MotionSlot>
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
 * A Playlists row has a count (secondary for Only Play Online), name, detail and action.
 * Tapping the count or the name opens the list.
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
      disabled={false}
      opens={healthListPath(PLAYLIST_LIST[problem])}
      onOpen={open}
      figure={
        <MotionSwap swapKey={figure} align="end">
          <Text variant="title1" tabular tone={row.neutral ? "secondary" : "foreground"}>
            {figure}
          </Text>
        </MotionSwap>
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
