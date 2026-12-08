/**
 * The one-time card about Public profile (spec #1965): an account that signed in before it, or
 * signs in after it, is told once that its profile is now public and what that shares, with Keep
 * Public and Make Private. It waits for the account's first sync of the launch, so an answer
 * given on another phone is in, and for a calm moment: Wave in sight, Now Playing closed, no
 * other card, What's New and the welcome tour done. Nothing is sent before it's answered
 * (`publicOrbit`); the answer syncs, so it shows on one phone only. Back or a tap outside leaves
 * it unanswered until the next launch.
 */
import IconPlanet from "@tabler/icons-react-native/IconPlanet";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconUserCircle from "@tabler/icons-react-native/IconUserCircle";
import { AppState } from "react-native";

import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { isNowPlayingShown, onNowPlayingShownChange } from "@/nowPlaying/sheet";
import { isOverlayOpen, onOverlaysChange, openOverlay } from "@/overlay/overlay";
import {
  publicProfileNoticeSeen,
  setPublicProfile,
  subscribePublicProfileNoticeSeen,
} from "@/settings/publicProfile";
import { isWhatsNewPending, onWhatsNewPendingChange } from "@/updates/whatsNewPending";

import { FirstRunCard } from "./FirstRunCard";
import { accountSynced } from "./publicOrbit";
import { isFirstRunDue, Unlock } from "./signInInvitation";
import { subscribeWaveSignedIn, waveSignedInNow } from "./waveSignedIn";

function PublicProfileNoticeCard({ close }: { close: () => void }) {
  const { strings } = useLocalisation();
  const text = strings.settings.publicProfile;
  const answer = (on: boolean): void => {
    close();
    setPublicProfile(on);
  };
  return (
    <FirstRunCard
      title={text.noticeTitle}
      actions={
        <>
          <TextButton label={text.makePrivate} onPress={() => answer(false)} />
          <TextButton label={text.keep} onPress={() => answer(true)} />
        </>
      }
    >
      <Text variant="body" tone="secondary">
        {text.noticeLine}
      </Text>
      <Unlock icon={IconUserCircle} title={text.nameTitle} line={text.name} />
      <Unlock icon={IconPlanet} title={text.orbitTitle} line={text.orbit} />
      <Unlock icon={IconSparkles} title={text.tasteTitle} line={text.taste} />
      <Text variant="footnote" tone="secondary">
        {text.noticeNote}
      </Text>
    </FirstRunCard>
  );
}

/** Shown in this launch: once answered or dismissed, it waits for the next. */
let shown = false;
let started = false;

const due = (): boolean =>
  !shown &&
  waveSignedInNow() === true &&
  accountSynced.get() &&
  !publicProfileNoticeSeen() &&
  AppState.currentState === "active" &&
  !isNowPlayingShown() &&
  !isOverlayOpen() &&
  !isWhatsNewPending() &&
  !isFirstRunDue();

const reconsider = (): void => {
  if (!due()) return;
  shown = true;
  openOverlay({
    label: currentLocalisation().strings.settings.publicProfile.noticeTitle,
    render: (close) => <PublicProfileNoticeCard close={close} />,
  });
};

/** Follows the phone until the card can show. Once Wave holds access, the app's root calls it. */
export const startPublicProfileNotice = (): void => {
  if (started) return;
  started = true;
  AppState.addEventListener("change", reconsider);
  onNowPlayingShownChange(reconsider);
  onOverlaysChange(reconsider);
  subscribeWaveSignedIn(reconsider);
  onWhatsNewPendingChange(reconsider);
  accountSynced.subscribe(reconsider);
  subscribePublicProfileNoticeSeen(reconsider);
  reconsider();
};
