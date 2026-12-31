import { MotionSlot } from "@/motion/MotionSlot";
import { useIsFocused } from "expo-router";
import { SECTION_GAP, SettingsSectionHeading, SettingsNote } from "@/settings/SettingsPage";
import {
  missingSongsDownloadActionLabels,
  waveAccountActionNotes,
  waveAccountNotes,
  waveAccountView,
  waveSignInLabels,
  ytSongArtist,
  type WaveAccount,
  type WaveAccountView,
} from "@wave/core";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { AccountDisclosure, AccountServiceMark, type AccountToggle } from "./AccountServiceMark";
import { runMissingSongsDownloadAction, useMissingSongsDownload } from "@/ytmusic/YtDownloads";

import { AccountPhoto } from "./AccountPhoto";
import { setPublicProfile, usePublicProfile } from "./publicProfile";
import { useWaveAccount, waveAccountAvailable } from "./waveAccount";

type AccountView = Extract<WaveAccountView, { kind: "account" }>;

/**
 * The signed-in account: its picture, name and email, Sign Out, Sign Out on
 * All Phones and Delete Account.
 */
function AccountRow({
  account,
  busy,
  note,
  onSignOut,
  onSignOutEverywhere,
  onDelete,
}: {
  account: WaveAccount;
  busy: AccountView["busy"];
  note: AccountView["note"];
  onSignOut: () => void;
  onSignOutEverywhere: () => void;
  onDelete: () => void;
}) {
  const { strings } = useLocalisation();
  const name = account.name ?? account.email;
  return (
    <>
      <View
        accessible
        accessibilityLabel={strings.settings.signedIn(
          name,
          account.name === null ? null : account.email,
        )}
        className="flex-row items-center"
        style={{ minHeight: grid.row, gap: CELL * 1.5 }}
      >
        <AccountPhoto name={name} photoUrl={account.photoUrl} />
        <View className="flex-1 justify-center">
          <Text numberOfLines={1} variant="body" weight={500}>
            {name}
          </Text>
          {account.name !== null && (
            <Text numberOfLines={1} variant="body" tone="secondary">
              {account.email}
            </Text>
          )}
        </View>
      </View>
      <Hairline />
      <View className="mt-4 flex-row flex-wrap items-center" style={{ columnGap: CELL * 3 }}>
        <TextButton
          label={busy === "signingOut" ? strings.settings.signingOut : strings.settings.signOut}
          disabled={busy !== null}
          onPress={onSignOut}
        />
        <TextButton
          label={
            busy === "signingOutEverywhere"
              ? strings.settings.signingOut
              : strings.settings.signOutOnAllPhones
          }
          disabled={busy !== null}
          onPress={onSignOutEverywhere}
        />
        <TextButton
          label={busy === "deleting" ? strings.settings.deleting : strings.settings.deleteAccount}
          tone="destructive"
          disabled={busy !== null}
          onPress={onDelete}
        />
      </View>
      <View accessibilityLiveRegion="polite">
        <MotionSlot swapKey={note ?? "none"}>
          <Text variant="footnote" tone="secondary">
            {note === null
              ? strings.settings.waveAccountSignOutNote
              : waveAccountActionNotes(strings)[note]}
          </Text>
        </MotionSlot>
      </View>
    </>
  );
}

/**
 * Public profile (spec #1965): whether other Wave accounts see this one's name,
 * photo and orbit, and listen through its taste. Setting it answers the one-time card too.
 */
function PublicProfileSwitch() {
  const { strings } = useLocalisation();
  const on = usePublicProfile();
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <SettingsSwitch
        label={strings.settings.publicProfile.label}
        value={on}
        onValueChange={setPublicProfile}
      />
      <Hairline />
      <SettingsNote>{strings.settings.publicProfile.line}</SettingsNote>
    </View>
  );
}

/**
 * The account's songs this phone has no file for: how many, or how far their
 * download is, with Download All, Retry Failed and Cancel (Core's
 * `missingSongsDownload`), then the songs nothing matched, which stay missing.
 */
function MissingSongsDownloadRows() {
  const { strings } = useLocalisation();
  const focused = useIsFocused();
  const { line, actions, summary } = useMissingSongsDownload();
  return (
    <MotionSlot active={focused}>
      {(line !== null || summary !== null) && (
        <View style={{ marginTop: SECTION_GAP }}>
          <SettingsSectionHeading>{strings.settings.missingSongsHead}</SettingsSectionHeading>
          {/* Its buttons change with what the download is doing; its count alone changes plainly. */}
          <MotionSlot active={focused} swapKey={actions.join(" ")}>
            {line !== null && (
              <View className="justify-center" style={{ minHeight: grid.row }}>
                <Text variant="body">{line}</Text>
              </View>
            )}
            {actions.length > 0 && (
              <View className="flex-row flex-wrap items-center" style={{ columnGap: CELL * 3 }}>
                {actions.map((action) => (
                  <TextButton
                    key={action}
                    label={missingSongsDownloadActionLabels(strings)[action]}
                    onPress={() => runMissingSongsDownloadAction(action)}
                  />
                ))}
              </View>
            )}
          </MotionSlot>
          <MotionSlot active={focused}>
            {summary !== null && (
              <View className="mt-3">
                <Text variant="footnote" tone="secondary">
                  {summary.line}
                </Text>
                {summary.songs.map((song) => (
                  <Text key={song.videoId} numberOfLines={1} variant="footnote" tone="secondary">
                    {`${song.title} · ${ytSongArtist(song)}`}
                  </Text>
                ))}
              </View>
            )}
          </MotionSlot>
        </View>
      )}
    </MotionSlot>
  );
}

/**
 * Settings › Accounts › Wave Account: signing in with Google, signing out and deleting
 * the account, Public profile, and downloading the songs this phone has no file for.
 */
export function WaveAccountSettingsSection(toggle: AccountToggle) {
  const { strings } = useLocalisation();
  const focused = useIsFocused();
  const account = useWaveAccount();
  const view = waveAccountView(account.state, waveAccountAvailable);

  return (
    <AccountDisclosure
      {...toggle}
      title={strings.settings.waveAccount}
      leading={<AccountServiceMark>W</AccountServiceMark>}
      detail={strings.settings.accountPurposeWave}
      value={
        view.kind === "account"
          ? strings.settings.connected
          : waveAccountAvailable
            ? strings.settings.notConnected
            : strings.settings.unavailable
      }
    >
      <MotionSlot active={focused} swapKey={view.kind}>
        {view.kind === "account" ? (
          <>
            <AccountRow
              account={view.account}
              busy={view.busy}
              note={view.note}
              onSignOut={account.signOut}
              onSignOutEverywhere={account.signOutEverywhere}
              onDelete={account.deleteAccount}
            />
            <PublicProfileSwitch />
            <MissingSongsDownloadRows />
          </>
        ) : view.kind === "signedOut" ? (
          <>
            <View className="items-start justify-center" style={{ minHeight: grid.row }}>
              <TextButton
                label={waveSignInLabels(strings)[view.action]}
                disabled={view.action === "signingIn"}
                onPress={account.signIn}
              />
            </View>
            <Hairline />
            <SettingsNote accessibilityLiveRegion="polite" swapKey={view.note}>
              {waveAccountNotes(strings)[view.note]}
            </SettingsNote>
          </>
        ) : (
          <SettingsNote>{strings.settings.waveAccountsArentSetUpOnThis}</SettingsNote>
        )}
      </MotionSlot>
    </AccountDisclosure>
  );
}
