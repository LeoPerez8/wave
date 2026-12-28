import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useLayoutEffect, useRef } from "react";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import {
  MOTION_MS,
  cancelAllDownloadsAlert,
  downloadRunLines,
  downloadRunPanelLine,
  downloadsToCancelAll,
} from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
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
  const reduced = useReducedMotion();
  const previous = useRef(fraction);
  const fill = useSharedValue(fraction);
  useLayoutEffect(() => {
    if (reduced) fill.set(fraction);
    else if (previous.current !== fraction)
      fill.set(withTiming(fraction, timingConfig(motionDuration(MOTION_MS.skipIn))));
    previous.current = fraction;
  }, [fill, fraction, reduced]);
  const style = useAnimatedStyle(() => ({
    width: `${Math.round(Math.min(1, fill.get()) * 1000) / 10}%` as const,
  }));
  return (
    <View className="overflow-hidden rounded-full bg-separator" style={{ height: CELL / 2 }}>
      <Animated.View className="rounded-full bg-accent" style={[{ height: CELL / 2 }, style]} />
    </View>
  );
}

/** The line saying YouTube's downloads are paused and when they try again (`useYoutubePauseNotice`). */
function PauseNotice({ notice }: { notice: string | null }) {
  return notice === null ? null : (
    <Text accessibilityLiveRegion="polite" variant="footnote" tabular>
      {notice}
    </Text>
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
        motion="none"
        label={ownerPaused ? strings.downloads.run.resume : strings.downloads.run.pause}
        onPress={ownerPaused ? resumeDownloads : pauseDownloads}
      />
      <TextButton
        motion="none"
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
        <PauseNotice notice={pauseNotice} />
        <RunControls ownerPaused={ownerPaused} />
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
        <Text variant="body" weight={600} tabular>
          {count}
        </Text>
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
      <PauseNotice notice={pauseNotice} />
      <RunControls ownerPaused={ownerPaused} />
    </View>
  );
}
