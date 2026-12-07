import { useScreenContent } from "@/lib/screenTiming";
import { AppearanceSettingsSection } from "@/settings/AppearanceSettingsSection";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { ThemeSettingsSection } from "@/settings/ThemeSettingsSection";

/**
 * Settings › Appearance: the mode and the theme. Prototype for #1712: Glass, Elasticity and the
 * long-press delay moved to Touch and motion.
 */
export default function AppearanceSettingsScreen() {
  useScreenContent(true);
  return (
    <SettingsPageScreen page="appearance">
      <AppearanceSettingsSection />
      <ThemeSettingsSection />
    </SettingsPageScreen>
  );
}
