import {
  SECTION_GAP,
  SettingsActionRow,
  SettingsSectionHeading,
  SettingsNote,
} from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import { currentLocalisation } from "@/localisation/localisation";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { useArtistPhotoCount } from "@/library/artistPhotos";
import {
  clearArtistPhotoCache,
  startArtistPhotoDownloads,
  stopArtistPhotoDownloads,
} from "@/library/runtime";
import { confirmAction, showError } from "@/overlay/alert";

import { setArtistPhotosEnabled, useArtistPhotosEnabled } from "./artistPhotos";

const setDownloads = (on: boolean): void => {
  setArtistPhotosEnabled(on);
  if (on) startArtistPhotoDownloads();
  else stopArtistPhotoDownloads();
};

const confirmClear = async (count: number): Promise<void> => {
  const clear = await confirmAction({
    title: currentLocalisation().strings.settings.clearArtistPhotos,
    message: currentLocalisation().strings.settings.clearPhotos(count),
    action: { label: currentLocalisation().strings.settings.clear, destructive: true },
  });
  if (clear)
    await clearArtistPhotoCache().catch((error) =>
      showError(currentLocalisation().strings.settings.couldntClearArtistPhotos, error),
    );
};

/** Settings › Lyrics and tags › Artist photos: downloading artist photos online, and clearing them. */
export function ArtistPhotosSettingsSection() {
  const { strings } = useLocalisation();
  const enabled = useArtistPhotosEnabled();
  const count = useArtistPhotoCount();

  return (
    <View>
      <SettingsSectionHeading>{strings.settings.artistPhotos}</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.settings.downloadArtistPhotos}
        value={enabled}
        onValueChange={setDownloads}
      />
      <Hairline />
      <SettingsNote>{strings.settings.waveLooksUpAPhotoOfEach}</SettingsNote>
      <View style={{ marginTop: SECTION_GAP }}>
        <SettingsSectionHeading>{strings.settings.clearPhotosHead}</SettingsSectionHeading>
        <SettingsActionRow
          label={strings.settings.clearArtistPhotosText}
          leadingHairline={false}
          disabled={count === 0}
          destructive
          onPress={() => void confirmClear(count)}
          note={strings.settings.clearArtistPhotosNote}
        />
      </View>
    </View>
  );
}
