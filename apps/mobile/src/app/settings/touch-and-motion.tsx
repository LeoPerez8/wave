import { useScreenContent } from "@/lib/screenTiming";
import { MotionSettingsSection } from "@/settings/MotionSettingsSection";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { TouchSettingsSection } from "@/settings/TouchSettingsSection";

/** Settings › Touch and motion: how Wave's gestures respond. */
export default function TouchAndMotionSettingsScreen() {
  useScreenContent(true);
  return (
    <SettingsPageScreen page="touchAndMotion">
      <MotionSettingsSection />
      <TouchSettingsSection />
    </SettingsPageScreen>
  );
}
