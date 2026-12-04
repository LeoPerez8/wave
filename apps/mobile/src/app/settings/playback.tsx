import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { View } from "react-native";
import { Text } from "@/components/Text";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSlider } from "@/components/SettingsSlider";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { ChoiceSection } from "@/settings/ChoiceRow";
import { setContinueQueue, useContinueQueue } from "@/settings/continueQueue";
import { CROSSFADE, setCrossfadeSeconds, useCrossfadeSeconds } from "@/settings/crossfade";
import { setDontPlayExplicit, useDontPlayExplicit } from "@/settings/dontPlayExplicit";
import { setNormalizeVolume, useNormalizeVolume } from "@/settings/normalizeVolume";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { streamBufferChoice } from "@/settings/streamBuffer";

/**
 * Settings › Playback: how one song gives way to the next, which songs play,
 * how loud each plays, whether a queue that runs out continues, and how much
 * streamed audio is loaded ahead.
 */
export default function PlaybackSettingsScreen() {
  const { strings } = useLocalisation();
  useScreenContent(true);
  const seconds = useCrossfadeSeconds();
  const skipExplicit = useDontPlayExplicit();
  const normalize = useNormalizeVolume();
  const continueQueue = useContinueQueue();
  const bufferMinutes = streamBufferChoice.setting.useValue();
  return (
    <SettingsPageScreen page="playback">
      <View>
        <Hairline />
        <SettingsSlider
          label={strings.settings.crossfade}
          value={seconds}
          range={CROSSFADE}
          format={(value) => (value === 0 ? strings.settings.off : `${value} s`)}
          onChange={setCrossfadeSeconds}
        />
        <Hairline />
        <Text variant="footnote" tone="secondary" className="mt-2">
          {strings.settings.asASongEndsOnItsOwn}
        </Text>
      </View>
      <View>
        <Hairline />
        <SettingsSwitch
          label={strings.settings.dontPlayExplicit}
          value={skipExplicit}
          onValueChange={setDontPlayExplicit}
        />
        <Hairline />
        <Text variant="footnote" tone="secondary" className="mt-2">
          {strings.settings.skipsSongsMarkedExplicitByYouTubeMusic}
        </Text>
      </View>
      <View>
        <Hairline />
        <SettingsSwitch
          label={strings.settings.normalizeVolume}
          value={normalize}
          onValueChange={setNormalizeVolume}
        />
        <Hairline />
        <Text variant="footnote" tone="secondary" className="mt-2">
          {strings.settings.playsEverySongAtAboutTheSame}
        </Text>
      </View>
      <View>
        <Hairline />
        <SettingsSwitch
          label={strings.settings.continueWithMagicQueue}
          value={continueQueue}
          onValueChange={setContinueQueue}
        />
        <Hairline />
        <Text variant="footnote" tone="secondary" className="mt-2">
          {strings.settings.whenAQueueRunsOutWaveContinues}
        </Text>
      </View>
      <ChoiceSection
        choice={streamBufferChoice}
        current={bufferMinutes}
        note={strings.settings.howMuchOfAStreamedSongWave}
      />
    </SettingsPageScreen>
  );
}
