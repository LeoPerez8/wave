import {
  SECTION_GAP,
  SettingsActionRow,
  SettingsSectionHeading,
  SettingsNote,
} from "@/settings/SettingsPage";
import { releaseBackgroundLine, ytAccountNotes, ytAccountView, type YtAccount } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Text } from "@/components/Text";
import { backgroundReleaseStatus } from "@/library/releaseDates";
import { useYtExportRunLine } from "@/library/ytExportRun";
import { openYtExport } from "@/library/YtLibraryPickerHost";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { AccountDisclosure, AccountServiceMark, type AccountToggle } from "./AccountServiceMark";

import { AccountPhoto } from "./AccountPhoto";
import { SignInRows } from "./SignInRows";
import { useYtAccount } from "./ytAccount";
import { ytMobileData } from "./ytMobileData";
import { useYtMusicEnabled } from "./ytMusic";
import { switchYtMusic } from "./ytMusicSwitch";

/** The signed-in account: its picture, name and email, and Sign Out. */
function AccountRow({ account, onSignOut }: { account: YtAccount; onSignOut: () => void }) {
  const { strings } = useLocalisation();
  return (
    <>
      <View
        accessible
        accessibilityLabel={strings.settings.signedIn(account.name, account.email)}
        className="flex-row items-center"
        style={{ minHeight: grid.row, gap: CELL * 1.5 }}
      >
        <AccountPhoto name={account.name} photoUrl={account.photoUrl} />
        <View className="flex-1 justify-center">
          <Text numberOfLines={1} variant="body" weight={500}>
            {account.name}
          </Text>
          {account.email !== null && (
            <Text numberOfLines={1} variant="body" tone="secondary">
              {account.email}
            </Text>
          )}
        </View>
      </View>
      <SettingsActionRow
        label={strings.settings.signOut}
        onPress={onSignOut}
        note={strings.settings.searchPlaybackAndHomesMixesUseThis}
      />
    </>
  );
}

/**
 * Export to YT Music, as Library › Playlists › Import Playlists offers it:
 * the picker, then the export's progress while it runs. Pressed again
 * during a run, its export goes after it.
 */
function ExportRows() {
  const { strings } = useLocalisation();
  const line = useYtExportRunLine();
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <SettingsSectionHeading>{strings.settings.exportHead}</SettingsSectionHeading>
      <MotionSlot>
        {line !== null && (
          <>
            <View className="justify-center" style={{ minHeight: grid.row }}>
              <Text accessibilityLiveRegion="polite" variant="body">
                {line}
              </Text>
            </View>
            <Hairline />
          </>
        )}
      </MotionSlot>
      <SettingsActionRow
        label={strings.imports.exportToYtMusic}
        leadingHairline={false}
        onPress={() => void openYtExport()}
        note={strings.imports.exportSignInMessage}
      />
    </View>
  );
}

/**
 * Settings › Accounts › YT Music: whether Search also looks on YouTube Music,
 * whether it does so on mobile data, and the account it uses.
 */
export function YtMusicSettingsSection(toggle: AccountToggle) {
  const { strings } = useLocalisation();
  const enabled = useYtMusicEnabled();
  const mobileData = ytMobileData.useValue();
  const releaseLine = releaseBackgroundLine(backgroundReleaseStatus.useValue());
  const account = useYtAccount();
  const view = ytAccountView(account.state, enabled);
  const connection = ytAccountView(account.state, true);
  /** Turning it off waits for the warning: the switch shows off meanwhile, and Cancel puts it back. */
  const [askingOff, setAskingOff] = useState(false);
  const onSwitch = (on: boolean) => {
    setAskingOff(!on);
    void switchYtMusic(on).finally(() => setAskingOff(false));
  };

  return (
    <AccountDisclosure
      {...toggle}
      title="YT Music"
      leading={<AccountServiceMark>Y</AccountServiceMark>}
      detail={strings.settings.accountPurposeYtMusic}
      value={
        connection?.kind === "account" ? strings.settings.connected : strings.settings.notConnected
      }
    >
      <View>
        <SettingsSwitch
          label={strings.settings.useYTMusic}
          value={enabled && !askingOff}
          onValueChange={onSwitch}
        />
        <Hairline />
        <SettingsNote>{strings.settings.searchAlsoFindsSongsOnYouTubeMusic}</SettingsNote>

        <MotionSlot swapKey={enabled ? "enabled" : "disabled"}>
          {enabled && (
            <View style={{ marginTop: SECTION_GAP }}>
              <SettingsSwitch
                label={strings.settings.useMobileDataForYtMusic}
                value={mobileData}
                onValueChange={ytMobileData.set}
              />
              <Hairline />
              <SettingsNote>{strings.settings.useMobileDataForYtMusicNote}</SettingsNote>
              {releaseLine !== null && (
                <SettingsNote>
                  {strings.settings.findingReleaseDates(releaseLine.done, releaseLine.total)}
                </SettingsNote>
              )}
            </View>
          )}
        </MotionSlot>

        <MotionSlot swapKey={view?.kind}>
          {view !== null && (
            <View style={{ marginTop: SECTION_GAP }}>
              <SettingsSectionHeading>{strings.settings.ytMusicAccountHead}</SettingsSectionHeading>
              {view.kind === "account" ? (
                <>
                  <AccountRow account={view.account} onSignOut={account.signOut} />
                  <MotionSlot>{enabled && <ExportRows />}</MotionSlot>
                </>
              ) : (
                <SignInRows
                  action={view.action}
                  note={ytAccountNotes(strings)[view.note]}
                  onSignIn={account.signIn}
                />
              )}
            </View>
          )}
        </MotionSlot>
      </View>
    </AccountDisclosure>
  );
}
