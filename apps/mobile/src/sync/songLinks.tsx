import { songLinkHandlingLine, type FirstRunAnswer } from "@wave/core";
import { AppState, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
import { openOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import {
  openAppLinkSettings,
  readSongLinkSetup,
  useSongLinkSetup,
} from "@/settings/songLinkHandling";

import { FirstRunCard } from "./FirstRunCard";
import { createSongLinksRunner } from "./songLinksRunner";

function SongLinksCard({ answer, turnOn }: { answer: () => void; turnOn: () => void }) {
  const { strings } = useLocalisation();
  const text = strings.settings.songLinksCard;
  // Re-read on return from another app's Open by default page, so its step goes once it's off.
  const turnOff = useSongLinkSetup()?.turnOff ?? [];
  return (
    <FirstRunCard
      title={strings.settings.openSongLinksInWave}
      actions={
        <>
          <TextButton label={strings.settings.signInInvitation.notNow} onPress={answer} />
          <TextButton label={text.turnOn} onPress={turnOn} />
        </>
      }
    >
      {turnOff.map((step) => (
        <View key={step.service} className="items-start" style={{ gap: CELL }}>
          <Text variant="subheadline" tone="secondary">
            {step.step}
          </Text>
          <TextButton label={step.button} onPress={() => openAppLinkSettings(step.packageName)} />
        </View>
      ))}
      <Text variant="subheadline" tone="secondary">
        {text.line}
      </Text>
      <View style={{ gap: CELL * 2 }}>
        {text.steps.map((step, index) => (
          <View key={step} className="flex-row" style={{ gap: CELL * 2 }}>
            <Text variant="body" weight={500}>
              {index + 1}.
            </Text>
            <Text variant="body" className="flex-1">
              {step}
            </Text>
          </View>
        ))}
      </View>
    </FirstRunCard>
  );
}

/** Card 2 shares Settings' Android page and result line; every exit answers it. */
export const showSongLinks = (finished: (answer: FirstRunAnswer) => void): void => {
  const visit = createSongLinksRunner({
    openSettings: async () => {
      if (!WaveNative.openLinkSettings) throw new Error("Song-link settings unavailable");
      await WaveNative.openLinkSettings();
    },
    subscribeVisibility: (changed) => {
      const subscription = AppState.addEventListener("change", (state) =>
        changed(state === "active"),
      );
      return () => subscription.remove();
    },
    close: () => handle.close(),
    answered: () => finished("done"),
    readHandling: () => {
      const { language } = currentLocalisation();
      return readSongLinkSetup(language)?.line ?? songLinkHandlingLine("none", language);
    },
    report: (line) => {
      void showToast(line);
    },
  });
  const handle = openOverlay({
    label: currentLocalisation().strings.settings.openSongLinksInWave,
    onDismiss: visit.answer,
    render: () => <SongLinksCard answer={visit.answer} turnOn={visit.turnOn} />,
  });
};
