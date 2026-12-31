import { RADIUS, versionHistoryStrip } from "@wave/core";
import { ActivityIndicator, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Appear } from "@/motion/Appear";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionSwap } from "@/motion/MotionSwap";
import { useThemeColor } from "@/theme/useThemeColor";

import { tapInstallNow, useUpdateButtonLook } from "./appUpdates";

/** React Native's small spinner. */
const SPINNER = 20;

/**
 * The strip over Version History's releases (#1799): a check or a download as it runs, then
 * Install Now while an update is ready. Nothing shows while there's nothing to say (Core's
 * `versionHistoryStrip`).
 */
export function VersionHistoryStrip() {
  const { language, strings } = useLocalisation();
  const look = useUpdateButtonLook();
  const accent = useThemeColor("accent");
  const strip = versionHistoryStrip({ look, language });
  if (strip === null) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      className="flex-row items-center bg-surface"
      style={{
        borderRadius: RADIUS.choice,
        gap: CELL * 1.5,
        paddingHorizontal: CELL * 2,
        paddingVertical: CELL * 1.5,
      }}
    >
      <MotionPresence shown={strip.install === "none"} space={SPINNER} gap={CELL * 1.5}>
        <ActivityIndicator size="small" color={accent} />
      </MotionPresence>
      <View style={{ flex: 1 }}>
        {/* A download's percent counts on, which fades once and then changes plainly. */}
        <MotionSwap swapKey={strip.text} wraps>
          <Text variant="subheadline" weight={500}>
            {strip.text}
          </Text>
        </MotionSwap>
      </View>
      <Appear>
        {strip.install !== "none" && (
          <TextButton
            label={strings.appUpdates.installNow}
            disabled={strip.install === "disabled"}
            onPress={tapInstallNow}
          />
        )}
      </Appear>
    </View>
  );
}
