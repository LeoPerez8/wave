import {
  spotifyAccountView,
  spotifySignInFailureLines,
  type Catalogue,
  type SpotifyAccount,
  type SpotifyAccountNote,
} from "@wave/core";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { AccountDisclosure, AccountServiceMark, type AccountToggle } from "./AccountServiceMark";

import { AccountIdentity } from "./AccountIdentity";
import { SignInRows } from "./SignInRows";
import { useSpotifyAccount } from "./spotifyAccount";

const notes = (strings: Catalogue): Record<SpotifyAccountNote, string> => ({
  optional: strings.settings.spotifyNote,
  expired: strings.settings.spotifyEndedYourSessionSoWaveIs,
  ...spotifySignInFailureLines(strings),
});

/** The signed-in account: its identity row, Sign Out and note. */
function AccountRow({ account, onSignOut }: { account: SpotifyAccount; onSignOut: () => void }) {
  const { strings } = useLocalisation();
  return (
    <>
      <AccountIdentity
        name={account.name}
        photoUrl={account.photoUrl}
        accessibilityLabel={strings.settings.spotifySignedIn(account.name)}
      />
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
export function SpotifySettingsSection(toggle: AccountToggle) {
  const { strings } = useLocalisation();
  const account = useSpotifyAccount();
  const view = spotifyAccountView(account.state);

  return (
    <AccountDisclosure
      {...toggle}
      title="Spotify"
      leading={<AccountServiceMark>S</AccountServiceMark>}
      detail={strings.settings.accountPurposeSpotify}
      value={view.kind === "account" ? strings.settings.connected : strings.settings.notConnected}
    >
      <MotionSlot swapKey={view.kind}>
        {view.kind === "account" ? (
          <AccountRow account={view.account} onSignOut={account.signOut} />
        ) : (
          <SignInRows
            action={view.action}
            note={notes(strings)[view.note]}
            onSignIn={account.signIn}
          />
        )}
      </MotionSlot>
    </AccountDisclosure>
  );
}
