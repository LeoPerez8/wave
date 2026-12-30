import { MotionBar } from "@/motion/MotionBar";
import {
  cancelAllDownloadsAlert,
  downloadRunLines,
  downloadRunPanelLine,
  downloadsToCancelAll,
} from "@wave/core";
import { View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { rowTransition } from "@/motion/rowTransition";
import { confirmAction } from "@/overlay/alert";
import type { DownloadRunState } from "@/ytmusic/downloadRun";
import {
  cancelAllDownloads,
  downloadJournal,
  pauseDownloads,
  resumeDownloads,
} from "@/ytmusic/YtDownloads";

/** Only completed jobs change the fraction. Byte ticks leave the current timing alone. */
export function RunBar({ fraction }: { fraction: number }) {
  return <MotionBar fraction={fraction} height={CELL / 2} rounded />;
}

/**
 * The line saying YouTube's downloads are paused and when they try again (`useYoutubePauseNotice`),
 * over the controls: it fades in and out as they step aside.
 */
function PausedControls({ notice, ownerPaused }: { notice: string | null; ownerPaused: boolean }) {
  const reduced = useReducedMotion();
  return (
    <>
      <LayoutAnimationConfig skipEntering>
        {notice !== null && (
          <Animated.View
            entering={reduced ? undefined : enterContent}
            exiting={reduced ? undefined : leaveContent}
          >
            <Text accessibilityLiveRegion="polite" variant="footnote" tabular>
              {notice}
            </Text>
          </Animated.View>
        )}
      </LayoutAnimationConfig>
      <Animated.View layout={reduced ? undefined : rowTransition}>
        <RunControls ownerPaused={ownerPaused} />
      </Animated.View>
    </>
  );
}

/**
 * Cancel All: asks "Cancel 12 downloads?" for the songs waiting or downloading now (Core's
 * `downloadsToCancelAll`), then cancels those.
 */
const cancelAll = async (): Promise<void> => {
  const ids = downloadsToCancelAll(downloadJournal());
  if (ids.length === 0) return;
  if (await confirmAction(cancelAllDownloadsAlert(ids.length, currentLocalisation().language)))
    cancelAllDownloads(ids);
};

/** Pause or Resume, and Cancel All, as the download notification offers them. */
function RunControls({ ownerPaused }: { ownerPaused: boolean }) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center" style={{ gap: CELL * 3 }}>
      <TextButton
        label={ownerPaused ? strings.downloads.run.resume : strings.downloads.run.pause}
        onPress={ownerPaused ? resumeDownloads : pauseDownloads}
      />
      <TextButton
        tone="destructive"
        label={strings.downloads.run.cancelAll}
        onPress={() => void cancelAll()}
      />
    </View>
  );
}

/**
 * Settings › Downloads' run panel, atop the Downloading section: a bar, "1,234 of 2,500", how
 * many failed and are left, and "About 2 h left" once there's a pace (Core's
 * `downloadRunPanelLine`). While downloads are paused there's no time left: [pauseNotice] says
 * when YouTube's try again, else "Paused" while nothing downloads or saves. [summary] is the
 * section's "2 downloading · 5 waiting". Without a run, the summary and notice alone. Pause or
 * Resume and Cancel All end it; paused by the owner, it says "Paused" with no time left (`held`).
 */
export function DownloadRunPanel({
  run: { progress, timeLeft, paused, ownerPaused, held, waitingForWifi },
  summary,
  pauseNotice,
}: {
  run: DownloadRunState;
  summary: string | null;
  pauseNotice: string | null;
}) {
  const { language, strings } = useLocalisation();
  const overall = progress.overall;
  const lines = { gap: CELL, paddingBottom: CELL * 2 };
  if (overall === null) {
    return (
      <View style={lines}>
        {summary !== null && (
          <Text variant="footnote" tone="secondary">
            {summary}
          </Text>
        )}
        <PausedControls notice={pauseNotice} ownerPaused={ownerPaused} />
      </View>
    );
  }
  const { count, fraction } = downloadRunLines(overall, language);
  const line = downloadRunPanelLine(
    overall,
    { timeLeft, paused, throttled: pauseNotice !== null, held, waitingForWifi },
    language,
  );
  return (
    <View style={lines}>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={strings.settings.downloadedLine(count, line)}
        accessibilityValue={{ min: 0, max: overall.total, now: overall.total - overall.left }}
        style={{ gap: CELL }}
      >
        <MotionSwap swapKey={count}>
          <Text variant="body" weight={600} tabular>
            {count}
          </Text>
        </MotionSwap>
        <RunBar fraction={fraction} />
        <Text variant="footnote" tone="secondary" tabular>
          {line}
        </Text>
      </View>
      {summary !== null && (
        <Text variant="footnote" tone="secondary" tabular>
          {summary}
        </Text>
      )}
      <PausedControls notice={pauseNotice} ownerPaused={ownerPaused} />
    </View>
  );
}
