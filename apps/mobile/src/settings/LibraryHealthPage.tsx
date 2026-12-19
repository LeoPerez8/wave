import {
  HEALTH_PROBLEMS,
  ONLINE_PROBLEMS,
  PLAYLIST_PROBLEMS,
  formatStorageSize,
  playlistHealthCount,
  playlistHealthRow,
  type PlaylistAction,
  type PlaylistHealth,
  type PlaylistProblem,
  type PlaylistRow,
  formatNumber,
  healthAllInOrder,
  healthCount,
  healthFixIds,
  healthLeftCount,
  healthRow,
  libraryLookupProgress,
  type HealthProblem,
  type HealthRow,
  type HealthSource,
  type LibraryHealth,
} from "@wave/core";
import { useEffect, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SkeletonLine } from "@/catalog/SkeletonLine";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { router } from "@/lib/timingRouter";
import { useScreenContent } from "@/lib/screenTiming";
import { cancelFixSongs, useFixSongsRun } from "@/library/findLyricsAndGenre";
import {
  cancelVideoSwap,
  downloadEntries,
  ensureLibraryHealth,
  findOtherVersions,
  fixFromHealth,
  healthRun,
  searchEntriesAgain,
  useEntrySwaps,
  useHealthCount,
  useHealthOnline,
  useHealthView,
  usePlaylistHealth,
  useVideoSwapRun,
} from "@/library/libraryHealth";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import {
  setLyricsAndGenreLookupsEnabled,
  useLyricsAndGenreLookupsEnabled,
} from "@/settings/lyricsAndGenre";
import { useYtMusicEnabled } from "@/settings/ytMusic";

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

/** The service a problem's lookup asks: what a stopped row names. */
const SERVICE: { readonly [P in HealthProblem]: string } = {
  cover: "Deezer",
  genre: "Deezer",
  lyrics: "LRCLIB",
  place: "Deezer",
  duplicates: "",
  videos: "",
};

/** A Playlists row's list, by its route. */
const PLAYLIST_LIST: { readonly [P in PlaylistProblem]: string } = {
  videos: "",
  notFound: "not-found",
  unavailable: "unavailable",
  repeated: "repeated",
  onlineOnly: "online-only",
};

/** Opens a problem's list (or the songs left as they are, or those swapped on their own). */
export const openHealthList = (list: HealthProblem | "left" | "swapped" | string): void =>
  router.push(`/settings/library-health/${list}`);

/**
 * Settings › Library › Library Health: the share of the Library in order, then one row per
 * problem with its count, where the fix comes from and its button, then the songs left as they
 * are. The bottom button runs Fix Songs on every online problem at once, and cancels it.
 */
