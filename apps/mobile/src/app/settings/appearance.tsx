import { useScreenContent } from "@/lib/screenTiming";
import { AppearanceSettingsSection } from "@/settings/AppearanceSettingsSection";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { ThemeSettingsSection } from "@/settings/ThemeSettingsSection";

/** Settings › Appearance: the mode, Colour at the Top of Pages and the theme. */
export default function AppearanceSettingsScreen() {
  useScreenContent(true);
  return (
    <SettingsPageScreen page="appearance">
      <AppearanceSettingsSection />
      <ThemeSettingsSection />
    </SettingsPageScreen>
  );
}
