import { StoragePreview } from "./StoragePreview";
import { useLocalisation } from "@/localisation/localisation";
import { router } from "@/lib/timingRouter";
import { healthSummary } from "@wave/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { useScanRoots, useScanStatus } from "@/library/hooks";
import { ensureEntrySwaps } from "@/library/entrySwaps";
import { ensureLibraryHealth, useHealthCount } from "@/library/libraryHealth";
import { ensurePlaylistHealth } from "@/library/playlistHealth";
import { importBlackPlayerStats } from "@/library/importBlackPlayerStats";
import { setSkipVoiceNotes, startRescan } from "@/library/runtime";
import { useSkipVoiceNotes } from "@/settings/skipVoiceNotes";
import {
  SECTION_GAP,
  SettingsActionRow,
  SettingsNote,
  SettingsPageRow,
} from "@/settings/SettingsPage";

/** Import BlackPlayer Stats, with what it does. */
function BlackPlayerImport() {
  const { strings } = useLocalisation();
  const [importing, setImporting] = useState(false);
  const start = () => {
    setImporting(true);
    void importBlackPlayerStats().finally(() => setImporting(false));
  };
  return (
    <>
      <SettingsActionRow
        label={importing ? strings.settings.importing : strings.settings.importBlackPlayerStats}
        disabled={importing}
        onPress={start}
        note={strings.settings.addsThePlaysInBlackPlayersTrackStats}
      />
    </>
  );
}

/** Library Health, with its live summary: the share in order and how many songs to see. */
function LibraryHealthRow({ scanning }: { scanning: boolean }) {
  const { strings } = useLocalisation();
  const count = useHealthCount();
  useEffect(() => {
    ensureLibraryHealth();
    // Swapped for You and the Playlists counts are in memory before the page opens.
    ensureEntrySwaps();
    ensurePlaylistHealth();
  }, []);
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <Hairline />
      <SettingsPageRow
        title={strings.libraryHealth.title}
        summary={healthSummary(count.status === "ready" ? count.health : null, scanning, strings)}
        onPress={() => router.push("/settings/library-health")}
      />
    </View>
  );
}

/** Skip voice notes and recordings, with what it does; changing it rescans. */
function SkipVoiceNotes() {
  const { strings } = useLocalisation();
  const on = useSkipVoiceNotes();
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <Hairline />
      <SettingsSwitch
        label={strings.settings.skipVoiceNotesAndRecordings}
        value={on}
        onValueChange={setSkipVoiceNotes}
      />
      <Hairline />
      <SettingsNote>{strings.settings.leavesWhatsAppVoiceNotesOutOfTheLibrary}</SettingsNote>
    </View>
  );
}

/**
 * Settings › Library: the music folders, Skip voice notes and recordings,
 * Rescan library and Import BlackPlayer Stats.
 */
export function LibrarySettingsSection() {
  const { strings } = useLocalisation();
  const roots = useScanRoots();
  const scanning = useScanStatus() === "scanning";
  return (
    <View>
      <Hairline />
      <SettingsPageRow
        title={strings.settings.musicFolders}
        summary={strings.settings.musicFolderCount(roots.length)}
        onPress={() => router.push("/music-folders")}
      />
      <SettingsNote>{strings.settings.theFoldersOnYourPhoneThatWave}</SettingsNote>
      {process.env.EXPO_OS === "web" && process.env.EXPO_PUBLIC_STORAGE_PREVIEW ? (
        <StoragePreview />
      ) : null}
      <SkipVoiceNotes />
      <LibraryHealthRow scanning={scanning} />
      <View style={{ marginTop: SECTION_GAP }}>
        <SettingsActionRow
          label={scanning ? strings.settings.scanning : strings.settings.rescanLibrary}
          disabled={scanning}
          onPress={() => void startRescan()}
          note={strings.settings.wavePicksUpNewChangedAndRemoved}
        />
      </View>
      <View style={{ marginTop: SECTION_GAP }}>
        <BlackPlayerImport />
      </View>
    </View>
  );
}