export function LibraryHealthPage() {
  const { strings, language } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const view = useHealthView();
  const online = useHealthOnline();
  const lookupsOn = useLyricsAndGenreLookupsEnabled();
  const run = useFixSongsRun();
  const swapRun = useVideoSwapRun();
  const swapping = swapRun.status === "running";
  const swaps = useEntrySwaps();
  const insets = useSafeAreaInsets();
  useEffect(() => void ensureLibraryHealth(), []);
  useScreenContent(true);

  const health = count.status === "ready" ? count.health : null;
  const running = run.status === "running" && view.runProblems.length > 0;
  const allInOrder = health !== null && healthAllInOrder(health);
  const context = {
    online,
    lookupsOn,
    run: healthRun(view, health, running),
    lookedUp: view.lookedUp,
    stopped: view.stopped,
    swapping,
  };
  const toFix = health === null ? [] : healthFixIds(health, pending(health, view.lookedUp));
  const left = health === null ? 0 : healthLeftCount(health);

  const line =
    health === null
      ? h.headerCounting(count.status === "counting" ? count.total : null)
      : running
        ? libraryLookupProgress(run.done, run.total, strings).line
        : !online && lookupsOn && !allInOrder
          ? h.offline
          : h.header(health.total, health.percent);

  return (
    <SettingsEditorScreen title={h.title}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: SECTION_GAP }}
      >
        <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
          {line}
        </Text>
        <ShareBar percent={health?.percent ?? 0} />
        {health !== null && !lookupsOn && !allInOrder && (
          <View className="flex-row items-center" style={{ gap: CELL * 2, marginBottom: CELL }}>
            <Text variant="footnote" tone="secondary" className="flex-1">
              {h.lookupsOff}
            </Text>
            <TextButton label={h.turnOn} onPress={() => setLyricsAndGenreLookupsEnabled(true)} />
          </View>
        )}
        {allInOrder ? (
          <Text variant="body" className="py-3">
            {h.allInOrderLine}
          </Text>
        ) : (
          <View>
            {HEALTH_PROBLEMS.map((problem) => (
              <ProblemRow
                key={problem}
                problem={problem}
                count={health === null ? null : healthCount(health, problem)}
                row={
                  health === null ? null : healthRow(problem, healthCount(health, problem), context)
                }
                progress={
                  problem === "videos" && swapRun.status === "running"
                    ? h.videos.progress(swapRun.done, swapRun.ids.length)
                    : null
                }
                language={language}
              />
            ))}
            <Hairline />
          </View>
        )}
        <PlaylistsSection online={online} language={language} />
        {(left > 0 || swaps.length > 0) && (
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
          </View>
        )}
      </ScrollView>
      {swapping && (
        <BottomAction bottom={insets.bottom}>
          <TextButton
            variant="pill"
            className="items-center"
            label={h.cancel}
            onPress={cancelVideoSwap}
          />
        </BottomAction>
      )}
      {!swapping && (running || (health !== null && lookupsOn && toFix.length > 0)) && (
        <BottomAction bottom={insets.bottom}>
          {!running && (
            <Text variant="footnote" tone="secondary" className="mb-2">
              {h.fixAllNote}
            </Text>
          )}
          <TextButton
            variant="pill"
            className="items-center"
            label={running ? h.cancel : h.fixAll(toFix.length)}
            disabled={!running && !online}
            onPress={() => (running ? cancelFixSongs() : fixFromHealth(ONLINE_PROBLEMS))}
          />
        </BottomAction>
      )}
    </SettingsEditorScreen>
  );
}

/** The online problems a finished run hasn't looked up yet: what Fix all would send. */
const pending = (health: LibraryHealth, lookedUp: readonly HealthProblem[]): HealthProblem[] =>
  ONLINE_PROBLEMS.filter(
    (problem) => !lookedUp.includes(problem) && healthCount(health, problem) > 0,
  );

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

