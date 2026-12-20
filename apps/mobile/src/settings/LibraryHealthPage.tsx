import {
  HEALTH_PROBLEMS,
  formatNumber,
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
import { ensureEntrySwaps, useEntrySwaps } from "@/library/entrySwaps";
import { cancelFixSongs, useFixSongsRun } from "@/library/findLyricsAndGenre";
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
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import {
  setLyricsAndGenreLookupsEnabled,
  useLyricsAndGenreLookupsEnabled,
} from "@/settings/lyricsAndGenre";

import { SECTION_GAP, SettingsEditorScreen, SettingsPageRow } from "./SettingsPage";

/** The count column: wide enough for "1.903" in Title 1, so the names line up. */
const COUNT_WIDTH = CELL * 9;
/** A count's row: the Title 1 count beside a name over its source line. */
const ROW_HEIGHT = CELL * 9;
/** The bar under the header line. */
const BAR = 4;

/** Opens a problem's list (or the songs left as they are, or the entries swapped on their own). */
const openHealthList = (list: HealthProblem | "left" | "swapped"): void =>
  router.push(`/settings/library-health/${list}`);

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
  const videoSwap = swap === null ? null : { done: swap.done, total: swap.ids.length };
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
 * problem with its count, where the fix comes from and its button, then the songs left as they
 * are and the playlist entries swapped for the original on their own. The bottom button runs Fix
 * Songs on every online problem at once, and cancels it; while Music Videos swaps, it cancels that.
 */
export function LibraryHealthPage() {
  const { strings, language } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    ensureLibraryHealth();
    ensureEntrySwaps();
  }, []);
  useScreenContent(true);
  const swaps = useEntrySwaps();
  const swapping = useVideoSwapRun() !== null;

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
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: SECTION_GAP }}
      >
        <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
          {count.status === "counting" && count.total !== null
            ? h.headerCounting(count.total)
            : line}
        </Text>
        <ShareBar percent={healthBarPercent(health, run)} />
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
                  health === null || context === null
                    ? null
                    : healthRow(problem, healthCount(health, problem), context)
                }
                language={language}
              />
            ))}
            <Hairline />
          </View>
        )}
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
      {!swapping && (run !== null || (health !== null && lookupsOn && toFix.length > 0)) && (
        <BottomAction bottom={insets.bottom}>
          {run === null && (
            <Text variant="footnote" tone="secondary" className="mb-2">
              {h.fixAllNote}
            </Text>
          )}
          <TextButton
            variant="pill"
            className="items-center"
            label={run !== null ? h.cancel : h.fixAll(toFix.length)}
            disabled={run === null && !online}
            onPress={() =>
              run !== null
                ? cancelFixSongs()
                : health !== null && context !== null && fixFromHealth(healthToFix(health, context))
            }
          />
        </BottomAction>
      )}
    </SettingsEditorScreen>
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
              // A stopped run says so in the same neutral grey: ember stays for favorite and playing.
              <Text variant="footnote" tone="secondary">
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
