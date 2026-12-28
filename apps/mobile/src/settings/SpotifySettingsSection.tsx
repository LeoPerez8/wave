import {
  spotifyAccountView,
  spotifySignInFailureLines,
  type Catalogue,
  type SpotifyAccount,
  type SpotifyAccountNote,
} from "@wave/core";
import { View } from "react-native";
import { useState } from "react";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { DisclosureSection } from "@/components/DisclosureSection";
import { AccountServiceMark } from "./AccountServiceMark";

import { AccountPhoto } from "./AccountPhoto";
import { SignInRows } from "./SignInRows";
import { useSpotifyAccount } from "./spotifyAccount";

const notes = (strings: Catalogue): Record<SpotifyAccountNote, string> => ({
  optional: strings.settings.spotifyNote,
  expired: strings.settings.spotifyEndedYourSessionSoWaveIs,
  ...spotifySignInFailureLines(strings),
});

/** The signed-in account: its photo and name, and Sign Out. */
function AccountRow({ account, onSignOut }: { account: SpotifyAccount; onSignOut: () => void }) {
  const { strings } = useLocalisation();
  return (
    <>
      <View
        accessible
        accessibilityLabel={strings.settings.spotifySignedIn(account.name)}
        className="flex-row items-center"
        style={{ minHeight: grid.row, gap: CELL * 1.5 }}
      >
        <AccountPhoto name={account.name} photoUrl={account.photoUrl} />
        <Text numberOfLines={1} variant="body" weight={500} className="flex-1">
          {account.name}
        </Text>
      </View>
      <Hairline />
      <View className="mt-4 items-start">
        <TextButton label={strings.settings.signOut} onPress={onSignOut} />
      </View>
      <Text variant="footnote" tone="secondary">
        {strings.settings.signingOutForgetsThisAccountOnThis}
      </Text>
    </>
  );
}

/** Settings › Accounts › Spotify: the account Wave reads and shares your Spotify playlists with. */
export function SpotifySettingsSection() {
  const { strings } = useLocalisation();
  const account = useSpotifyAccount();
  const view = spotifyAccountView(account.state);
  const [expanded, setExpanded] = useState(false);

  return (
    <DisclosureSection
      title="Spotify"
      accountHeader
      leading={<AccountServiceMark>S</AccountServiceMark>}
      detail={strings.settings.accountPurposeSpotify}
      value={view.kind === "account" ? strings.settings.connected : strings.settings.notConnected}
      expanded={expanded}
      onToggle={() => setExpanded((open) => !open)}
    >
      {view.kind === "account" ? (
        <AccountRow account={view.account} onSignOut={account.signOut} />
      ) : (
        <SignInRows
          action={view.action}
          note={notes(strings)[view.note]}
          onSignIn={account.signIn}
        />
      )}
    </DisclosureSection>
  );
}
