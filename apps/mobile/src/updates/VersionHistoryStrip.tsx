import { RADIUS, versionHistoryStrip } from "@wave/core";
import { ActivityIndicator, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { tapInstallNow, useUpdateButtonLook } from "./appUpdates";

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
      {strip.install === "none" && <ActivityIndicator size="small" color={accent} />}
      <Text variant="subheadline" weight={500} style={{ flex: 1 }}>
        {strip.text}
      </Text>
      {strip.install !== "none" && (
        <TextButton
          label={strings.appUpdates.installNow}
          disabled={strip.install === "disabled"}
          onPress={tapInstallNow}
        />
      )}
    </View>
  );
}
