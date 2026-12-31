import {
  SECTION_GAP,
  SettingsActionRow,
  SettingsSectionHeading,
  SettingsNote,
} from "@/settings/SettingsPage";
import { libraryLookupProgress } from "@wave/core";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { cancelFixSongs, startLibraryLookup, useFixSongsRun } from "@/library/findLyricsAndGenre";

import { setLyricsAndGenreLookupsEnabled, useLyricsAndGenreLookupsEnabled } from "./lyricsAndGenre";

const setLookups = (on: boolean): void => {
  setLyricsAndGenreLookupsEnabled(on);
  // Off means no more requests, including the Fix Songs run's.
  if (!on) cancelFixSongs();
};

/**
 * Settings › Lyrics and genre: allowing Fix Song's lookups online, and Fix
 * Songs on the whole Library in the background, with progress and Cancel
 * (also in the run's notification, and for a run started before Wave was reopened).
 */
export function LyricsAndGenreSettingsSection() {
  const { strings } = useLocalisation();
  const enabled = useLyricsAndGenreLookupsEnabled();
  const run = useFixSongsRun();

  return (
    <View>
      <SettingsSectionHeading>{strings.settings.lyricsAndGenre}</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.settings.fixSongsOnline}
        value={enabled}
        onValueChange={setLookups}
      />
      <Hairline />
      <SettingsNote>{strings.settings.fixSongInTheMenuOfA}</SettingsNote>
      <View style={{ marginTop: SECTION_GAP }}>
        <SettingsSectionHeading>{strings.settings.fixWholeLibraryHead}</SettingsSectionHeading>
        <MotionSlot swapKey={run.status === "running" ? "running" : "idle"}>
          {run.status === "running" ? (
            <View className="flex-row items-center">
              <Text
                accessibilityLiveRegion="polite"
                variant="footnote"
                tone="secondary"
                className="flex-1"
              >
                {libraryLookupProgress(run.done, run.total, strings).line}
              </Text>
              <TextButton label={strings.settings.cancel} onPress={cancelFixSongs} />
            </View>
          ) : (
            <SettingsActionRow
              label={strings.settings.fixSongsInTheWholeLibrary}
              leadingHairline={false}
              disabled={!enabled}
              onPress={() => void startLibraryLookup()}
              note={strings.settings.fixSongsInTheWholeLibraryNote}
            />
          )}
        </MotionSlot>
      </View>
    </View>
  );
}
