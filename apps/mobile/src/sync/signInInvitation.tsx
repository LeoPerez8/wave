/**
 * First run's host and invitation to sign in to a Wave account (docs/spec.md, Wave account and sync, "The
 * invitation"): once, on a new install, after the all-files access screen. Core's
 * `nextFirstRunStep` decides when; Not Now, a tap outside, Back and Sign In with Google each answer
 * it for good. Wave works fully without it.
 */
import {
  waveAccountNotes,
  waveAccountView,
  ICON,
  waveSignInLabels,
  type FirstRunAnswer,
  type FirstRunTourCard,
} from "@wave/core";
import type { Icon } from "@tabler/icons-react-native";
import IconDevices from "@tabler/icons-react-native/IconDevices";
import IconMessageCircle from "@tabler/icons-react-native/IconMessageCircle";
import IconTicket from "@tabler/icons-react-native/IconTicket";
import { Storage } from "expo-sqlite/kv-store";
import { useEffect } from "react";
import { AppState, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
import { isNowPlayingShown, onNowPlayingShownChange } from "@/nowPlaying/sheet";
import { isOverlayOpen, onOverlaysChange, openOverlay } from "@/overlay/overlay";
import { useWaveAccount, waveAccountAvailable } from "@/settings/waveAccount";
import { readSongLinkHandling } from "@/settings/songLinkHandling";
import { useThemeColor } from "@/theme/useThemeColor";
import { isWhatsNewPending, onWhatsNewPendingChange } from "@/updates/whatsNewPending";

import { FirstRunCard } from "./FirstRunCard";
import { createFirstRunRunner } from "./firstRunRunner";
import { LEAD_GLYPH, showBringYourMusic } from "./bringYourMusic";
import { showSongLinks } from "./songLinks";
import { subscribeWaveSignedIn, waveSignedInNow } from "./waveSignedIn";

/** "due" or "done"; nothing until the first launch that had the invitation. */
const INVITATION_KEY = "firstRun.signInInvitation";

/**
 * Kept by every phone that has used Wave: the version What's New last dealt with, and the card
 * before a first Wave account sign-in.
 */
const USED_BEFORE_KEYS = ["updates.seenVersion", "waveAccount.cardSeen"] as const;

/** One thing an account brings: its glyph, a short title and a line under it. */
export function Unlock({ icon: Glyph, title, line }: { icon: Icon; title: string; line: string }) {
  const ink = useThemeColor("foreground");
  return (
    <View className="flex-row" style={{ gap: CELL * 2 }}>
      <View style={{ paddingTop: 1 }}>
        <Glyph size={LEAD_GLYPH} color={ink} strokeWidth={ICON.button.stroke} />
      </View>
      <View className="flex-1">
        <Text variant="body" weight={500}>
          {title}
        </Text>
        <Text variant="subheadline" tone="secondary">
          {line}
        </Text>
      </View>
    </View>
  );
}

/**
 * What a Wave account unlocks, then Not Now and Sign In with Google. Signing in from here is
 * Settings' Sign In: the card about what goes up comes first, and a refusal says why under the
 * list. A sign-in that works closes it.
 */
function SignInInvitationCard({ close, answered }: { close: () => void; answered: () => void }) {
  const { strings } = useLocalisation();
  const text = strings.settings.signInInvitation;
  const account = useWaveAccount();
  const view = waveAccountView(account.state, waveAccountAvailable);
  const signedIn = view.kind === "account";

  useEffect(() => {
    if (signedIn) close();
  }, [signedIn, close]);

  const note =
    view.kind === "signedOut" && view.note !== "about"
      ? waveAccountNotes(strings)[view.note]
      : text.note;

  return (
    <FirstRunCard
      title={text.title}
      actions={
        <>
          <TextButton
            label={text.notNow}
            onPress={() => {
              close();
              answered();
            }}
          />
          <TextButton
            label={
              view.kind === "signedOut"
                ? waveSignInLabels(strings)[view.action]
                : strings.settings.signInWithGoogle
            }
            disabled={view.kind === "signedOut" && view.action === "signingIn"}
            onPress={() => {
              answered();
              account.signIn();
            }}
          />
        </>
      }
    >
      <Unlock icon={IconDevices} title={text.libraryTitle} line={text.library} />
      <Unlock icon={IconMessageCircle} title={text.geniusTitle} line={text.genius} />
      <Unlock icon={IconTicket} title={text.showsTitle} line={text.shows} />
      <Text accessibilityLiveRegion="polite" variant="footnote" tone="secondary">
        {note}
      </Text>
    </FirstRunCard>
  );
}

const TOUR_CARDS: Record<FirstRunTourCard, (finish: (answer: FirstRunAnswer) => void) => void> = {
  bringYourMusic: showBringYourMusic,
  songLinks: showSongLinks,
};

let runner: ReturnType<typeof createFirstRunRunner> | null = null;
let following = false;
const stops: (() => void)[] = [];

const stopFollowing = (): void => {
  for (const stop of stops.splice(0)) stop();
};

/**
 * Settles, once per JS runtime, whether this phone is a new install. Call it as the app opens,
 * before the access screen can be passed: only a new install opens without access.
 */
export const settleFirstRun = (): void => {
  runner ??= createFirstRunRunner({
    stored: {
      get: () => Storage.getItemSync(INVITATION_KEY),
      set: (value) => Storage.setItemSync(INVITATION_KEY, value),
    },
    tourStored: {
      get: (card) => Storage.getItemSync(`firstRun.${card}`),
      set: (card, value) => Storage.setItemSync(`firstRun.${card}`, value),
    },
    accessGrantedAtLaunch: WaveNative.hasAllFilesAccess(),
    usedBefore: USED_BEFORE_KEYS.some((key) => Storage.getItemSync(key) !== null),
    surroundings: () => ({
      accessGranted: WaveNative.hasAllFilesAccess(),
      accountAvailable: waveAccountAvailable,
      signedIn: waveSignedInNow(),
      visible: AppState.currentState === "active",
      nowPlayingShown: isNowPlayingShown(),
      cardOpen: isOverlayOpen(),
      whatsNewPending: isWhatsNewPending(),
      // Core reads it only when card 2 is next; null on a kept APK without the read leaves it due.
      readSongLinks: readSongLinkHandling,
    }),
    show: (answered) => {
      let open = true;
      const answer = (): void => {
        if (!open) return;
        open = false;
        answered();
      };
      openOverlay({
        label: currentLocalisation().strings.settings.signInInvitation.title,
        onDismiss: answer,
        render: (close) => <SignInInvitationCard close={close} answered={answer} />,
      });
    },
    showTourCard: (card, finish) => TOUR_CARDS[card](finish),
    onFinished: stopFollowing,
  });
};

/** Whether the welcome tour (the invitation and the tour cards) isn't over in this launch. */
export const isFirstRunDue = (): boolean => runner?.isDue() ?? false;

/**
 * Once Wave holds access, follows the phone until the invitation and tour finish:
 * they wait for Now Playing, another card or the background, and an update's
 * song-links card for What's New.
 */
export const startFirstRun = (): void => {
  settleFirstRun();
  // A phone that answered every card, or used Wave before them, follows nothing.
  if (following || runner === null || !runner.isDue()) return;
  following = true;
  const appState = AppState.addEventListener("change", runner.reconsider);
  stops.push(
    () => appState.remove(),
    onNowPlayingShownChange(runner.reconsider),
    onOverlaysChange(runner.reconsider),
    subscribeWaveSignedIn(runner.reconsider),
    onWhatsNewPendingChange(runner.reconsider),
  );
  runner.reconsider();
};
