/**
 * The synced preferences (docs/spec.md, "What syncs") as the Wave account
 * reads and applies them: by key-value store key, through the settings
 * themselves, so a value from the account shows at once.
 */
import { applySyncedSetting, syncedSettingValue } from "@/lib/persistedSetting";
// Each setting registers itself when its module loads; these are every synced one.
import "@/home/otherOrbitsChoice";
import "@/library/healthMarks";
import "@/library/playlistSongSetting";
import "@/library/typedReleaseDates";
import "@/madeForYou/smartPlaylistsShown";
import "@/madeForYou/smartRules";
import "@/madeForYou/takenOut";
import "@/settings/artistPhotos";

import "@/settings/bounceAmount";
import "@/settings/continueQueue";
import "@/settings/coverGestures";
import "@/settings/dontPlayExplicit";
import "@/settings/downloadWifiOnly";
import "@/settings/followedArtists";
import "@/settings/genius";
import "@/settings/glass";
import "@/settings/keepFindVisible";
import { inheritedPlayerColours } from "@/settings/pageGradient";
import "@/settings/publicProfile";
import "@/settings/longPressDelay";
import "@/settings/normalizeVolume";
import "@/settings/lyricsAndGenre";
import "@/settings/lyricsScale";
import "@/settings/nowPlayingButtons";
import "@/settings/shuffleKind";
import "@/settings/songShortcuts";
import "@/settings/swipeActions";
import "@/settings/tabBar";
import "@/settings/theme";
import "@/settings/ytMusic";

import type { SyncPreferences } from "@wave/client/sync/syncCycle";

import { Storage } from "expo-sqlite/kv-store";

// Repeated on restore. Core also ignores any old device still sending these keys.
for (const key of ["settings.bestQuality", "settings.bestQuality.pulled"]) {
  try {
    Storage.removeItemSync(key);
  } catch {
    /* Retry on the next launch. */
  }
}

export const syncedPreferences: SyncPreferences = {
  value: syncedSettingValue,
  inheritedPlayerColours,
  apply: (key, value) => {
    // A preference a newer Wave syncs is left alone.
    applySyncedSetting(key, value);
  },
};
