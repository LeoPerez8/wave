import { MotionSlot } from "@/motion/MotionSlot";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSlider } from "@/components/SettingsSlider";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { openDiscoverSettings } from "@/home/DiscoverSettings";
import { pressedRect } from "@/motion/pressedRect";
import { ChoiceSection } from "@/settings/ChoiceRow";
import { setContinueQueue, useContinueQueue } from "@/settings/continueQueue";
import { CROSSFADE, setCrossfadeSeconds, useCrossfadeSeconds } from "@/settings/crossfade";
import { setDontPlayExplicit, useDontPlayExplicit } from "@/settings/dontPlayExplicit";
import { setNormalizeVolume, useNormalizeVolume } from "@/settings/normalizeVolume";
import { BeatJoinPicture } from "@/settings/BeatJoinPicture";
import {
  BEAT_OFFSET,
  setBeatOffset,
  setSmartCrossfade,
  useBeatOffset,
  useSmartCrossfade,
} from "@/settings/smartCrossfade";
import {
  SettingsPageRow,
  SettingsPageScreen,
  SettingsSectionHeading,
  SettingsNote,
} from "@/settings/SettingsPage";
import { streamBufferChoice } from "@/settings/streamBuffer";
import { useYtMusicEnabled } from "@/settings/ytMusic";

/**
 * Settings › Playback: how one song gives way to the next, which songs play,
 * how loud each plays, whether a queue that runs out continues, how the Magic
 * Queue and Artist mixes choose (with YT Music on; the card a long press on
 * Home's title opens too, #1932), and how much streamed audio is loaded ahead.
 */
export default function PlaybackSettingsScreen() {
  const { strings } = useLocalisation();
  useScreenContent(true);
  const seconds = useCrossfadeSeconds();
  const smart = useSmartCrossfade();
  const beats = useBeatOffset();
  const skipExplicit = useDontPlayExplicit();
  const normalize = useNormalizeVolume();
  const continueQueue = useContinueQueue();
  const bufferMinutes = streamBufferChoice.setting.useValue();
  const ytMusic = useYtMusicEnabled();
  return (
    <SettingsPageScreen page="playback">
      <View>
        <SettingsSectionHeading>{strings.settings.playbackTransitionsHead}</SettingsSectionHeading>
        <SettingsSwitch
          label={strings.settings.smartCrossfade}
          line={strings.settings.smartCrossfadeLine}
          value={smart}
          onValueChange={setSmartCrossfade}
        />
        <Hairline />
        <MotionSlot swapKey={smart ? "beats" : "seconds"}>
          {smart ? (
            <>
              <SettingsSlider
                label={strings.settings.nextSongEnters}
                value={beats}
                range={BEAT_OFFSET}
                format={strings.settings.beatOffsetValue}
                onChange={setBeatOffset}
              />
              <BeatJoinPicture offset={beats} />
            </>
          ) : (
            <SettingsSlider
              label={strings.settings.crossfade}
              value={seconds}
              range={CROSSFADE}
              format={(value) => (value === 0 ? strings.settings.off : `${value} s`)}
              onChange={setCrossfadeSeconds}
            />
          )}
          <Hairline />
          <SettingsNote>
            {smart
              ? strings.settings.smartCrossfadeNote(beats)
              : strings.settings.asASongEndsOnItsOwn}
          </SettingsNote>
        </MotionSlot>
      </View>
      <View>
        <SettingsSectionHeading>{strings.settings.playbackSongFiltersHead}</SettingsSectionHeading>
        <SettingsSwitch
          label={strings.settings.dontPlayExplicit}
          value={skipExplicit}
          onValueChange={setDontPlayExplicit}
        />
        <Hairline />
        <SettingsNote>{strings.settings.skipsSongsMarkedExplicitByYouTubeMusic}</SettingsNote>
      </View>
      <View>
        <SettingsSectionHeading>{strings.settings.playbackVolumeHead}</SettingsSectionHeading>
        <SettingsSwitch
          label={strings.settings.normalizeVolume}
          value={normalize}
          onValueChange={setNormalizeVolume}
        />
        <Hairline />
        <SettingsNote>{strings.settings.playsEverySongAtAboutTheSame}</SettingsNote>
      </View>
      <View>
        <SettingsSectionHeading>{strings.settings.playbackQueueHead}</SettingsSectionHeading>
        <SettingsSwitch
          label={strings.settings.continueWithMagicQueue}
          value={continueQueue}
          onValueChange={setContinueQueue}
        />
        <Hairline />
        <SettingsNote>{strings.settings.whenAQueueRunsOutWaveContinues}</SettingsNote>
      </View>
      {ytMusic && (
        <View>
          <SettingsSectionHeading>
            {strings.settings.playbackRecommendationsHead}
          </SettingsSectionHeading>
          <SettingsPageRow
            title={strings.home.adjustRecommendations}
            summary={strings.settings.adjustRecommendationsSummary}
            onPress={() => openDiscoverSettings(pressedRect())}
          />
          <SettingsNote>{strings.settings.howWaveChoosesForYou}</SettingsNote>
        </View>
      )}
      <ChoiceSection
        choice={streamBufferChoice}
        current={bufferMinutes}
        note={strings.settings.howMuchOfAStreamedSongWave}
      />
    </SettingsPageScreen>
  );
}
