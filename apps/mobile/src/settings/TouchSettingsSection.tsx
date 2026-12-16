import { SettingsSectionHeading, SettingsNote } from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import { useState } from "react";
import { View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSlider } from "@/components/SettingsSlider";
import { SettingsSwitch } from "@/components/SettingsSwitch";

import { setCoverGestures, useCoverGestures } from "./coverGestures";

import { LongPressSample } from "./LongPressSample";
import { LONG_PRESS_DELAY, setLongPressDelayMs, useLongPressDelayMs } from "./longPressDelay";

/**
 * Settings › Touch and motion › Touch: how long a hold takes to open a menu, with
 * a sample row under the slider to hold, whose fill sweeps once over the new
 * delay whenever the finger leaves the slider (not under reduce motion, where
 * a line says why nothing fills). Then Cover gestures, which turns Now Playing's
 * cover into a control (#2347).
 */
export function TouchSettingsSection() {
  const { strings } = useLocalisation();
  const ms = useLongPressDelayMs();
  const reduceMotion = useReducedMotion();
  const [demo, setDemo] = useState(0);
  const coverGestures = useCoverGestures();
  return (
    <View>
      <SettingsSectionHeading>{strings.settings.touch}</SettingsSectionHeading>
      <SettingsSlider
        label={strings.settings.longpressDelay}
        value={ms}
        range={LONG_PRESS_DELAY}
        format={(value) => `${value} ms`}
        onChange={setLongPressDelayMs}
        onRelease={() => setDemo((count) => count + 1)}
      />
      <LongPressSample demo={demo} />
      <Hairline />
      {reduceMotion && (
        <SettingsNote>{strings.settings.androidsRemoveAnimationsIsOnSoThe}</SettingsNote>
      )}
      <SettingsNote>{strings.settings.longPressFootnote(LONG_PRESS_DELAY.default)}</SettingsNote>
      <SettingsSwitch
        label={strings.settings.coverGestures}
        value={coverGestures}
        onValueChange={setCoverGestures}
      />
      <Hairline />
      <SettingsNote>{strings.settings.coverGesturesNote}</SettingsNote>
    </View>
  );
}
