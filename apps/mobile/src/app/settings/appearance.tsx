import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { useScreenContent } from "@/lib/screenTiming";
import { AppearanceSettingsSection } from "@/settings/AppearanceSettingsSection";
import { holdAppliedGlass } from "@/settings/glass";
import { GlassSettingsSection } from "@/settings/GlassSettingsSection";
import { LooksSettingsSection } from "@/settings/LooksSettingsSection";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { ThemeSettingsSection } from "@/settings/ThemeSettingsSection";

/** Settings › Appearance: Your Looks, the mode, Colour at the Top of Pages, the theme and the glass. */
export default function AppearanceSettingsScreen() {
  useScreenContent(true);
  // The app's glass keeps what it had on arrival while the Glass settings change
  // (only the sample card redraws); leaving Appearance applies the latest.
  useFocusEffect(useCallback(() => holdAppliedGlass(), []));
  return (
    <SettingsPageScreen page="appearance">
      <LooksSettingsSection />
      <AppearanceSettingsSection />
      <ThemeSettingsSection />
      <GlassSettingsSection />
    </SettingsPageScreen>
  );
}