/** The bottom action, fixed under the list on the page's ground. */
function BottomAction({ bottom, children }: { bottom: number; children: ReactNode }) {
  return (
    <View
      className="bg-background"
      style={{ paddingHorizontal: grid.margin, paddingTop: CELL, paddingBottom: bottom + CELL * 2 }}
    >
      {children}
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
  progress,
  language,
}: {
  problem: HealthProblem;
  count: number | null;
  row: HealthRow | null;
  /** Swap for the Original's progress, in place of the row's line. */
  progress: string | null;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const zero = count === 0;
  const source = row === null ? null : (progress ?? sourceLine(row.source, problem, h));
  const figure = count === null ? null : formatNumber(language, count);
  const action = row?.action ?? null;
  return (
    <View>
      <Hairline />
      <View className="flex-row items-center" style={{ minHeight: ROW_HEIGHT, gap: CELL }}>
        <Press
          className="flex-1 flex-row items-center"
          style={{ gap: CELL * 2, paddingVertical: CELL }}
          accessibilityRole="button"
          accessibilityLabel={[h.problems[problem], figure, source].filter(Boolean).join(", ")}
          disabled={count === null || zero}
          onPress={() => openHealthList(problem)}
          haptic="selection"
        >
          <View style={{ minWidth: COUNT_WIDTH, alignItems: "flex-end" }}>
            {figure === null ? (
              <View style={{ width: CELL * 6 }}>
                <SkeletonLine lineHeight={34} width="100%" />
              </View>
            ) : (
              <Text variant="title1" tabular tone={zero ? "accent" : "foreground"}>
                {figure}
              </Text>
            )}
          </View>
          <View className="flex-1">
            <Text variant="body" weight={500}>
              {h.problems[problem]}
            </Text>
            {source === null ? (
              <SkeletonLine lineHeight={18} width="55%" />
            ) : (
              <Text variant="footnote" tone={row?.source === "stopped" ? "highlight" : "secondary"}>
                {source}
              </Text>
            )}
          </View>
        </Press>
        {action !== null && (
          <TextButton
            label={h.actions[action]}
            disabled={row?.disabled === true}
            onPress={() => (action === "see" ? openHealthList(problem) : fixFromHealth([problem]))}
          />
        )}
      </View>
    </View>
  );
}

const sourceLine = (
  source: HealthSource,
  problem: HealthProblem,
  h: ReturnType<typeof useLocalisation>["strings"]["libraryHealth"],
): string =>
  source === "stopped"
    ? h.sources.stopped(SERVICE[problem])
    : source === "none" && problem === "videos"
      ? h.sources.noneVideos
      : h.sources[source];

/**
 * The Playlists section, under the Library's rows: what the playlists hold that doesn't play,
 * plays twice or plays only online. Its counts are its own; the share in order stays the
 * Library's. Only Play Online comes last, in a neutral tone: it isn't a fault.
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
        const row = playlistHealthRow(problem, count, { online, ytMusicOn });
        return (
          <PlaylistProblemRow
            key={problem}
            problem={problem}
            count={count}
            row={row}
            health={health}
            language={language}
          />
        );
      })}
      <Hairline />
    </View>
  );
}

/** The entries a Playlists row's button acts on. */
const rowIds = (health: PlaylistHealth, problem: PlaylistProblem): readonly number[] =>
  problem === "repeated" ? health.repeated.flatMap((g) => g.ids) : health.ids[problem];

const PLAYLIST_ACTION: {
  readonly [A in PlaylistAction]: ((ids: readonly number[]) => void) | null;
} = {
  searchAgain: searchEntriesAgain,
  find: findOtherVersions,
  download: downloadEntries,
  see: null,
};

/**
 * A Playlists row: as a Library row, its count (neutral for Only Play Online), its name over
 * its line, and its button. Music Videos has no list: its entries swap on their own.
 */
function PlaylistProblemRow({
  problem,
  count,
  row,
  health,
  language,
}: {
  problem: PlaylistProblem;
  count: number;
  row: PlaylistRow;
  health: PlaylistHealth;
  language: Parameters<typeof formatNumber>[0];
}) {
  const { strings } = useLocalisation();
  const p = strings.libraryHealth.playlists;
  const zero = count === 0;
  const source =
    row.source === "download"
      ? p.sources.download(formatStorageSize(health.onlineOnlyBytes, language))
      : row.source === "none" && problem === "videos"
        ? p.sources.noneVideos
        : p.sources[row.source];
  const figure = formatNumber(language, count);
  const list = PLAYLIST_LIST[problem];
  const opens = !zero && list !== "";
  const open = () => openHealthList(list);
  const act = row.action === null ? null : PLAYLIST_ACTION[row.action];
  return (
    <View>
      <Hairline />
      <View className="flex-row items-center" style={{ minHeight: ROW_HEIGHT, gap: CELL }}>
        <Press
          className="flex-1 flex-row items-center"
          style={{ gap: CELL * 2, paddingVertical: CELL }}
          accessibilityRole={opens ? "button" : undefined}
          accessibilityLabel={[p.problems[problem], figure, source].join(", ")}
          disabled={!opens}
          onPress={open}
          haptic="selection"
        >
          <View style={{ minWidth: COUNT_WIDTH, alignItems: "flex-end" }}>
            <Text
              variant="title1"
              tabular
              tone={row.neutral ? "secondary" : zero ? "accent" : "foreground"}
            >
              {figure}
            </Text>
          </View>
          <View className="flex-1">
            <Text variant="body" weight={500}>
              {p.problems[problem]}
            </Text>
            <Text variant="footnote" tone="secondary">
              {source}
            </Text>
          </View>
        </Press>
        {row.action !== null && (
          <TextButton
            label={p.actions[row.action]}
            disabled={row.disabled}
            onPress={() => (act === null ? open() : act(rowIds(health, problem)))}
          />
        )}
      </View>
    </View>
  );
}
