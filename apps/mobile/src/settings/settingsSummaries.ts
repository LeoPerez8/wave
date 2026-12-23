import { useFollowCount } from "@/library/follows";
import { useLocalisation } from "@/localisation/localisation";
import {
  dislikedSongsSummary,
  downloadsSummary,
  libraryLookupProgress,
  type SettingsPage,
} from "@wave/core";

import { useDislikeCount } from "@/library/dislikes";
import { useFixSongsRun } from "@/library/findLyricsAndGenre";
import { useScanRoots, useScanStatus } from "@/library/hooks";
import { useVersionHistorySummary } from "@/updates/versionHistory";
import { useDownloadCounts } from "@/ytmusic/YtDownloads";

import { useAccountsSummary, type SignedIn } from "./accountsSummary";
import { useSwipeSettings } from "./swipeActions";

/**
 * Each Settings row's line on its page, live: a rescan or the whole-Library
 * lookup while it runs, how many music folders there are, how many songs are disliked, how many songs are
 * downloading and waiting and how many songs' downloads failed, the accounts
 * signed into, the running version or how far its update's download is. Null
 * leaves a row with its title alone. With them, which accounts are signed in.
 */
export const useSettingsSummaries = (): {
  readonly summaries: Record<SettingsPage, string | null>;
  readonly signedIn: SignedIn;
} => {
  const { strings } = useLocalisation();
  const follows = useFollowCount();
  const disliked = useDislikeCount();
  const roots = useScanRoots();
  const scanning = useScanStatus() === "scanning";
  const lookup = useFixSongsRun();
  const { line: accounts, signedIn } = useAccountsSummary();
  // Counts only: building the failed or queued lists here froze Settings with hundreds of songs.
  const downloads = useDownloadCounts();
  const swipes = useSwipeSettings().enabled;
  const versionHistory = useVersionHistorySummary();
  const summaries = {
    library: scanning
      ? strings.settings.scanning
      : roots.length === 0
        ? null
        : strings.settings.musicFolderCount(roots.length),
    appearance: null,
    touchAndMotion: null,
    layout: null,
    swipeActions: swipes ? null : strings.settings.off,
    playback: null,
    history: null,
    followedArtists: follows === 0 ? null : strings.settings.artistCount(follows),
    dislikedSongs: dislikedSongsSummary(disliked, strings),
    lyricsAndTags:
      lookup.status === "running"
        ? libraryLookupProgress(lookup.done, lookup.total, strings).line
        : null,
    downloads: downloadsSummary(downloads.failed, downloads.queued, strings),
    accounts,
    versionHistory,
    // About Wave, which opens Version History, carries the running version and its download.
    about: versionHistory,
  };
  return { summaries, signedIn };
};
