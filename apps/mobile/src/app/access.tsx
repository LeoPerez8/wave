import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconFolderOpen from "@tabler/icons-react-native/IconFolderOpen";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { MotionSlot } from "@/motion/MotionSlot";
import { useAllFilesAccess } from "@/library/hooks";
import { useThemeColor } from "@/theme/useThemeColor";

/** The page's decorative folder: art, not a control, so it keeps its own size (DESIGN.md › Icons). */
const ACCESS_GLYPH = { size: CELL * 5, stroke: 1.25 } as const;

/**
 * Shown instead of the tabs until Wave holds all-files access. The root layout
 * swaps to the tabs as soon as access is granted and the app is active again.
 */
export default function AccessScreen() {
  const { strings } = useLocalisation();
  useScreenContent(true);
  const insets = useSafeAreaInsets();
  const tertiary = useThemeColor("tertiary");
  const { denied, failed, request } = useAllFilesAccess();
  const asked = denied ? "denied" : "first";

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{
        flexGrow: 1,
        paddingHorizontal: grid.margin,
        paddingTop: insets.top + CELL * 12,
        paddingBottom: insets.bottom + CELL * 4,
        gap: CELL * 2,
      }}
    >
      <IconFolderOpen size={ACCESS_GLYPH.size} color={tertiary} strokeWidth={ACCESS_GLYPH.stroke} />
      <MotionSlot swapKey={asked}>
        <Text accessibilityRole="header" variant="largeTitle">
          {denied
            ? strings.settings.waveCantSeeYourMusicYet
            : strings.settings.allowAccessToYourMusic}
        </Text>
      </MotionSlot>
      <View accessibilityLiveRegion="polite">
        <MotionSlot swapKey={asked}>
          <Text variant="body" tone="secondary">
            {denied
              ? strings.settings.allFilesAccessIsStillOffTurn
              : strings.settings.wavePlaysTheAudioFilesOnThis}
          </Text>
        </MotionSlot>
      </View>
      <View>
        <View accessibilityLiveRegion="polite">
          <MotionSlot>
            {failed && (
              <Text variant="body" tone="secondary" style={{ paddingBottom: CELL * 2 }}>
                {strings.settings.couldntOpenAndroidSettingsTryAgainOr}
              </Text>
            )}
          </MotionSlot>
        </View>
        <View className="items-start">
          {/* Not disabled while Android opens settings: that lasts a frame, and taps then ask nothing. */}
          <TextButton
            label={denied || failed ? strings.settings.tryAgainText : strings.settings.openSettings}
            onPress={() => void request()}
          />
        </View>
      </View>
    </ScrollView>
  );
}
