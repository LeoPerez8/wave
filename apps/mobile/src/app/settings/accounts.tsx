import { useState } from "react";
import { useScreenContent } from "@/lib/screenTiming";
import { SettingsPageScreen } from "@/settings/SettingsPage";
import { SongLinksSettingsSection } from "@/settings/SongLinksSettingsSection";
import { SpotifySettingsSection } from "@/settings/SpotifySettingsSection";
import { WaveAccountSettingsSection } from "@/settings/WaveAccountSettingsSection";
import { YtMusicSettingsSection } from "@/settings/YtMusicSettingsSection";

/**
 * Settings › Accounts: YT Music, Spotify, whether their song links open Wave, and the Wave
 * account, with the missing songs' downloads.
 */
export default function AccountsSettingsScreen() {
  useScreenContent(true);
  const [open, setOpen] = useState<string | null>(null);
  const disclosure = (service: string) => ({
    expanded: open === service,
    onToggle: () => setOpen((current) => (current === service ? null : service)),
  });
  return (
    <SettingsPageScreen page="accounts" contiguousRows>
      <WaveAccountSettingsSection {...disclosure("WaveAccount")} />
      <YtMusicSettingsSection {...disclosure("YtMusic")} />
      <SpotifySettingsSection {...disclosure("Spotify")} />
      <SongLinksSettingsSection {...disclosure("SongLinks")} />
    </SettingsPageScreen>
  );
}
