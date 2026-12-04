/**
 * An invite link opened in Wave (docs/spec.md › Collaborative playlists, Invite link): the join
 * screen, the sign-in prompt and the messages that keep someone out (`openInvite` decides which).
 * The token goes to the service only in a request body, and is never logged.
 */
import { ICON, inviteToken, largeCoverRadius, type InviteJoinView } from "@wave/core";
import IconUsers from "@tabler/icons-react-native/IconUsers";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation } from "@/localisation/localisation";
import { LibraryStore } from "@/library/LibraryStore";
import { onPlaylistsEdited } from "@/library/playlists";
import { openPlaylist } from "@/library/routes";
import { appRuntime } from "@/library/runtime";
import { WaveAccount } from "@/native/waveAccount";
import { confirmAction, showMessage } from "@/overlay/alert";
import { CardEntries } from "@/overlay/CardEntries";
import { dismissAllOverlays, presentOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { signInWaveAccount, waveSyncUrl } from "@/settings/waveAccount";
import { useThemeColor } from "@/theme/useThemeColor";

import { collaborations } from "./collaborations";
import { openInvite, openWhenJoined } from "./inviteJoinRunner";
import { syncNow } from "./startSync";

/** How long after Join the playlist is opened when a sync brings it. */
const OPEN_WITHIN_MS = 60_000;

/** The playlist's cover stand-in, and its glyph: decorative art, larger than a button's. */
const PLACEHOLDER = CELL * 15;
const PLACEHOLDER_GLYPH = CELL * 6;

/** Mock screen 7: who invited, to which playlist, what joining allows, Join, Cancel, and who joins. */
function JoinCard({ view, finish }: { view: InviteJoinView; finish: (join: boolean) => void }) {
  const [fill, secondary] = useThemeColor(["fill", "secondary"]);
  return (
    <>
      <CardEntries>
        <View className="items-center" style={{ gap: CELL, paddingTop: CELL * 2 }}>
          <View
            className="items-center justify-center"
            style={{
              width: PLACEHOLDER,
              height: PLACEHOLDER,
              borderRadius: largeCoverRadius(PLACEHOLDER),
              backgroundColor: fill,
              marginBottom: CELL,
            }}
          >
            <IconUsers
              size={PLACEHOLDER_GLYPH}
              color={secondary}
              strokeWidth={ICON.button.stroke}
            />
          </View>
          <Text variant="subheadline" tone="secondary" className="text-center">
            {view.invitedBy}
          </Text>
          <Text accessibilityRole="header" variant="title3" weight={500} className="text-center">
            {view.playlistName}
          </Text>
          <Text
            variant="subheadline"
            tone="secondary"
            className="text-center"
            style={{ marginBottom: CELL }}
          >
            {view.allows}
          </Text>
        </View>
      </CardEntries>
      <View style={{ gap: CELL }}>
        <TextButton
          label={view.join}
          variant="pill"
          selected
          onPress={() => finish(true)}
          className="items-center"
        />
        <TextButton
          label={view.cancel}
          variant="pill"
          onPress={() => finish(false)}
          className="items-center"
        />
        <Text
          variant="footnote"
          tone="secondary"
          className="text-center"
          style={{ paddingTop: CELL }}
        >
          {view.joiningAs}
        </Text>
      </View>
    </>
  );
}

/**
 * After Join: the playlist opens at once when the device already has it, else when a sync
 * brings it within a minute (`openWhenJoined`). The toast says it joined meanwhile.
 */
const joined = (playlistId: string, view: InviteJoinView): void => {
  void showToast(currentLocalisation().strings.inviteJoin.joined(view.playlistName));
  openWhenJoined(
    {
      find: () =>
        appRuntime
          // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
          .runPromise(LibraryStore.use((store) => store.joinedPlaylistId(playlistId))),
      onPlaylistsEdited,
      open: (id) => openPlaylist(id),
      after: (ms, done) => {
        const timer = setTimeout(done, ms);
        return () => clearTimeout(timer);
      },
    },
    OPEN_WITHIN_MS,
  );
  syncNow();
};

/**
 * Opens [text] when it holds an invite link of this build's sync service (a tapped link or a
 * share): true when it did, so nothing else handles it.
 */
export const openInviteLink = (text: string): boolean => {
  const token = waveSyncUrl === null ? null : inviteToken(text, waveSyncUrl);
  if (token === null) return false;
  dismissAllOverlays();
  void openInvite(token, {
    session: () => WaveAccount.session(),
    language: () => currentLocalisation().language,
    askSignIn: (prompt) =>
      confirmAction({
        title: prompt.title,
        message: prompt.message,
        action: { label: prompt.signIn },
      }),
    signIn: () => signInWaveAccount(),
    lookUp: (sent) => collaborations.lookUpInvite(sent),
    askJoin: (view) =>
      presentOverlay<boolean>({
        label: view.playlistName,
        dismissed: false,
        render: (finish) => <JoinCard view={view} finish={finish} />,
      }),
    join: (sent) => collaborations.join(sent),
    notify: (notice) => showMessage(notice.title, notice.message),
    joined,
  }).catch(() => {});
  return true;
};
