import { Crossfade } from "@/motion/Crossfade";
import { importProgressLine } from "@wave/core";

import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";

import { useImportProgress } from "./importProgress";

/**
 * An importing playlist's line under its length on its page (Core's
 * `importProgressLine`): "Waiting · 1,234 songs", "Reading 2,300 of
 * 10,000", "Matching with Library…", "Adding 340 of 10,000". Nothing once
 * it's done, or when its read failed (`YtLibraryReadLine` says so).
 */
export function ImportProgressLine({ playlistId }: { playlistId: number }) {
  const progress = useImportProgress(playlistId);
  const { language } = useLocalisation();
  if (progress === null) return null;
  return (
    <Crossfade swapKey={progress.phase}>
      <Text variant="footnote" tone="accent" tabular accessibilityLiveRegion="polite">
        {importProgressLine(progress, language)}
      </Text>
    </Crossfade>
  );
}
