import { cancelGroupDownloadsAlert } from "@wave/core";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { Crossfade } from "@/motion/Crossfade";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionSlot } from "@/motion/MotionSlot";
import { tileTransition } from "@/motion/rowTransition";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { confirmAction } from "@/overlay/alert";
import type { MenuChoice } from "@/overlay/MenuChoices";
import {
  cancelAllDownloads,
  downloadGroupControlsNow,
  pauseDownloadGroup,
  resumeDownloadGroup,
  useOwnerPause,
} from "./YtDownloads";

/**
 * A group's Cancel: asks "Cancel 12 downloads?" for its songs waiting or downloading now (Core's
 * `downloadGroupControls`), then cancels those. Downloaded songs stay.
 */
const cancelDownloadGroup = async (key: string): Promise<void> => {
  const ids = downloadGroupControlsNow(key)?.toCancel ?? [];
  if (ids.length === 0) return;
  if (await confirmAction(cancelGroupDownloadsAlert(ids.length, currentLocalisation().language)))
    cancelAllDownloads(ids);
};

/** The group [key]'s Pause or Resume (while [paused]). */
export const toggleDownloadGroup = (key: string, paused: boolean): void =>
  paused ? resumeDownloadGroup(key) : pauseDownloadGroup(key);

/**
 * Pause or Resume, and Cancel, on one playlist's, album's or other group's downloads (#1475):
 * under its page's progress line and on its header in Settings › Downloads. [group] is Core's
 * `downloadGroupKey`. While the global Pause holds every download it offers Cancel alone: the
 * global Resume is what restarts them.
 */
export function DownloadGroupControls({
  group,
  compact = false,
}: {
  group: string;
  compact?: boolean;
}) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const pause = useOwnerPause();
  const paused = pause.groups.includes(group);
  const { pauseDownloads, resumeDownloads } = strings.itemActions.labels;
  const labelVariant = { variant: compact ? "subheadline" : "body" } as const;
  return (
    <View className="flex-row flex-wrap items-center" style={{ columnGap: CELL * 3 }}>
      <MotionPresence shown={!pause.all} owner={group}>
        <Crossfade swapKey={paused ? "resume" : "pause"}>
          <TextButton
            labelVariant={labelVariant}
            label={paused ? resumeDownloads : pauseDownloads}
            onPress={() => toggleDownloadGroup(group, paused)}
          />
        </Crossfade>
      </MotionPresence>
      <Animated.View layout={reduced ? undefined : tileTransition}>
        <TextButton
          tone="destructive"
          labelVariant={labelVariant}
          label={strings.downloads.run.cancelGroup}
          onPress={() => void cancelDownloadGroup(group)}
        />
      </Animated.View>
    </View>
  );
}

/**
 * A page's download progress line ("Downloading · 3 of 10", "Paused · 3 of 10") with its group's
 * Pause or Resume and Cancel under it while it shows.
 */
export function DownloadProgressLine({
  download: { progress, group },
}: {
  download: { readonly progress: string | null; readonly group: string | null };
}) {
  return (
    <MotionSlot active={progress !== null}>
      {progress === null ? null : (
        <View>
          <Text variant="footnote" tone="accent" tabular>
            {progress}
          </Text>
          {group !== null && <DownloadGroupControls group={group} />}
        </View>
      )}
    </MotionSlot>
  );
}

/**
 * Where a group's downloads stand for its menu's Pause or Resume (#1475): running or paused while
 * its songs are on their way ([active]: its progress line shows); null otherwise, or while the
 * global Pause holds everything.
 */
export const useDownloadGroupState = (
  group: string | null,
  active: boolean,
): "running" | "paused" | null => {
  const pause = useOwnerPause();
  if (group === null || !active || pause.all) return null;
  return pause.groups.includes(group) ? "paused" : "running";
};

/**
 * A playlist's or Favorites' menu entry for its group's downloads (#1475): Pause Downloads, or Resume
 * Downloads while it's paused (`useDownloadGroupState`). It closes the menu ([close]) first.
 */
export const useDownloadGroupMenuEntries = (
  group: string | null,
  active: boolean,
  close: () => void,
): MenuChoice[] => {
  const { strings } = useLocalisation();
  const state = useDownloadGroupState(group, active);
  if (group === null || state === null) return [];
  const paused = state === "paused";
  const action = paused ? "resumeDownloads" : "pauseDownloads";
  return [
    {
      action,
      label: strings.itemActions.labels[action],
      onPress: () => {
        close();
        toggleDownloadGroup(group, paused);
      },
    },
  ];
};
