import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { useScreenContent } from "@/lib/screenTiming";
import { holdAppliedGlass } from "@/settings/glass";
import { GlassSettingsSection } from "@/settings/GlassSettingsSection";
import { MotionSettingsSection } from "@/settings/MotionSettingsSection";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { TouchSettingsSection } from "@/settings/TouchSettingsSection";

/** Settings › Touch and motion: how Wave's glass looks and how its gestures respond. */
export default function TouchAndMotionSettingsScreen() {
  useScreenContent(true);
  // The app's glass keeps what it had on arrival while the Glass settings change
  // (only the sample card redraws); leaving Touch and motion applies the latest.
  useFocusEffect(useCallback(() => holdAppliedGlass(), []));
  return (
    <SettingsPageScreen page="touchAndMotion">
      <GlassSettingsSection />
      <MotionSettingsSection />
      <TouchSettingsSection />
    </SettingsPageScreen>
  );
}
